import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const HEAVY = join(import.meta.dir, "agent", "scripts", "heavy.py");
const dirs: string[] = [];

// Each test spawns several python3 and npx processes, and two hold a slot 5 s then queue 1 s more: bun's default
// 5 s per test fails them on a busy computer. The land check runs with the same 20 s.
setDefaultTimeout(20_000);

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

/** The environment of a top-level heavy command whose slots live in `dir`, at the load `dir/load` holds. */
function heavyEnv(dir: string, slots: number, extra: Record<string, string> = {}): Record<string, string | undefined> {
	return {
		...process.env,
		OMP_HEAVY_SLOT: "",
		OMP_HEAVY_SLOTS: String(slots),
		OMP_HEAVY_DIR: join(dir, "slots"),
		OMP_HEAVY_LOAD_FILE: join(dir, "load"),
		OMP_HEAVY_SWAPIN_FILE: join(dir, "swapins"),
		OMP_HEAVY_PRIORITY: "",
		OMP_HEAVY_QOS: "",
		...extra,
	};
}

/**
 * Runs `heavy.py` with its slots in `dir`; the command logs its start and end to `dir/log` around a real one-second
 * hold of its slot, which is what a second command must wait out, and prints `started` once it holds the slot.
 */
function heavy(dir: string, slots: number, name: string, extra: Record<string, string> = {}, holdSeconds = 1) {
	const log = join(dir, "log");
	const command = `echo start ${name} >> '${log}'; echo started; sleep ${holdSeconds}; echo end ${name} >> '${log}'`;
	return Bun.spawn(["python3", HEAVY, command], { env: heavyEnv(dir, slots, extra), stdout: "pipe", stderr: "pipe" });
}

function logLines(dir: string): string[] {
	const log = join(dir, "log");
	return existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [];
}

/** Resolves once the command prints `started`, so the next one is spawned while it holds its slot. */
async function started(stdout: ReadableStream<Uint8Array>): Promise<void> {
	const { value } = await stdout.getReader().read();
	expect(new TextDecoder().decode(value)).toBe("started\n");
}

test("with one slot, a second heavy command waits for the first, says it is queued, and keeps a wait file meanwhile", async () => {
	const dir = scratch();
	const first = heavy(dir, 1, "a");
	await started(first.stdout);
	const second = heavy(dir, 1, "b");
	const waitFile = join(dir, "slots", `wait-${second.pid}`);
	// heavy.py is a separate process that signals nothing when it writes the file, so the test polls the disk.
	for (let tries = 0; !existsSync(waitFile) && tries < 40; tries++) await Bun.sleep(20);
	expect(JSON.parse(readFileSync(waitFile, "utf8"))).toEqual({ label: expect.stringContaining("echo start b"), since: expect.any(Number), why: "all 1 heavy slots are busy", foreground: false });
	expect(await Promise.all([first.exited, second.exited])).toEqual([0, 0]);
	expect(existsSync(waitFile)).toBe(false);
	expect(logLines(dir)).toEqual(["start a", "end a", "start b", "end b"]);
	const waited = await new Response(second.stderr).text();
	expect(waited).toContain("heavy: queued, all 1 heavy slots are busy");
	expect(waited).toMatch(/slot 1: pid \d+: echo start a/);
	expect(waited).toContain("heavy: got slot 1 after");
	expect(await new Response(first.stderr).text()).toBe("");
});

test("with two slots, two heavy commands run at once", async () => {
	const dir = scratch();
	const first = heavy(dir, 2, "a");
	await started(first.stdout);
	const second = heavy(dir, 2, "b");
	expect(await Promise.all([first.exited, second.exited])).toEqual([0, 0]);
	expect(logLines(dir).slice(0, 2)).toEqual(["start a", "start b"]);
	expect(await new Response(second.stderr).text()).toBe("");
});

test("a heavy command inside another runs in its parent's slot, and the command's exit status passes through", async () => {
	const dir = scratch();
	const nested = Bun.spawn(["python3", HEAVY, `python3 '${HEAVY}' sh -c 'exit 3'`], { env: heavyEnv(dir, 1), stderr: "pipe" });
	expect(await nested.exited).toBe(3);
	expect(await new Response(nested.stderr).text()).toBe("");
});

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

test("a foreground command takes the reserved slot at once, which a background command never takes", async () => {
	const dir = scratch();
	// Held long enough for the third command's start to beat its end on a busy computer.
	const first = heavy(dir, 1, "a", {}, 5);
	await started(first.stdout);
	const second = heavy(dir, 1, "b");
	await listen(second.stderr).said("heavy: queued");
	const urgent = heavy(dir, 1, "c", { OMP_HEAVY_PRIORITY: "foreground" });
	expect(await Promise.all([first.exited, second.exited, urgent.exited])).toEqual([0, 0, 0]);
	const log = logLines(dir);
	expect(log.slice(0, 2)).toEqual(["start a", "start c"]);
	expect(log.indexOf("start b")).toBeGreaterThan(log.indexOf("end a"));
	expect(await new Response(urgent.stderr).text()).toBe("");
});

