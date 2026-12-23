import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CommandError } from "../templates/omp/agent/extensions/github/command";
import { KilledError, removeTree, run, runChecked, runJson, runShell } from "./proc";
import { commandShell } from "./shell";

const WINDOWS = process.platform === "win32";

const limits = { timeoutMs: 600_000, maxOutput: 1024 };

afterEach(() => mock.restore());

describe("runShell", () => {
	test("gives the exit code and stdout and stderr in the order the command wrote them", async () => {
		expect(await runShell("echo out; echo err >&2; echo again; exit 3", tmpdir(), limits)).toEqual({ exitCode: 3, output: "out\nerr\nagain\n" });
	});

	test("runs in its directory", async () => {
		const dir = realpathSync(mkdtempSync(join(tmpdir(), "omp-agents-proc-")));
		expect(await runShell(WINDOWS ? "pwd -W" : "pwd -P", dir, limits)).toEqual({ exitCode: 0, output: `${WINDOWS ? dir.replaceAll("\\", "/") : dir}\n` });
	});

	test("keeps the end of output longer than the cap, after a mark", async () => {
		expect(await runShell("printf 'abcdefghijklmnop'", tmpdir(), { ...limits, maxOutput: 5 })).toEqual({ exitCode: 0, output: "…lmnop" });
	});

	// A real child process past a real timer: fake timers do not reach the process group the timer kills. The awake time
	// passes the limit only once the command started its work, and a `sleep` left running would hold the output open past the test's own limit.
	test("stops a command past its time limit, with its own children, and gives no exit code", async () => {
		const dir = mkdtempSync(join(tmpdir(), "omp-agents-limit-"));
		const started = join(dir, "started");
		const awakeAt = performance.now();
		spyOn(performance, "now").mockImplementation(() => (existsSync(started) ? awakeAt + 200 : awakeAt));
		spyOn(Date, "now").mockReturnValue(Date.now());
		try {
			expect(await runShell(`echo started; touch '${started}'; sleep 600; echo done`, tmpdir(), { ...limits, timeoutMs: 200 })).toEqual({ exitCode: null, output: "started\n" });
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("counts its time limit in awake time, so a Mac asleep past the limit lets the command finish, and says how long it slept", async () => {
		spyOn(performance, "now").mockReturnValue(performance.now());
		const wallAt = Date.now();
		spyOn(Date, "now").mockReturnValueOnce(wallAt).mockReturnValue(wallAt + 1500);
		expect(await runShell("sleep 0.5; echo done", tmpdir(), { ...limits, timeoutMs: 200 })).toEqual({ exitCode: 0, output: "done\n", slept: 1000 });
	});

	test("stops when its signal aborts", async () => {
		const stopping = new AbortController();
		const running = runShell("sleep 5", tmpdir(), { ...limits, signal: stopping.signal });
		stopping.abort();
		expect(await running).toEqual({ exitCode: null, output: "" });
	});

	test("a pre-aborted command rejects before it can create a file", async () => {
		const dir = mkdtempSync(join(tmpdir(), "omp-agents-pre-abort-"));
		const stopping = new AbortController();
		stopping.abort(new Error("dashboard stopped"));
		try {
			await expect(runShell("touch started", dir, { ...limits, signal: stopping.signal })).rejects.toThrow("dashboard stopped");
			expect(existsSync(join(dir, "started"))).toBe(false);
			expect(await runShell("printf running", dir, limits)).toEqual({ exitCode: 0, output: "running" });
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("rejects when it cannot start in its directory", async () => {
		await expect(runShell("true", "/no/such/directory", limits)).rejects.toThrow("ENOENT");
	});

	test("hides the server's own PORT and OMP_AGENTS_PARENT, so a server the command starts neither takes the dashboard's port nor exits when its stdin ends", async () => {
		const saved = { PORT: process.env.PORT, OMP_AGENTS_PARENT: process.env.OMP_AGENTS_PARENT, KEPT: process.env.KEPT };
		Object.assign(process.env, { PORT: "4317", OMP_AGENTS_PARENT: "stdin", KEPT: "yes" });
		try {
			expect(await runShell('echo "[$PORT][$OMP_AGENTS_PARENT][$KEPT]"', tmpdir(), limits)).toEqual({ exitCode: 0, output: `[][][yes]\n` });
		} finally {
			for (const [name, value] of Object.entries(saved)) {
				if (value === undefined) delete process.env[name];
				else process.env[name] = value;
			}
		}
	});
});

test("run hands the child this process's environment as it is now, such as the test environment's scratch omp directory", async () => {
	expect((await run([commandShell(), "-c", 'echo "$PI_CODING_AGENT_DIR"'])).stdout).toBe(`${process.env.PI_CODING_AGENT_DIR}\n`);
	expect((await run([commandShell(), "-c", 'echo "$PI_CODING_AGENT_DIR"'], { env: { PI_CODING_AGENT_DIR: "/elsewhere" } })).stdout).toBe("/elsewhere\n");
});

test("run with `child` hides the server's own PORT and keeps what `env` adds", async () => {
	const saved = process.env.PORT;
	process.env.PORT = "4317";
	try {
		expect((await run([commandShell(), "-c", 'echo "[$PORT][$EXTRA]"'], { child: true, env: { EXTRA: "kept" } })).stdout).toBe("[][kept]\n");
		expect((await run([commandShell(), "-c", 'echo "[$PORT]"'])).stdout).toBe("[4317]\n");
	} finally {
		if (saved === undefined) delete process.env.PORT;
		else process.env.PORT = saved;
	}
});

test("runJson rejects a failed command even when stdout parses, keeping its answer for the caller to classify", async () => {
	const failed = runJson([commandShell(), "-c", "printf '{\"body\":\"\"}'; printf 'API rate limit exceeded' >&2; exit 1"]);
	await expect(failed).rejects.toBeInstanceOf(CommandError);
	await expect(failed).rejects.toMatchObject({ message: "API rate limit exceeded", answer: { body: "" } });
});

test("a command stopped by a signal, or a wrapper reporting one, rejects with KilledError, and a plain failure does not", async () => {
	for (const command of [...(process.platform === "win32" ? [] : ["kill -TERM $$"]), "exit 143", "exit 137", "exit 130"]) {
		await expect(runChecked([commandShell(), "-c", command])).rejects.toBeInstanceOf(KilledError);
		await expect(runJson([commandShell(), "-c", `echo '{}'; ${command}`])).rejects.toBeInstanceOf(KilledError);
	}
	const refused = await runChecked([commandShell(), "-c", "exit 1"]).catch((error: unknown) => error);
	expect(refused).toBeInstanceOf(Error);
	expect(refused).not.toBeInstanceOf(KilledError);
});

test("removeTree deletes a nested tree, and a missing path is no error", async () => {
	const root = mkdtempSync(join(tmpdir(), "remove-tree-"));
	mkdirSync(join(root, "a", "b"), { recursive: true });
	writeFileSync(join(root, "a", "b", "file"), "x");
	await removeTree(root);
	expect(existsSync(root)).toBe(false);
	await removeTree(root);
});
