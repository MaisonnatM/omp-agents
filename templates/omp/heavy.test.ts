import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";

const HEAVY = join(import.meta.dir, "agent", "scripts", "heavy.py");
// Windows' python.org installers ship no `python3`, and the `python3.exe` Windows puts on the path only offers the
// Microsoft Store, as lander.ts's PYTHON says.
const PYTHON = process.platform === "win32" ? "python" : "python3";
const dirs: string[] = [];

afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function scratch(): string {
	const dir = mkdtempSync(join(tmpdir(), "omp-heavy-"));
	dirs.push(dir);
	writeFileSync(join(dir, "load"), "0");
	writeFileSync(join(dir, "swapins"), "0");
	return dir;
}

/**
 * The environment of a top-level heavy command whose slots live in `dir`, at the load `dir/load` holds. Its command
 * runs at normal priority: one at background priority waits for minutes while the CPUs are busy, as under a land check.
 */
function heavyEnv(dir: string, slots: number, extra: Record<string, string> = {}): Record<string, string | undefined> {
	return {
		...process.env,
		OMP_HEAVY_SLOT: "",
		OMP_HEAVY_SLOTS: String(slots),
		OMP_HEAVY_DIR: join(dir, "slots"),
		OMP_HEAVY_LOAD_FILE: join(dir, "load"),
		OMP_HEAVY_SWAPIN_FILE: join(dir, "swapins"),
		OMP_HEAVY_PRIORITY: "",
		// A full run started with OMP_HEAVY_SUITE=1 would otherwise make every command here a suite, which waits for another suite, not a slot.
		OMP_HEAVY_SUITE: "",
		OMP_HEAVY_QOS: "default",
		...extra,
	};
}

test.skipIf(process.platform === "win32")("a heavy command finds timeout, which stops what the command started and keeps its status", () => {
	const dir = scratch();
	const started = Date.now();
	const child = Bun.spawnSync(
		[PYTHON, HEAVY, `timeout 0.5 sh -c 'sleep 30; echo late'; echo $?; timeout 20s sh -c 'exit 3'; echo $?; timeout -k 1 20 no-such-program 2>/dev/null; echo $?`],
		{ env: { ...heavyEnv(dir, 1), PATH: `${dirname(Bun.which(PYTHON)!)}:/usr/bin:/bin:/usr/sbin:/sbin` } },
	);
	expect(child.stdout.toString()).toBe("124\n3\n127\n");
	expect(Date.now() - started).toBeLessThan(20_000);
});

/** What `expression` evaluates to, as JSON, in a python3 that imported heavy.py's functions, with `data` the input. */
function python(expression: string, input: unknown = null, env: Record<string, string> = {}): unknown {
	const code = `import json, sys; sys.path.insert(0, sys.argv[1]); from heavy import *; data = json.load(sys.stdin); print(json.dumps(${expression}))`;
	const child = Bun.spawnSync([PYTHON, "-c", code, dirname(HEAVY)], {
		stdin: Buffer.from(JSON.stringify(input)),
		env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", ...env },
	});
	if (child.exitCode !== 0) throw new Error(child.stderr.toString());
	return JSON.parse(child.stdout.toString());
}

/** The slot state and limits `decide` takes; by default no slot is busy, memory allows them all, and the load is low. */
interface SlotCase {
	slots: number;
	busy?: number[];
	allowed?: number;
	reason?: string;
	foreground?: boolean;
	load_now?: number | null;
	ceiling?: number | null;
}

/** What heavy.py's `decide` returns for each case: the slot the command takes, or null and why it waits. */
function decide(...cases: SlotCase[]): [number | null, string][] {
	const inputs = cases.map((slotCase) => ({
		busy: [],
		allowed: slotCase.slots,
		reason: "",
		foreground: false,
		// A foreground command has no load ceiling, so heavy.py reads no load for it.
		load_now: slotCase.foreground ? null : 0,
		ceiling: slotCase.foreground ? null : 12,
		...slotCase,
	}));
	return python("[decide(**case) for case in data]", inputs) as [number | null, string][];
}

test("with two slots and one busy a heavy command takes the other, and with the only slot busy it waits and says so", () => {
	expect(decide({ slots: 2, busy: [0] }, { slots: 2 }, { slots: 1, busy: [0] })).toEqual([
		[1, ""],
		[0, ""],
		[null, "all 1 heavy slots are busy"],
	]);
});