test("a command of a session a dashboard window shows runs as foreground, unless OMP_HEAVY_PRIORITY says otherwise", async () => {
	const dir = scratch();
	mkdirSync(join(dir, "slots"));
	writeFileSync(join(dir, "slots", "focused-4000"), "other\nshown\n");
	const first = heavy(dir, 1, "a", { PI_SESSION_ID: "unseen" }, 5);
	await started(first.stdout);
	const second = heavy(dir, 1, "b", { PI_SESSION_ID: "shown", OMP_HEAVY_PRIORITY: "background" });
	await listen(second.stderr).said("heavy: queued");
	const shown = heavy(dir, 1, "c", { PI_SESSION_ID: "shown" });
	expect(await Promise.all([first.exited, second.exited, shown.exited])).toEqual([0, 0, 0]);
	const log = logLines(dir);
	expect(log.slice(0, 2)).toEqual(["start a", "start c"]);
	expect(log.indexOf("start b")).toBeGreaterThan(log.indexOf("end a"));
	expect(await new Response(shown.stderr).text()).toBe("");
});

test("while the load is above the ceiling a command waits, says why, and starts once it drops", async () => {
	const dir = scratch();
	writeFileSync(join(dir, "load"), "1000");
	const waiter = heavy(dir, 2, "a", { OMP_HEAVY_LOAD_FACTOR: "1.5" });
	const stderr = listen(waiter.stderr);
	await stderr.said("heavy: queued, load 1000.0 is above");
	expect(logLines(dir)).toEqual([]);
	writeFileSync(join(dir, "load"), "0");
	expect(await waiter.exited).toBe(0);
	expect(logLines(dir)).toEqual(["start a", "end a"]);
	expect(await stderr.all).toContain("heavy: got slot 1 after");
});

test("while macOS reads pages back from swap, two slots run one command at a time and say why", async () => {
	const dir = scratch();
	writeFileSync(join(dir, "swapins"), "1600");
	const first = heavy(dir, 2, "a");
	await started(first.stdout);
	const second = heavy(dir, 2, "b");
	await listen(second.stderr).said("heavy: queued, swapping, 1600 pages a second read back from swap: 1 of 2 heavy slots open");
	expect(await Promise.all([first.exited, second.exited])).toEqual([0, 0]);
	expect(logLines(dir)).toEqual(["start a", "end a", "start b", "end b"]);
});

/** Runs `args` through heavy.py and returns what the command reports as its macOS background state, 1 for background. */
async function darwinBackground(args: string[], extra: Record<string, string> = {}): Promise<string> {
	const child = Bun.spawn(["python3", HEAVY, ...args], { env: heavyEnv(scratch(), 1, extra), stdout: "pipe" });
	expect(await child.exited).toBe(0);
	return (await new Response(child.stdout).text()).trim();
}

const PROBE = `python3 -c 'import os; print(os.getpriority(os.PRIO_DARWIN_PROCESS, 0))'`;

test.if(process.platform === "darwin")("on macOS a heavy command runs at background priority, and its nested commands too", async () => {
	expect(await darwinBackground([PROBE])).toBe("1");
	expect(await darwinBackground([`python3 '${HEAVY}' ${PROBE.replaceAll("'", "\"")}`])).toBe("1");
});

test.if(process.platform === "darwin")("OMP_HEAVY_QOS=default and a git command keep normal priority", async () => {
	expect(await darwinBackground([PROBE], { OMP_HEAVY_QOS: "default" })).toBe("0");
	expect(await darwinBackground([`git --version > /dev/null && ${PROBE}`])).toBe("0");
});

test.if(process.platform === "darwin")("a vitest command runs at utility priority, not background", async () => {
	expect(await darwinBackground([`true vitest && ${PROBE}`])).toBe("0");
});

/**
 * A project whose fake `vitest` fails `files` when run on all of them, writing vitest's results cache as it goes,
 * and run on one file exits with the status `alone` holds for it.
 */
function vitestProject(files: string[], alone: Record<string, number>): string {
	const dir = scratch();
	const bin = join(dir, "node_modules", ".bin");
	mkdirSync(bin, { recursive: true });
	const fake = `#!/usr/bin/env python3
import json, os, sys, time
files, alone = ${JSON.stringify(files)}, ${JSON.stringify(alone)}
name = sys.argv[-1]
if name in alone:
    sys.exit(alone[name])
os.makedirs("node_modules/.vite/vitest/hash", exist_ok=True)
results = {f: {"failed": True, "duration": 1, "lastRun": time.time() * 1000} for f in files}
json.dump({"version": 1, "projects": {"dom": {"files": results}}}, open("node_modules/.vite/vitest/hash/results.json", "w"))
sys.exit(1)
`;
	writeFileSync(join(bin, "vitest"), fake, { mode: 0o755 });
	return dir;
}

async function heavyVitest(dir: string): Promise<{ status: number; stderr: string }> {
	const child = Bun.spawn(["python3", HEAVY, "npx vitest run all"], { cwd: dir, env: heavyEnv(dir, 1), stderr: "pipe" });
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

test("a vitest run failing in more than five files reruns none of them", async () => {
	const files = ["1", "2", "3", "4", "5", "6"].map((n) => `${n}.test.tsx`);
	const { status, stderr } = await heavyVitest(vitestProject(files, Object.fromEntries(files.map((f) => [f, 0]))));
	expect(status).toBe(1);
	expect(stderr).not.toContain("rerunning");
});
