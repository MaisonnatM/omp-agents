import { afterEach, describe, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git } from "../src/git";
import { listeningLine, RESTART_EXIT, restartingLine } from "../src/server/address";
import { type Move, UpdateJournal } from "../src/server/update-journal";
import { OMP_MISSING_EXIT } from "../src/shared/startup";
import { afterLoss, RESTART_POLICY } from "./restart-policy";
import { checkoutBun, ServerSupervisor, type SupervisorEvent, type SupervisorOptions } from "./server-supervisor";

const PORT = 47_317;
const dirs: string[] = [];
const supervisors: ServerSupervisor[] = [];
// A test that timed out stops its supervisor here, so no server it started outlives it and keeps the run going.
afterEach(async () => {
	await Promise.all(supervisors.splice(0).map((supervisor) => supervisor.stop()));
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function scratch(): string {
	const dir = mkdtempSync(join(tmpdir(), "omp-supervisor-"));
	dirs.push(dir);
	return dir;
}

function supervisorOf(options: SupervisorOptions): ServerSupervisor {
	const supervisor = new ServerSupervisor(options);
	supervisors.push(supervisor);
	return supervisor;
}

/** A server that runs `script` under this Bun from `cwd`. */
const serverOf = (script: string, cwd = tmpdir()) => ({ bun: process.execPath, args: ["-e", script], cwd, env: {}, port: PORT });
/** A server that listens, then exits with code 1 after 40 ms. */
const crashing = `console.log(${JSON.stringify(listeningLine(PORT, "1.0.0"))}); setTimeout(() => process.exit(1), 40);`;
/** A server that listens, then exits with code 1 at once: a shell, which starts far faster than Bun on a busy computer. */
const crashingShell = { bun: Bun.which("sh") ?? "/bin/sh", args: ["-c", `echo '${listeningLine(PORT, "1.0.0")}'; exit 1`], cwd: tmpdir(), env: {}, port: PORT };

const headOf = async (dir: string): Promise<string> => (await git(dir, "rev-parse", "HEAD")).trim();

/**
 * A checkout of `main` an update moved from a `server.ts` that listens to one that runs `next`, handed over to the
 * update's first start.
 */
async function handedOver(next: string): Promise<{ dir: string; move: Move; journal: UpdateJournal }> {
	const dir = scratch();
	await git(dir, "init", "--quiet", "--initial-branch=main");
	const commit = async (text: string): Promise<string> => {
		// Like the real server, it stops when the supervisor ends its stdin, which is how a stop reaches it on Windows.
		writeFileSync(join(dir, "server.ts"), `process.stdin.on("end", () => process.exit(0)).resume(); ${text}`);
		await git(dir, "add", "server.ts");
		await git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "--quiet", "-m", "server");
		return headOf(dir);
	};
	const from = await commit(`console.log(${JSON.stringify(listeningLine(PORT, "1.0.0"))}); setInterval(() => {}, 1000);`);
	const move = { branch: "main", from, to: await commit(next), lockChanged: false };
	const journal = (await UpdateJournal.at(dir, PORT, process.execPath))!;
	journal.handOver(move);
	return { dir, move, journal };
}

test("a checkout's server runs on the checkout's own Bun on Windows, and on the PATH's without one that can run", () => {
	const dir = scratch();
	expect(checkoutBun(dir)).toBe("bun");
	const own = join(dir, "node_modules", "bun", "bin", "bun.exe");
	mkdirSync(join(own, ".."), { recursive: true });
	writeFileSync(own, "Error: Bun's postinstall script was not run.");
	expect(checkoutBun(dir)).toBe("bun");
	copyFileSync(process.execPath, own);
	expect(checkoutBun(dir)).toBe(process.platform === "win32" ? own : "bun");
});

/** Starts `supervisor` and resolves with every event up to the first that is not `listening`. */
function eventsUntilDone(supervisor: ServerSupervisor): Promise<SupervisorEvent[]> {
	const events: SupervisorEvent[] = [];
	const { promise, resolve } = Promise.withResolvers<typeof events>();
	supervisor.start((event) => {
		events.push(event);
		if (event.kind !== "listening") resolve(events);
	});
	return promise;
}

describe("afterLoss", () => {
	test("waits 1, 2, 5, then 15 s, and gives up at the 5th stop within 5 minutes", () => {
		let losses: readonly number[] = [];
		const waits: (number | "give-up")[] = [];
		for (const at of [0, 10_000, 20_000, 30_000, 40_000]) {
			const next = afterLoss(losses, at);
			losses = next.losses;
			waits.push(next.kind === "restart" ? next.delayMs : next.kind);
		}
		expect(waits).toEqual([1_000, 2_000, 5_000, 15_000, "give-up"]);
	});

	test("forgets stops older than the window", () => {
		const losses = [0, 1_000, 2_000, 3_000];
		expect(afterLoss(losses, RESTART_POLICY.windowMs + 2_500)).toEqual({ kind: "restart", delayMs: 2_000, losses: [3_000, RESTART_POLICY.windowMs + 2_500] });
	});
});

describe("ServerSupervisor", () => {
	test("restarts a server that stops after it listened, after each of the policy's waits, and gives up at the 5th stop within the window", async () => {
		// The test ends each wait at once and keeps how long it was, so nothing here waits on the clock.
		const waits: number[] = [];
		const pause = (ms: number, done: () => void): (() => void) => {
			waits.push(ms);
			done();
			return () => {};
		};
		const supervisor = supervisorOf({ command: crashingShell, checkout: null, policy: { delaysMs: [400, 10, 10, 10], windowMs: 60_000 }, pause });
		const events = await eventsUntilDone(supervisor);
		expect(events.map((event) => event.kind)).toEqual(["listening", "listening", "listening", "listening", "listening", "failed"]);
		expect(events.at(-1)).toMatchObject({ title: "The server stopped" });
		expect(waits).toEqual([400, 10, 10, 10]);
		await supervisor.stop();
		expect(supervisor.running).toBe(false);
	});

	test("says at once why a server that never listened did not start, or that omp is missing", async () => {
		const broken = supervisorOf({ command: serverOf(`console.error("SyntaxError: Unexpected token"); process.exit(1);`), checkout: null });
		expect(await eventsUntilDone(broken)).toEqual([{ kind: "failed", title: "The server did not start", detail: "The server exited with code 1." }]);
		expect(broken.log).toEqual(["SyntaxError: Unexpected token"]);

		const noOmp = supervisorOf({ command: serverOf(`process.exit(${OMP_MISSING_EXIT});`), checkout: null });
		expect(await eventsUntilDone(noOmp)).toEqual([{ kind: "omp-missing" }]);
	});

	test("stops a server that prints no listening line in time", async () => {
		const supervisor = supervisorOf({ command: serverOf("setInterval(() => {}, 1000);"), checkout: null, readyTimeoutMs: 200 });
		expect(await eventsUntilDone(supervisor)).toEqual([{ kind: "failed", title: "The server did not start", detail: "The server did not answer within 0.2 s." }]);
	});

	test("a start while a restart waits starts the server now", async () => {
		// The supervisor reads the clock when a server that listened stopped, in the same step that starts the policy's wait.
		const stopped = Promise.withResolvers<void>();
		const now = (): number => {
			stopped.resolve();
			return Date.now();
		};
		const supervisor = supervisorOf({ command: serverOf(crashing), checkout: null, policy: { delaysMs: [60_000], windowMs: 60_000 }, now });
		const listened = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
		let count = 0;
		const onEvent = (event: SupervisorEvent): void => {
			if (event.kind === "listening") listened[count++]?.resolve();
		};
		supervisor.start(onEvent);
		await listened[0]!.promise;
		await stopped.promise;
		supervisor.start(onEvent);
		await listened[1]!.promise;
		await supervisor.stop();
		expect(supervisor.running).toBe(false);
	});

	test("takes the checkout back to the commit that ran before when the update's build did not start, then starts that", async () => {
		const { dir, move, journal } = await handedOver(`throw new TypeError("boom");`);
		const supervisor = supervisorOf({ command: { bun: process.execPath, args: ["server.ts"], cwd: dir, env: {}, port: PORT }, checkout: dir });
		const { promise: listening, resolve } = Promise.withResolvers<void>();
		supervisor.start(event => event.kind === "listening" && resolve());
		await listening;
		await supervisor.stop();
		expect(await headOf(dir)).toBe(move.from);
		expect(journal.read()).toMatchObject({ state: "rolled-back", move, failed: { failure: "exited with code 1", error: expect.stringContaining("TypeError: boom") } });
	});

	test("starts the update's build at once when the server that ran the update exits to have it started, and keeps the update", async () => {
		// The build's first run plays the server that ran the update where it cannot run itself again in place, as on Windows.
		const { dir, move, journal } = await handedOver(`
			import { existsSync, writeFileSync } from "node:fs";
			if (!existsSync("ran")) {
				writeFileSync("ran", "");
				console.log(${JSON.stringify(listeningLine(PORT, "1.0.0"))});
				console.log(${JSON.stringify(restartingLine(PORT))});
				process.exit(${RESTART_EXIT});
			}
			console.log(${JSON.stringify(listeningLine(PORT, "1.1.0"))});
			// Stops when its stdin ends, as the server does: how the shell stops it on Windows.
			process.stdin.on("end", () => process.exit(0)).resume();
		`);
		const supervisor = supervisorOf({ command: { bun: process.execPath, args: ["server.ts"], cwd: dir, env: {}, port: PORT }, checkout: dir });
		const { promise: updated, resolve } = Promise.withResolvers<void>();
		let listened = 0;
		supervisor.start(event => event.kind === "listening" && ++listened === 2 && resolve());
		await updated;
		await supervisor.stop();
		expect(supervisor.log).toEqual([listeningLine(PORT, "1.1.0")]);
		expect(await headOf(dir)).toBe(move.to);
		expect(journal.read()).toEqual({ state: "starting", move });
	});

	test("starts the update's build and keeps the update when the server that ran the update failed to restart", async () => {
		// The build's first run plays an older server whose restart throws, as `execve` does on Windows.
		const { dir, move, journal } = await handedOver(`
			import { existsSync, writeFileSync } from "node:fs";
			if (!existsSync("ran")) {
				writeFileSync("ran", "");
				console.log(${JSON.stringify(listeningLine(PORT, "1.0.0"))});
				console.log(${JSON.stringify(restartingLine(PORT))});
				console.error("omp-agents: cannot restart: unavailable on this platform");
				process.exit(1);
			}
			console.log(${JSON.stringify(listeningLine(PORT, "1.1.0"))});
			process.stdin.on("end", () => process.exit(0)).resume();
		`);
		const supervisor = supervisorOf({ command: { bun: process.execPath, args: ["server.ts"], cwd: dir, env: {}, port: PORT }, checkout: dir });
		const { promise: updated, resolve } = Promise.withResolvers<void>();
		let listened = 0;
		supervisor.start(event => event.kind === "listening" && ++listened === 2 && resolve());
		await updated;
		await supervisor.stop();
		expect(supervisor.log).toEqual([listeningLine(PORT, "1.1.0")]);
		expect(await headOf(dir)).toBe(move.to);
		expect(journal.read()).toEqual({ state: "starting", move });
	});

	test("keeps the last line an update's build printed when it went silent without an error", async () => {
		const { dir, move, journal } = await handedOver(`console.log("attaching sessions"); setInterval(() => {}, 1000);`);
		// The test passes each deadline itself: the build's once it printed its line, however slowly Bun started, and the rolled-back server's never.
		const deadlines: (() => void)[] = [];
		const deadline = (_ms: number, late: () => void): (() => void) => {
			deadlines.push(late);
			return () => {};
		};
		const supervisor = supervisorOf({ command: { bun: process.execPath, args: ["server.ts"], cwd: dir, env: {}, port: PORT }, checkout: dir, readyTimeoutMs: 3_000, deadline });
		const { promise: listening, resolve } = Promise.withResolvers<void>();
		supervisor.start(event => event.kind === "listening" && resolve());
		// The supervisor tells no event for a line it read, so the test polls its log until the build's line is in it, or a stop ended the run.
		while (supervisor.running && !supervisor.log.includes("attaching sessions")) await Bun.sleep(10);
		deadlines[0]!();
		await listening;
		await supervisor.stop();
		expect(await headOf(dir)).toBe(move.from);
		expect(journal.read()).toMatchObject({ state: "rolled-back", move, failed: { failure: "did not answer within 3 s", error: "attaching sessions" } });
	});

	test("leaves the update alone when a server stops after it listened, before it announced a restart into the new build", async () => {
		const { dir, move, journal } = await handedOver(`throw new TypeError("boom");`);
		const supervisor = supervisorOf({ command: serverOf(crashing, dir), checkout: dir, policy: { delaysMs: [10], windowMs: 60_000 } });
		expect((await eventsUntilDone(supervisor)).map((event) => event.kind)).toEqual(["listening", "listening", "failed"]);
		expect(await headOf(dir)).toBe(move.to);
		expect(journal.read()).toEqual({ state: "starting", move });
	});
});