test("a foreground command takes the reserved slot once the others are busy, which a background command never takes", () => {
	expect(decide({ slots: 1, busy: [0], foreground: true }, { slots: 1, busy: [0] }, { slots: 1, busy: [0, 1], foreground: true })).toEqual([
		[1, ""],
		[null, "all 1 heavy slots are busy"],
		[null, "all 1 heavy slots are busy"],
	]);
});

test("while the load is above the ceiling a background command waits and says why, and a foreground command does not", () => {
	expect(decide({ slots: 2, load_now: 1000 }, { slots: 2, load_now: 12 }, { slots: 2, foreground: true, load_now: 1000 })).toEqual([
		[null, "load 1000.0 is above 12: 0 of 2 heavy slots open"],
		[0, ""],
		[0, ""],
	]);
});

test("while memory allows fewer slots a command waits for those and says why, and with none a foreground command waits too", () => {
	const swapping = "swapping, 1600 pages a second read back from swap";
	const critical = "memory critical, 1.0 GB available";
	expect(decide({ slots: 2, allowed: 1, reason: swapping, busy: [0] }, { slots: 2, allowed: 0, reason: critical, foreground: true })).toEqual([
		[null, `${swapping}: 1 of 2 heavy slots open`],
		[null, `${critical}: 0 of 2 heavy slots open`],
	]);
});

// Elsewhere heavy.py cannot read the memory pressure, so it opens every slot.
test.if(process.platform === "darwin")("while macOS reads pages back from swap, memory allows one of two slots and says why", () => {
	const dir = scratch();
	writeFileSync(join(dir, "swapins"), "1600");
	expect(python("memory_slots(2)", null, { OMP_HEAVY_SWAPIN_FILE: join(dir, "swapins") })).toEqual([1, "swapping, 1600 pages a second read back from swap", "warn"]);
});

test("a command of a session a dashboard window shows runs as foreground, unless OMP_HEAVY_PRIORITY says otherwise", () => {
	const dir = scratch();
	writeFileSync(join(dir, "focused-4000"), "other\nshown\n");
	// One python3 reads every case, setting each one's environment in turn.
	const cases = [
		{ PI_SESSION_ID: "shown", OMP_HEAVY_PRIORITY: "" },
		{ PI_SESSION_ID: "unseen", OMP_HEAVY_PRIORITY: "" },
		{ PI_SESSION_ID: "shown", OMP_HEAVY_PRIORITY: "background" },
		{ PI_SESSION_ID: "unseen", OMP_HEAVY_PRIORITY: "foreground" },
	];
	expect(python("[os.environ.update(env) or is_foreground(data['dir']) for env in data['cases']]", { dir, cases })).toEqual([true, false, false, true]);
});

test("a test command that names no test file, or many, is a full suite, unless OMP_HEAVY_SUITE says otherwise", () => {
	const many = `bun test ${Array.from({ length: 21 }, (_, i) => `f${i}.test.ts`).join(" ")}`;
	const suites = ["bun test", "bun test --parallel=6 --timeout 20000 2>&1 | tail -5", "cd app && npm run test", "npx vitest run", many];
	const others = ["bun test a.test.ts", "bun run test:agent a.test.ts", "bun test -t name", "bun run typecheck", "npx vitest run src/a.test.ts"];
	expect(python("[is_suite(label) for label in data]", [...suites, ...others], { OMP_HEAVY_SUITE: "" })).toEqual([...suites.map(() => true), ...others.map(() => false)]);
	expect(python("is_suite(data)", "tools/check.sh", { OMP_HEAVY_SUITE: "1" })).toBe(true);
	expect(python("is_suite(data)", "bun test", { OMP_HEAVY_SUITE: "0" })).toBe(false);
});

test("a second full suite waits for the first even in the foreground, while a small run starts", async () => {
	const dir = scratch();
	const run = (code: string, extra: Record<string, string>) =>
		Bun.spawn([PYTHON, HEAVY, PYTHON, "-c", code], { env: heavyEnv(dir, 3, extra), stdin: "pipe", stdout: "pipe", stderr: "pipe" });
	const first = run("import sys; print('started', flush=True); sys.stdin.read()", { OMP_HEAVY_SUITE: "1" });
	await started(first.stdout);
	const second = run("print('second')", { OMP_HEAVY_SUITE: "1", OMP_HEAVY_PRIORITY: "foreground" });
	const stderr = listen(second.stderr);
	await stderr.said("another full test suite runs");
	const small = run("print('small')", { OMP_HEAVY_SUITE: "0" });
	expect(await small.exited).toBe(0);
	expect(second.exitCode).toBeNull();
	first.stdin.end();
	expect(await second.exited).toBe(0);
	expect(await first.exited).toBe(0);
});

/** Resolves once the command prints `started`, so the next one is spawned while it holds its slot. */
async function started(stdout: ReadableStream<Uint8Array>): Promise<void> {
	const { value } = await stdout.getReader().read();
	expect(new TextDecoder().decode(value)).toBe("started\n");
}

/** Collects a stream's text as it comes; `said(text)` resolves once the text holds `text`, `all` once the stream ends. */
function listen(stream: ReadableStream<Uint8Array>) {
	let text = "";
	let changed = Promise.withResolvers<void>();
	const all = (async () => {
		const decoder = new TextDecoder();
		for await (const chunk of stream) {
			text += decoder.decode(chunk, { stream: true });
			changed.resolve();
			changed = Promise.withResolvers<void>();
		}
		return text;
	})();
	const said = async (needle: string) => {
		while (!text.includes(needle)) {
			if ((await Promise.race([changed.promise, all])) !== undefined) {
				throw new Error(`the stream ended without ${JSON.stringify(needle)}:\n${text}`);
			}
		}
	};
	return { said, all };
}

test("a heavy command waits while another holds the only slot, names it, and keeps a wait file meanwhile, then runs a nested one in its slot, whose exit status passes through", async () => {
	const dir = scratch();
	// The holder keeps its slot until the test closes its input, so no timing decides who runs first.
	const holder = Bun.spawn([PYTHON, HEAVY, "echo started; read hold; exit 0"], { env: heavyEnv(dir, 1), stdin: "pipe", stdout: "pipe", stderr: "pipe" });
	await started(holder.stdout);
	const waiter = Bun.spawn([PYTHON, HEAVY, `${PYTHON} '${HEAVY}' sh -c 'exit 3'`], { env: heavyEnv(dir, 1), stderr: "pipe" });
	const stderr = listen(waiter.stderr);
	await stderr.said("heavy: queued, all 1 heavy slots are busy");
	const waitFile = join(dir, "slots", `wait-${waiter.pid}`);
	// heavy.py is a separate process that signals nothing when it writes the file, so the test polls the disk while the holder keeps the slot.
	while (!existsSync(waitFile)) await Bun.sleep(20);
	expect(JSON.parse(readFileSync(waitFile, "utf8"))).toEqual({ label: expect.stringContaining("sh -c 'exit 3'"), since: expect.any(Number), why: "all 1 heavy slots are busy", foreground: false });
	holder.stdin.end();
	expect(await Promise.all([holder.exited, waiter.exited])).toEqual([0, 3]);
	expect(existsSync(waitFile)).toBe(false);
	const waited = await stderr.all;
	expect(waited).toMatch(/slot 1: pid \d+: echo started; read hold/);
	expect(waited).toContain("heavy: got slot 1 after");
	// The nested command says nothing: it runs at once in its parent's slot.
	expect(waited.match(/^heavy: /gm)).toHaveLength(2);
	expect(await new Response(holder.stderr).text()).toBe("");
});

/** Runs `args` through heavy.py at the priority it picks and returns what the command reports as its macOS background state, 1 for background. */
async function darwinBackground(args: string[], extra: Record<string, string> = {}): Promise<string> {
	const child = Bun.spawn([PYTHON, HEAVY, ...args], { env: heavyEnv(scratch(), 1, { OMP_HEAVY_QOS: "", ...extra }), stdout: "pipe" });
	expect(await child.exited).toBe(0);
	return (await new Response(child.stdout).text()).trim();
}

const PROBE = `python3 -S -c 'import os; print(os.getpriority(os.PRIO_DARWIN_PROCESS, 0))'`;

test.if(process.platform === "darwin")("on macOS a heavy command runs at background priority, and its nested commands too", async () => {
	expect(await darwinBackground([PROBE])).toBe("1");
	expect(await darwinBackground([`python3 '${HEAVY}' ${PROBE.replaceAll("'", "\"")}`])).toBe("1");
	// Background priority is the behavior under test, so a busy computer starves these commands for as long as it stays busy.
});

test.if(process.platform === "darwin")("OMP_HEAVY_QOS=default and a git command keep normal priority", async () => {
	expect(await darwinBackground([PROBE], { OMP_HEAVY_QOS: "default" })).toBe("0");
	expect(await darwinBackground([`git --version > /dev/null && ${PROBE}`])).toBe("0");
});

test.if(process.platform === "darwin")("a vitest command runs at utility priority, not background", async () => {
	expect(await darwinBackground([`true vitest && ${PROBE}`])).toBe("0");
});

test.if(process.platform === "darwin")("a command a person waits on runs at utility priority, not background", async () => {
	expect(await darwinBackground([PROBE], { OMP_HEAVY_PRIORITY: "foreground" })).toBe("0");
	expect(await darwinBackground([PROBE], { OMP_HEAVY_PRIORITY: "background" })).toBe("1");
});

/**
 * A project whose fake `vitest` fails `files` when run on all of them, writing vitest's results cache as it goes,
 * and run on one file exits with the status `alone` holds for it, after writing the JSON report asked for, which counts
 * one skipped test for a file in `skipping`. Its fake `npx` runs the project's own bin, as npx does, without npm's
 * startup, which takes seconds on a busy computer.
 */
function vitestProject(files: string[], alone: Record<string, number>, skipping: string[] = []): string {
	const dir = scratch();
	const bin = join(dir, "node_modules", ".bin");
	mkdirSync(bin, { recursive: true });
	const fake = `#!/usr/bin/env ${PYTHON}
import json, os, sys, time
files, alone, skipping = ${JSON.stringify(files)}, ${JSON.stringify(alone)}, ${JSON.stringify(skipping)}
name = next((arg for arg in sys.argv[1:] if arg in alone), None)
if name:
    for arg in sys.argv[1:]:
        if arg.startswith("--outputFile.json="):
            with open(arg.split("=", 1)[1], "w") as report:
                json.dump({"numPendingTests": int(name in skipping)}, report)
    sys.exit(alone[name])
os.makedirs("node_modules/.vite/vitest/hash", exist_ok=True)
results = {f: {"failed": True, "duration": 1, "lastRun": time.time() * 1000} for f in files}
json.dump({"version": 1, "projects": {"dom": {"files": results}}}, open("node_modules/.vite/vitest/hash/results.json", "w"))
sys.exit(1)
`;
	writeFileSync(join(bin, "vitest"), fake, { mode: 0o755 });
	writeFileSync(join(bin, "npx"), `#!/bin/sh\nname=$1\nshift\nexec "node_modules/.bin/$name" "$@"\n`, { mode: 0o755 });
	return dir;
}

async function heavyVitest(dir: string): Promise<{ status: number; stderr: string }> {
	const env = heavyEnv(dir, 1, { PATH: `${join(dir, "node_modules", ".bin")}${delimiter}${process.env.PATH}` });
	const child = Bun.spawn([PYTHON, HEAVY, "npx vitest run all"], { cwd: dir, env, stderr: "pipe" });
	const status = await child.exited;
	return { status, stderr: await new Response(child.stderr).text() };
}

test("a vitest run whose failed files all pass alone exits 0 and names them", async () => {
	const { status, stderr } = await heavyVitest(vitestProject(["a.test.tsx", "b.test.tsx"], { "a.test.tsx": 0, "b.test.tsx": 0 }));
	expect(status).toBe(0);
	expect(stderr).toContain("failures came from load: a.test.tsx, b.test.tsx");
});

test("a vitest run keeps its failure when a failed file also fails alone", async () => {
	const { status, stderr } = await heavyVitest(vitestProject(["a.test.tsx", "b.test.tsx"], { "a.test.tsx": 0, "b.test.tsx": 1 }));
	expect(status).toBe(1);
	expect(stderr).toContain("b.test.tsx alone: failed");
});

test("a vitest run keeps its failure when a failed file skips a test alone", async () => {
	const { status, stderr } = await heavyVitest(vitestProject(["a.test.tsx", "b.test.tsx"], { "a.test.tsx": 0, "b.test.tsx": 0 }, ["b.test.tsx"]));
	expect(status).toBe(1);
	expect(stderr).toContain("a.test.tsx alone: passed");
	expect(stderr).toContain("b.test.tsx alone: not counted as passed, 1 test(s) skipped");
});

test("a vitest run failing in more than five files reruns none of them", async () => {
	const files = ["1", "2", "3", "4", "5", "6"].map((n) => `${n}.test.tsx`);
	const { status, stderr } = await heavyVitest(vitestProject(files, Object.fromEntries(files.map((f) => [f, 0]))));
	expect(status).toBe(1);
	expect(stderr).not.toContain("rerunning");
});
