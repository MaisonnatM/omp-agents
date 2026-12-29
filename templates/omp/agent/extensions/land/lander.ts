// Lands a committed branch on a repository's target branch, the way Ultimate's lander does, with no model in the loop:
// merge the branch tip into a fresh detached worktree of `<remote>/<target>`, run the checks `.omp/land.json` lists on
// the merged result, and push that merge commit, never forced. A push that loses a race to another landing starts
// again from the new tip. Each landing owns its worktree, so concurrent landings share nothing but the remote, unless
// the target's land.json sets `queue`: then the landings of that repository on this computer check at the same time
// and push one at a time, and one whose push lost the race to a landing in other files keeps the checks it passed.
// The checks wait for the machine to calm down first, and so does a check run again after it ran out of time.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { availableParallelism, homedir, loadavg, tmpdir } from "node:os";
import { basename, delimiter, dirname, join } from "node:path";
import { checkoutReader } from "../ship/publish";
import { seenOnScreen, uiFilesOf, unseenRefusal } from "../ship/screen";
import { REVIEWS } from "../ship/stages";
import { judgesReason, type ShipEntry } from "./judges";
import { normalPriorityShell } from "./priority";

export const CONFIG_FILE = ".omp/land.json";
const UI_PATHS = REVIEWS.interface_review.pathsFile;

/** One check, or a group whose checks run at the same time. */
export type CheckEntry = string | string[];

export interface LandConfig {
	target: string;
	remote: string;
	/** Commands run in the fresh worktree after the merge and before the checks, such as installing dependencies, so a branch's new packages are installed; a group's commands run at the same time. */
	setup: CheckEntry[];
	checks: CheckEntry[];
	/** Stops a check after this many minutes in all, for a repository whose checks run long on a busy machine; defaults to {@link TOTAL_MS}. */
	checkMinutes?: number;
	/** Makes the landings of this repository on this computer wait for one another instead of racing to push; read from the target's copy. */
	queue?: boolean;
}

export type LandResult =
	| { kind: "landed"; sha: string; base: string; checks: string[]; flaky: string[]; local: string }
	| { kind: "nothing"; target: string; branch: string; top: string }
	| { kind: "refused"; reason: string }
	| { kind: "conflict"; paths: string[] }
	/** `busy` is the machine's load when the check ran out of time on a machine above the {@link machineLoad} ceiling. */
	| { kind: "failed"; command: string; why: string; failures: string[]; tail: string; busy?: number }
	| { kind: "rejected"; why: string };

export interface LandOptions {
	cwd: string;
	divergence: string;
	/** Reaches the merge commit as an `Omp-Session` trailer through the session-trailer hook, as the bash tool's commits do. */
	sessionId?: string;
	signal?: AbortSignal;
	progress?: (step: string) => void;
	/** Stops a check after this long without output; defaults to {@link SILENCE_MS}. */
	silenceMs?: number;
	/** Stops a setup command after this long without output; defaults to {@link SETUP_SILENCE_MS}. */
	setupSilenceMs?: number;
	/** Stops a check after this long in all; defaults to {@link TOTAL_MS}. */
	totalMs?: number;
	/** Waits at most this long for the machine's load to fall before the checks and before a check runs again; defaults to {@link IDLE_MS}. */
	idleMs?: number;
	/**
	 * The session's branch: a branch changing files `.omp/ui-paths` matches is refused unless a screenshot in it looked at the change after the last UI edit, as `seenOnScreen` decides,
	 * and the ship contract it records holds the branch to its `test_first`, as `judgesReason` decides.
	 */
	entries: readonly (Parameters<typeof seenOnScreen>[0][number] & ShipEntry)[];
	/** Puts this landing ahead of the queue's other waiters, as {@link holdLandingQueue} says. */
	priority?: boolean;
}

const SILENCE_MS = 2 * 60_000;
/** Longer than {@link SILENCE_MS}: an install prints nothing while a slow registry sends one large package. */
const SETUP_SILENCE_MS = 5 * 60_000;
const TOTAL_MS = 10 * 60_000;
const IDLE_MS = 10 * 60_000;
const IDLE_POLL_MS = 500;
const ATTEMPTS = 3;
const TAIL_CHARS = 4000;
const WORKTREE_PREFIX = "omp-land-";
/** How the reason a check was stopped starts when it ran past its limit in all. */
const STILL_RUNNING = "still running after";
/** Lines that name a failed test or a type error in the output of bun, Jest, Vitest, Go, TAP runners, and tsc. */
const FAILURE_LINE = /^\s*(\(fail\) |FAIL |--- FAIL: |not ok \d|✗ |× )|error TS\d+:/;
const MAX_FAILURES = 20;
const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g;
/** The line bun test prints before the results of each test file that has some to show. */
const TEST_FILE_HEADER = /^(\S.*\.(?:test|spec)\.[cm]?[jt]sx?):$/;
/** The line bun test prints under a `(fail)` line when that test ran out of time. */
const TIMED_OUT = /^\s*\^ this test timed out after \d+ms/;
/** bun test's summary lines: how many tests failed, and how many errors happened outside tests. */
const FAIL_COUNT = /^\s*(\d+) fail$/;
const ERROR_COUNT = /^\s*\d+ errors?$/;
/** The line bun test prints before an error thrown outside any test, which its summary counts but no `(fail)` line names. */
const UNHANDLED = /^# Unhandled error/;
const ERROR_LINE = /^\s*error: /;

interface Run {
	code: number | null;
	out: string;
	/** The output's {@link FAILURE_LINE} lines, from all of it, since a long run's failures scroll out of the tail. */
	failures: string[];
	/** The test files to run again alone: every failure of the run was a bun test in them running out of time. */
	timedOut: string[];
	stopped?: string;
}

/**
 * Reads bun test output line by line and keeps the files whose tests ran out of time. Under load a file's tests can
 * time out next to the rest of the suite and pass alone, so such a run proves nothing about the branch.
 */
class Timeouts {
	private file = "";
	private failed = 0;
	private timedOut = 0;
	private afterFail = false;
	private counted: number | undefined;
	private errors = false;
	private readonly files = new Set<string>();

	read(line: string) {
		const header = TEST_FILE_HEADER.exec(line);
		const fail = line.startsWith("(fail) ");
		if (header) this.file = header[1]!;
		else if (fail) this.failed++;
		else if (this.afterFail && TIMED_OUT.test(line)) {
			this.timedOut++;
			this.files.add(this.file);
		} else if (ERROR_COUNT.test(line)) this.errors = true;
		else {
			const count = FAIL_COUNT.exec(line);
			if (count) this.counted = Number(count[1]);
		}
		this.afterFail = fail;
	}

	/** The files whose tests timed out, when those timeouts are every failure the run had, as bun's own count says; otherwise none. */
	only(): string[] {
		const alone = this.failed > 0 && this.timedOut === this.failed && this.counted === this.failed && !this.errors && !this.files.has("");
		return alone ? [...this.files] : [];
	}
}

type Limits = { silenceMs: number; totalMs: number };

/** The script that hands out the machine's shared slots for builds and test suites, which omp's installer puts here. */
const HEAVY_SCRIPT = join(homedir(), ".omp", "agent", "scripts", "heavy.py");

/**
 * The Python interpreter's command. Windows' python.org installers ship no `python3`, and the `python3.exe` Windows puts
 * on the path without them only offers the Microsoft Store and exits, so there it is `python`.
 */
export const PYTHON = process.platform === "win32" ? "python" : "python3";

/**
 * Python that defines `flock(file, op)` and its `LOCK_SH`, `LOCK_EX`, `LOCK_NB`, and `LOCK_UN`: fcntl's, or on Windows,
 * which has no fcntl, the same shared and exclusive locks through LockFileEx on the file's first byte, which Windows
 * also frees however the process ends. A lock that `LOCK_NB` cannot take raises BlockingIOError on both.
 */
export const FLOCK_PY = [
	"import os, sys",
	"if os.name == 'nt':",
	"    import ctypes, msvcrt",
	"    from ctypes import wintypes",
	"    LOCK_SH, LOCK_NB, LOCK_EX, LOCK_UN = 0, 1, 2, 8",
	"    kernel32 = ctypes.WinDLL('kernel32', use_last_error=True)",
	"    class OVERLAPPED(ctypes.Structure):",
	"        _fields_ = [('Internal', ctypes.c_void_p), ('InternalHigh', ctypes.c_void_p), ('Offset', wintypes.DWORD), ('OffsetHigh', wintypes.DWORD), ('hEvent', wintypes.HANDLE)]",
	"    def flock(file, op):",
	"        handle, overlapped = wintypes.HANDLE(msvcrt.get_osfhandle(file.fileno())), OVERLAPPED()",
	"        if op == LOCK_UN:",
	"            done = kernel32.UnlockFileEx(handle, 0, 1, 0, ctypes.byref(overlapped))",
	"        else:",
	"            done = kernel32.LockFileEx(handle, op, 0, 1, 0, ctypes.byref(overlapped))",
	"        if not done:",
	"            error = ctypes.get_last_error()",
	"            raise BlockingIOError() if error == 33 else ctypes.WinError(error)",
	"else:",
	"    from fcntl import LOCK_EX, LOCK_NB, LOCK_SH, LOCK_UN, flock",
].join("\n");

/**
 * Python that waits for an flock on the file `argv[1]`, prints `held` once it holds it, or `waited` when another holder
 * made it wait first, and holds it until its stdin closes. With `argv[3]` set to `1` it is a priority waiter: it holds
 * a shared flock on the gate file `argv[2]` while it waits. Any other waiter that takes the lock while the gate is held
 * gives the lock back and waits again. The kernel frees both flocks however a holder ends.
 */
const QUEUE_LOCK = [
	FLOCK_PY,
	"import time",
	"lock, gate, priority = open(sys.argv[1], 'a'), open(sys.argv[2], 'a'), sys.argv[3] == '1'",
	"if priority:",
	"    flock(gate, LOCK_SH)",
	"waited = False",
	"while True:",
	"    try:",
	"        flock(lock, LOCK_EX | LOCK_NB)",
	"    except BlockingIOError:",
	"        waited = True",
	"        flock(lock, LOCK_EX)",
	"    if priority:",
	"        break",
	"    try:",
	"        flock(gate, LOCK_EX | LOCK_NB)",
	"    except BlockingIOError:",
	"        flock(lock, LOCK_UN)",
	"        waited = True",
	"        time.sleep(0.2)",
	"        continue",
	"    break",
	"gate.close()",
	"print('waited' if waited else 'held', flush=True)",
	"sys.stdin.read()",
].join("\n");

/**
 * Runs `python args`, a holder that prints a line once it holds its flock and keeps it until its stdin closes, and
 * resolves with its release and that line once it holds it, or at once, holding nothing and saying nothing, when it
 * cannot run. The kernel frees the flock however the holder ends.
 */
function hold(args: string[], env: NodeJS.ProcessEnv, signal?: AbortSignal): Promise<{ release: () => void; said: string }> {
	const { promise, resolve } = Promise.withResolvers<{ release: () => void; said: string }>();
	const holder = spawn(program(PYTHON, env), args, { env, stdio: ["pipe", "pipe", "ignore"] });
	const release = () => {
		signal?.removeEventListener("abort", release);
		holder.stdin.end();
		holder.kill();
	};
	signal?.addEventListener("abort", release, { once: true });
	holder.stdout.once("data", (chunk: Buffer) => resolve({ release, said: chunk.toString().trim() }));
	holder.on("error", () => resolve({ release, said: "" }));
	holder.on("close", () => resolve({ release, said: "" }));
	return promise;
}

/**
 * Waits for one of the machine's heavy slots and holds it until the returned release runs, so a landing's setup and
 * checks do not stack on other builds and test suites. Without heavy.py, or inside a command that already holds a
 * slot, it holds nothing.
 */
async function holdHeavySlot(env: NodeJS.ProcessEnv, signal?: AbortSignal): Promise<() => void> {
	if (env.OMP_HEAVY_SLOT || !existsSync(HEAVY_SCRIPT)) return () => {};
	// A person waits on a landing, so it takes the reserved slot and skips the load wait that holds back background work.
	// Its checks are a full test suite, so it also waits for any other full suite to end.
	return (await hold([HEAVY_SCRIPT, "sh", "-c", "echo slot; exec cat >/dev/null"], { ...env, OMP_HEAVY_PRIORITY: "foreground", OMP_HEAVY_SUITE: "1" }, signal)).release;
}

/**
 * The machine's 1-minute load average, and the ceiling heavy.py keeps background work under: its core count times
 * OMP_HEAVY_LOAD_FACTOR (1.5). OMP_HEAVY_LOAD_FILE names a file whose number stands in for the load, for tests.
 */
function machineLoad(env: NodeJS.ProcessEnv): { load: number; ceiling: number } {
	const file = env.OMP_HEAVY_LOAD_FILE;
	const factor = Number(env.OMP_HEAVY_LOAD_FACTOR?.trim() || "1.5");
	return { load: file ? Number(readFileSync(file, "utf8")) : loadavg()[0]!, ceiling: availableParallelism() * (factor > 0 ? factor : 1.5) };
}

/** The machine's load when `done` was stopped for running too long above the {@link machineLoad} ceiling, so the machine may be the cause rather than the branch. */
function busyLoad(done: Run, env: NodeJS.ProcessEnv): { busy?: number } {
	if (!done.stopped?.startsWith(STILL_RUNNING)) return {};
	const { load, ceiling } = machineLoad(env);
	return load > ceiling ? { busy: load } : {};
}

/**
 * Waits until the machine's load is at most the {@link machineLoad} ceiling, or until `options.idleMs` pass; then the
 * landing goes on either way. The landing's heavy slot skips heavy.py's own load wait, yet a test suite run on a loaded
 * machine runs out of time and proves nothing about the branch.
 */
async function waitForIdle(env: NodeJS.ProcessEnv, options: LandOptions, before: string): Promise<void> {
	let { load, ceiling } = machineLoad(env);
	if (load <= ceiling) return;
	const limit = options.idleMs ?? IDLE_MS;
	const until = Date.now() + limit;
	options.progress?.(`Waiting for the machine's load (${load.toFixed(1)}) to fall to ${ceiling} ${before}, for up to ${limit / 1000} s`);
	while (load > ceiling) {
		if (options.signal?.aborted) return;
		const left = until - Date.now();
		if (left <= 0) {
			options.progress?.(`The load is still ${load.toFixed(1)} after ${limit / 1000} s; going on anyway`);
			return;
		}
		await Bun.sleep(Math.min(IDLE_POLL_MS, left));
		load = machineLoad(env).load;
	}
	options.progress?.(`The load fell to ${load.toFixed(1)}`);
}

/**
 * Waits until no other landing of the repository at `top` runs on this computer, then holds its landing lock until
 * `release` runs; `waited` says whether another landing held it first, and so may have moved the target. A `priority`
 * landing goes ahead of the other waiters, though never of the landing already holding the lock; priority landings
 * among themselves are in no set order.
 */
export async function holdLandingQueue(top: string, { signal, priority = false }: { signal?: AbortSignal; priority?: boolean } = {}): Promise<{ release: () => void; waited: boolean }> {
	const common = (await gitOut(top, ["rev-parse", "--path-format=absolute", "--git-common-dir"]))!;
	const { release, said } = await hold(["-c", QUEUE_LOCK, join(common, "omp-land.lock"), join(common, "omp-land-priority.lock"), priority ? "1" : "0"], process.env, signal);
	return { release, waited: said === "waited" };
}

/**
 * The program `file` names, as spawning it with `env` should find it. Elsewhere than Windows that is `file` itself.
 * On Windows a copy of the environment can hold both `Path` and `PATH`, and Bun's spawn searches only `PATH`, so
 * this searches every spelling's directories; and Git for Windows often puts only its `cmd` folder on the path, so
 * `sh` falls back to the `sh.exe` in the `bin` folder beside it.
 */
export function program(file: string, env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): string {
	if (platform !== "win32") return file;
	const PATH = Object.entries(env)
		.filter(([key, value]) => key.toUpperCase() === "PATH" && value)
		.map(([, value]) => value)
		.join(delimiter);
	const found = Bun.which(file, { PATH });
	if (found) return found;
	const git = file === "sh" && Bun.which("git", { PATH });
	const sh = git && join(dirname(dirname(git)), "bin", "sh.exe");
	return sh && existsSync(sh) ? sh : file;
}

/**
 * The processes under `root`, children first listed after their parent. `bun test --parallel` starts each worker in its
 * own process group, so killing the check's group alone leaves the workers running, adopted by launchd.
 */
function descendants(root: number): number[] {
	let table: string;
	try {
		table = execFileSync("ps", ["-Ao", "pid=,ppid="], { encoding: "utf8" });
	} catch {
		return [];
	}
	const children = new Map<number, number[]>();
	for (const row of table.split("\n")) {
		const [pid, ppid] = row.trim().split(/\s+/).map(Number);
		if (!pid || ppid === undefined) continue;
		children.set(ppid, [...(children.get(ppid) ?? []), pid]);
	}
	const found: number[] = [];
	for (let i = -1; i < found.length; i++) for (const pid of children.get(i < 0 ? root : found[i]!) ?? []) found.push(pid);
	return found;
}

/**
 * Runs `file args` in its own process group, keeping the output's tail; `limits` stops it, its group, and every process
 * under it in groups of their own, when it falls silent or runs too long. Windows has no process groups, so there
 * `taskkill /T` stops the process's whole tree.
 */
function run(file: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, limits?: Limits, signal?: AbortSignal): Promise<Run> {
	return new Promise(done => {
		const child = spawn(program(file, env), args, { cwd, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
		let out = "";
		let line = "";
		const failures: string[] = [];
		const timeouts = new Timeouts();
		let testFile = "";
		let unhandled = false;
		const scan = (text: string) => {
			const clean = text.replace(ANSI, "").trimEnd();
			testFile = TEST_FILE_HEADER.exec(clean)?.[1] ?? testFile;
			if (UNHANDLED.test(clean)) unhandled = true;
			else if (unhandled && ERROR_LINE.test(clean)) {
				unhandled = false;
				if (failures.length < MAX_FAILURES) failures.push(`Unhandled error${testFile ? ` in ${testFile}` : ""}: ${clean.trim().slice("error: ".length)}`);
			}
			if (failures.length < MAX_FAILURES && FAILURE_LINE.test(clean)) failures.push(clean.trim());
			timeouts.read(clean);
		};
		let stopped: string | undefined;
		const stop = (why: string) => {
			stopped ??= why;
			if (process.platform === "win32") {
				spawn("taskkill", ["/T", "/F", "/PID", String(child.pid)], { stdio: "ignore", windowsHide: true }).on("error", () => {});
				return;
			}
			const under = descendants(child.pid!);
			for (const group of [child.pid!, ...under]) {
				try {
					process.kill(-group, "SIGKILL");
				} catch {
					// Not a group leader, or the group already exited between the timer firing and the kill.
				}
			}
			for (const pid of under) {
				try {
					process.kill(pid, "SIGKILL");
				} catch {
					// Already gone with its group.
				}
			}
		};
		let silence: ReturnType<typeof setTimeout> | undefined;
		const quiet = () => {
			if (!limits) return;
			clearTimeout(silence);
			silence = setTimeout(() => stop(`no output for ${limits.silenceMs / 1000} s`), limits.silenceMs);
		};
		const total = limits ? setTimeout(() => stop(`${STILL_RUNNING} ${limits.totalMs / 1000} s`), limits.totalMs) : undefined;
		const onAbort = () => stop("the landing was cancelled");
		signal?.addEventListener("abort", onAbort, { once: true });
		const take = (chunk: Buffer) => {
			const text = chunk.toString();
			out = (out + text).slice(-TAIL_CHARS * 4);
			const lines = (line + text).split("\n");
			line = lines.pop()!;
			for (const complete of lines) scan(complete);
			quiet();
		};
		child.stdout.on("data", take);
		child.stderr.on("data", take);
		quiet();
		child.on("error", error => {
			out += String(error);
		});
		// taskkill /T misses a process its tree forks while it runs, and that orphan keeps the pipes open, so `close` would wait on it.
		child.on("exit", () => {
			if (stopped === undefined || process.platform !== "win32") return;
			child.stdout.destroy();
			child.stderr.destroy();
		});
		child.on("close", code => {
			clearTimeout(silence);
			clearTimeout(total);
			signal?.removeEventListener("abort", onAbort);
			scan(line);
			done({ code, out, failures, timedOut: timeouts.only(), stopped });
		});
	});
}

/** The last lines of `out`, without terminal colors. */
export function tail(out: string): string {
	return out.replace(ANSI, "").trimEnd().slice(-TAIL_CHARS);
}

async function git(dir: string, args: string[], env: NodeJS.ProcessEnv = process.env): Promise<Run> {
	return run("git", args, dir, env);
}

async function gitOut(dir: string, args: string[]): Promise<string | null> {
	const r = await git(dir, args);
	return r.code === 0 ? r.out.trim() : null;
}

/** `.omp/land.json` of the checkout at `top`, `null` when it has none; throws on a file that is not a config. */
export function readConfig(top: string): LandConfig | null {
	const path = join(top, CONFIG_FILE);
	return existsSync(path) ? parseConfig(readFileSync(path, "utf8")) : null;
}

/** A land.json's text as a config; throws on one that is not a config. */
function parseConfig(text: string): LandConfig {
	const raw: unknown = JSON.parse(text);
	const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every(s => typeof s === "string" && s.length > 0);
	const isEntries = (v: unknown): v is CheckEntry[] => Array.isArray(v) && v.every(c => (typeof c === "string" && c.length > 0) || (isStrings(c) && c.length > 0));
	if (typeof raw !== "object" || raw === null) throw new Error(`${CONFIG_FILE} must hold an object`);
	const { target = "main", remote = "origin", setup = [], checks, checkMinutes, queue } = raw as Record<string, unknown>;
	if (typeof target !== "string" || !target) throw new Error(`${CONFIG_FILE}: target must be a branch name`);
	if (typeof remote !== "string" || !remote) throw new Error(`${CONFIG_FILE}: remote must be a remote name`);
	if (!isEntries(setup)) throw new Error(`${CONFIG_FILE}: setup must list commands, or lists of commands that run at the same time`);
	if (!isEntries(checks) || checks.length === 0) throw new Error(`${CONFIG_FILE}: checks must list at least one command, or a list of commands that run at the same time`);
	if (checkMinutes !== undefined && !(typeof checkMinutes === "number" && checkMinutes > 0)) throw new Error(`${CONFIG_FILE}: checkMinutes must be a positive number of minutes`);
	if (queue !== undefined && typeof queue !== "boolean") throw new Error(`${CONFIG_FILE}: queue must be true or false`);
	return { target, remote, setup, checks, ...(checkMinutes === undefined ? {} : { checkMinutes }), ...(queue === undefined ? {} : { queue }) };
}

/** Whether the target's land.json, as last fetched, sets `queue`; the target's copy decides, so every branch waits in line as soon as the target asks. */
async function queues(top: string, remoteRef: string): Promise<boolean> {
	const text = await gitOut(top, ["show", `${remoteRef}:${CONFIG_FILE}`]);
	return text !== null && parseConfig(text).queue === true;
}

/** Runs `git args` in `dir` and keeps its whole stdout apart from its stderr, for output read as data rather than shown. */
function gitStdout(dir: string, args: string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
	const { promise, resolve } = Promise.withResolvers<{ code: number | null; stdout: string; stderr: string }>();
	// Detached like run(): on a loaded Windows PC a child given a console can die loading its DLLs (0xC0000142, which
	// Bun reports as its low byte, 66) with no output; a detached child gets no console.
	const child = spawn(program("git", process.env), args, { cwd: dir, detached: true, stdio: ["ignore", "pipe", "pipe"] });
	let stdout = "";
	let stderr = "";
	child.stdout.setEncoding("utf8").on("data", (text: string) => {
		stdout += text;
	});
	child.stderr.setEncoding("utf8").on("data", (text: string) => {
		stderr += text;
	});
	child.on("error", error => {
		stderr += String(error);
	});
	child.on("close", code => resolve({ code, stdout, stderr }));
	return promise;
}

/** The branch a landing lands and the target it lands on. */
interface Landing {
	top: string;
	remote: string;
	target: string;
	remoteRef: string;
	tip: string;
	branch: string;
	entries: LandOptions["entries"];
	progress?: (step: string) => void;
}

/**
 * Fetches the target and returns its tip as `base` when the branch can land on it, or else the result that ends the
 * landing: the tip is already on the target, the branch changes UI files no screenshot saw, or a trial merge, which
 * needs no worktree, conflicts. It runs before a queued landing waits in line, so a branch that cannot land says so at
 * once, and at the start of each attempt that follows a wait or a lost push race.
 */
async function preflight(at: Landing): Promise<LandResult | { base: string }> {
	const { top, remote, target, remoteRef, tip, branch } = at;
	at.progress?.(`Fetching ${remote}/${target}`);
	const fetched = await git(top, ["fetch", "--quiet", remote, `+refs/heads/${target}:${remoteRef}`]);
	if (fetched.code !== 0) return { kind: "refused", reason: `Could not fetch ${remote}/${target}: ${tail(fetched.out)}` };
	const base = (await gitOut(top, ["rev-parse", remoteRef]))!;
	if ((await git(top, ["merge-base", "--is-ancestor", tip, base])).code === 0) return { kind: "nothing", target: `${remote}/${target}`, branch, top };
	const reason = (await unseenReason(top, base, tip, branch, at.entries)) ?? (await judgesReason(args => gitStdout(top, args).then(r => ({ ...r, stderr: tail(r.stderr) })), base, tip, branch, at.entries));
	if (reason) return { kind: "refused", reason };
	const trial = await gitStdout(top, ["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", base, tip]);
	if (trial.code === 0) return { base };
	// With -z, stdout is the merged tree's id, then each conflicted path, every one ended by a NUL.
	const [_tree, ...paths] = trial.stdout.split("\0").filter(Boolean);
	if (trial.code === 1 && paths.length > 0) return { kind: "conflict", paths };
	return { kind: "refused", reason: `The trial merge of ${branch} into ${remote}/${target} failed: ${tail(trial.stderr)}` };
}

/** Whether a process with this pid still runs. */
function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "EPERM";
	}
}

/** Removes the landing worktrees of `top` whose omp process has ended, as a crash or a kill leaves them. */
async function sweep(top: string): Promise<void> {
	const listing = (await gitOut(top, ["worktree", "list", "--porcelain"])) ?? "";
	for (const line of listing.split("\n")) {
		const path = line.startsWith("worktree ") ? line.slice(9) : null;
		const pid = path && basename(path).match(new RegExp(`^${WORKTREE_PREFIX}(\\d+)-`))?.[1];
		if (path && pid && !alive(Number(pid))) await git(top, ["worktree", "remove", "--force", path]);
	}
	await git(top, ["worktree", "prune"]);
}

/** Brings the local `target` branch up to `sha` when that only moves it forward and its checkout, if any, has no uncommitted changes; says what it did. */
async function syncLocal(top: string, target: string, sha: string): Promise<string> {
	const local = await gitOut(top, ["rev-parse", "-q", "--verify", `refs/heads/${target}`]);
	if (local === null) return `There is no local ${target} to update.`;
	if ((await git(top, ["merge-base", "--is-ancestor", local, sha])).code !== 0) return `Local ${target} has commits that are not on the remote, so it was left as it is.`;
	const listing = (await gitOut(top, ["worktree", "list", "--porcelain"])) ?? "";
	const checkout = listing.split("\n\n").find(block => block.split("\n").includes(`branch refs/heads/${target}`))?.match(/^worktree (.+)$/m)?.[1];
	if (!checkout) {
		const moved = await git(top, ["update-ref", `refs/heads/${target}`, sha, local]);
		return moved.code === 0 ? `Local ${target} now points at the landed commit.` : `Local ${target} could not be updated: ${tail(moved.out)}`;
	}
	if ((await gitOut(checkout, ["status", "--porcelain", "--untracked-files=no"])) !== "") {
		return `Local ${target} in ${checkout} has uncommitted changes, so it stays behind; run git pull there when they are done.`;
	}
	const merged = await git(checkout, ["merge", "--ff-only", "--quiet", sha]);
	return merged.code === 0 ? `Local ${target} in ${checkout} fast-forwarded to the landed commit.` : `Local ${target} in ${checkout} stays behind: ${tail(merged.out)}`;
}

/**
 * Runs one check, and once more when it fails; a pass on the second run is flaky. When the tests that failed only ran
 * out of time, their files run again alone instead, and the check fails only if one of them fails alone. A check that
 * was stopped or ran out of time ran on a loaded machine, so it runs again only once the load falls.
 */
async function check(command: string, dir: string, env: NodeJS.ProcessEnv, limits: Limits, options: LandOptions): Promise<Checked> {
	options.progress?.(`Running ${command}`);
	const first = await run(...normalPriorityShell(command), dir, env, limits, options.signal);
	if (first.code === 0 && !first.stopped) return { command, outcome: "passed" };
	if (options.signal?.aborted) return { command, outcome: "failed", why: "the landing was cancelled", failures: first.failures, tail: tail(first.out) };
	if (first.stopped || first.timedOut.length > 0) await waitForIdle(env, options, `before running ${command} again`);
	if (!first.stopped && first.timedOut.length > 0) return alone(command, first.timedOut, dir, env, limits, options);
	options.progress?.(`Running ${command} again after it failed`);
	const second = await run(...normalPriorityShell(command), dir, env, limits, options.signal);
	if (second.code === 0 && !second.stopped) return { command, outcome: "flaky" };
	if (!second.stopped && !options.signal?.aborted && second.timedOut.length > 0) {
		await waitForIdle(env, options, `before running ${second.timedOut.join(", ")} alone`);
		return alone(command, second.timedOut, dir, env, limits, options);
	}
	return { command, outcome: "failed", why: second.stopped ? `it was stopped: ${second.stopped}` : `it exited with code ${second.code} twice`, failures: second.failures, tail: tail(second.out), ...busyLoad(second, env) };
}

type Checked = { command: string; outcome: "passed" | "flaky" } | { command: string; outcome: "failed"; why: string; failures: string[]; tail: string; busy?: number };

/** Runs `command` once on each of `files` alone, one after the other, after their tests ran out of time in it. */
async function alone(command: string, files: string[], dir: string, env: NodeJS.ProcessEnv, limits: Limits, options: LandOptions): Promise<Checked> {
	for (const file of files) {
		options.progress?.(`Running ${file} alone after its tests ran out of time`);
		// The ./ makes bun test take the argument as that file's path rather than a filter on every path.
		const one = `${command} '${`./${file}`.replaceAll("'", `'\\''`)}'`;
		const done = await run(...normalPriorityShell(one), dir, env, limits, options.signal);
		if (done.code === 0 && !done.stopped) continue;
		const why = done.stopped ? `it was stopped: ${done.stopped}` : `its tests ran out of time in the whole run, and it exited with code ${done.code} when run alone`;
		return { command: one, outcome: "failed", why, failures: done.failures, tail: tail(done.out), ...busyLoad(done, env) };
	}
	return { command: `${command} (${files.join(", ")} ran out of time, then passed alone)`, outcome: "flaky" };
}

/** Why `branch` may not land: it changes files since its merge base with `base` that `.omp/ui-paths` matches, the checkout's or else its main checkout's, and `entries` show no screenshot after the last UI edit. */
async function unseenReason(top: string, base: string, tip: string, branch: string, entries: LandOptions["entries"]): Promise<string | undefined> {
	const paths = checkoutReader(top)(UI_PATHS);
	if (paths === undefined) return undefined;
	if (seenOnScreen(entries, paths)) return undefined;
	const diff = await git(top, ["-c", "core.quotePath=false", "diff", "--name-only", `${base}...${tip}`]);
	if (diff.code !== 0) return `\`git diff --name-only ${base.slice(0, 12)}...${tip.slice(0, 12)}\` failed, so the branch's UI files cannot be found: ${tail(diff.out)}`;
	return unseenRefusal(`${branch} may not land`, uiFilesOf(paths, diff.out.split("\n").filter(Boolean)));
}

/** The `node_modules` folders a landing worktree may hold: at its root and one folder down, such as `desktop/node_modules`. */
function dependencyDirs(dir: string): string[] {
	const nested = readdirSync(dir, { withFileTypes: true }).filter(entry => entry.isDirectory() && entry.name !== "node_modules" && !entry.name.startsWith("."));
	return ["node_modules", ...nested.map(entry => `${entry.name}/node_modules`)];
}

/**
 * Moves the installed packages the last landing left in `cache` into the worktree at `dir`, so its setup installs only
 * what changed. Each rename claims one folder whole, so concurrent landings never share one; a landing that finds none
 * installs from scratch.
 */
function claimDependencies(cache: string, dir: string): void {
	if (!existsSync(cache)) return;
	for (const name of readdirSync(cache)) {
		try {
			renameSync(join(cache, name), join(dir, decodeURIComponent(name)));
		} catch {
			// Another landing claimed it first, or its parent folder is gone from this commit.
		}
	}
}

/** Moves the worktree's installed packages into `cache` for the next landing, keeping any already there. */
function stashDependencies(dir: string, cache: string): void {
	if (!existsSync(dir)) return;
	mkdirSync(cache, { recursive: true });
	for (const rel of dependencyDirs(dir)) {
		const from = join(dir, rel);
		const to = join(cache, encodeURIComponent(rel));
		if (!existsSync(from) || existsSync(to)) continue;
		try {
			renameSync(from, to);
		} catch {
			// Another volume or a race with another landing: the worktree's removal deletes it instead.
		}
	}
}

/** Whether the target moved from `from` to `to` only in files the branch at `tip` leaves alone, so checks that passed on `from` still hold. */
async function disjoint(dir: string, from: string, to: string, tip: string): Promise<boolean> {
	const moved = await gitOut(dir, ["diff", "--name-only", from, to]);
	const ours = await gitOut(dir, ["diff", "--name-only", `${to}...${tip}`]);
	if (moved === null || ours === null) return false;
	const changed = new Set(ours.split("\n").filter(Boolean));
	return !moved.split("\n").some(path => changed.has(path));
}

/** Lands the branch checked out at `options.cwd`; see the file comment. */
export async function land(options: LandOptions): Promise<LandResult> {
	const top = await gitOut(options.cwd, ["rev-parse", "--show-toplevel"]);
	if (top === null) return { kind: "refused", reason: `${options.cwd} is not in a git repository.` };
	let config: LandConfig | null;
	try {
		config = readConfig(top);
	} catch (error) {
		return { kind: "refused", reason: String(error instanceof Error ? error.message : error) };
	}
	if (!config) return { kind: "refused", reason: `This repository has no ${CONFIG_FILE}, so it names no checks to land with. Add one that lists them, commit it, and land again.` };
	if (!options.divergence.trim()) return { kind: "refused", reason: "Say how the result differs from what was asked, or write None." };
	if ((await gitOut(top, ["status", "--porcelain", "--untracked-files=no"])) !== "") return { kind: "refused", reason: "The checkout has uncommitted changes. Commit them, or set them aside, then land again." };
	if ((await git(top, ["rev-parse", "-q", "--verify", "MERGE_HEAD"])).code === 0) return { kind: "refused", reason: "The checkout is in the middle of a merge. Finish or abort it, then land again." };
	const tip = (await gitOut(top, ["rev-parse", "HEAD"]))!;
	const branch = (await gitOut(top, ["symbolic-ref", "--short", "-q", "HEAD"])) || tip.slice(0, 12);
	const { target, remote } = config;
	const remoteRef = `refs/remotes/${remote}/${target}`;
	const env = { ...process.env, ...(options.sessionId ? { PI_SESSION_ID: options.sessionId } : {}) };
	const limits = { silenceMs: options.silenceMs ?? SILENCE_MS, totalMs: options.totalMs ?? (config.checkMinutes ? config.checkMinutes * 60_000 : TOTAL_MS) };
	const setupLimits = { ...limits, silenceMs: options.setupSilenceMs ?? SETUP_SILENCE_MS };
	await sweep(top);
	const at: Landing = { top, remote, target, remoteRef, tip, branch, entries: options.entries, progress: options.progress };
	const first = await preflight(at);
	if ("kind" in first) return first;
	const queued = await queues(top, remoteRef);
	const cache = join((await gitOut(top, ["rev-parse", "--path-format=absolute", "--git-common-dir"]))!, "omp-land-cache");
	{
		let lost = "";
		let ready: { base: string } | null = first;
		/** The base the checks last passed on, kept when a push loses the race so the next attempt may reuse them. */
		let verified: { base: string; flaky: string[] } | null = null;
		for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
			if (attempt > 1) options.progress?.(`${remote}/${target} moved during the landing; starting again (attempt ${attempt} of ${ATTEMPTS})`);
			const checked = ready ?? (await preflight(at));
			ready = null;
			if ("kind" in checked) return checked;
			const { base } = checked;

			const dir = mkdtempSync(join(tmpdir(), `${WORKTREE_PREFIX}${process.pid}-`));
			rmSync(dir, { recursive: true });
			try {
				const added = await git(top, ["worktree", "add", "--quiet", "--detach", dir, base]);
				if (added.code !== 0) return { kind: "refused", reason: `Could not make a worktree to land in: ${tail(added.out)}` };
				options.progress?.(`Merging ${branch} into ${remote}/${target}`);
				const message = `Land ${branch}\n\nDivergence: ${options.divergence.trim()}`;
				const merged = await git(dir, ["merge", "--no-ff", "--no-edit", "-m", message, tip], env);
				if (merged.code !== 0) {
					const paths = ((await gitOut(dir, ["diff", "--name-only", "--diff-filter=U"])) ?? "").split("\n").filter(Boolean);
					await git(dir, ["merge", "--abort"]);
					if (paths.length > 0) return { kind: "conflict", paths };
					return { kind: "refused", reason: `The merge failed: ${tail(merged.out)}` };
				}
				let sha = (await gitOut(dir, ["rev-parse", "HEAD"]))!;
				const flaky: string[] = [];
				if (verified && (await disjoint(dir, verified.base, base, tip))) {
					options.progress?.(`${remote}/${target} moved only in files ${branch} does not change; reusing the checks that passed`);
					flaky.push(...verified.flaky);
				} else {
				claimDependencies(cache, dir);
				options.progress?.("Waiting for a free heavy slot");
				const releaseSlot = await holdHeavySlot(env, options.signal);
				const slotEnv: NodeJS.ProcessEnv = { ...env, OMP_HEAVY_SLOT: process.env.OMP_HEAVY_SLOT ?? "land" };
				try {
					for (const entry of config.setup) {
						const group = Array.isArray(entry) ? entry : [entry];
						options.progress?.(`Setting up: ${group.join(", ")}`);
						const results = await Promise.all(group.map(async command => ({ command, done: await run("sh", ["-c", command], dir, slotEnv, setupLimits, options.signal) })));
						const failed = results.find(({ done }) => done.code !== 0 || done.stopped);
						if (failed) return { kind: "failed", command: failed.command, why: failed.done.stopped ? `setup was stopped: ${failed.done.stopped}` : `setup exited with code ${failed.done.code}`, failures: failed.done.failures, tail: tail(failed.done.out) };
					}
					sha = (await gitOut(dir, ["rev-parse", "HEAD"]))!;
					const checkEnv = { ...slotEnv, LAND_BASE: base, LAND_TIP: tip };
					await waitForIdle(checkEnv, options, "before the checks");
					if (options.signal?.aborted) return { kind: "refused", reason: "The landing was cancelled." };
					for (const entry of config.checks) {
						const results = await Promise.all((Array.isArray(entry) ? entry : [entry]).map(command => check(command, dir, checkEnv, limits, options)));
						const failed = results.find(r => r.outcome === "failed");
						if (failed?.outcome === "failed") return { kind: "failed", command: failed.command, why: failed.why, failures: failed.failures, tail: failed.tail, busy: failed.busy };
						flaky.push(...results.filter(r => r.outcome === "flaky").map(r => r.command));
					}
				} finally {
					releaseSlot();
				}
				verified = { base, flaky };
				}
				// The checks run outside the queue; only the push waits in line, so landings test at the same time.
				if (queued) options.progress?.("Waiting for this repository's other landings on this computer to push");
				const { release: releaseQueue } = queued ? await holdLandingQueue(top, { signal: options.signal, priority: options.priority }) : { release: () => {} };
				try {
					if (options.signal?.aborted) return { kind: "refused", reason: "The landing was cancelled." };
					options.progress?.(`Pushing to ${remote}/${target}`);
					// The checks above ran on exactly this commit, so the repository's pre-push hook would only run them again.
					const pushed = await git(dir, ["push", "--no-verify", "--quiet", remote, `${sha}:refs/heads/${target}`], env);
					if (pushed.code !== 0) {
						lost = tail(pushed.out);
						if (/\[rejected\]|non-fast-forward|fetch first|stale info/.test(pushed.out)) continue;
						return { kind: "rejected", why: lost };
					}
					await git(top, ["fetch", "--quiet", remote, `+refs/heads/${target}:${remoteRef}`]);
					return { kind: "landed", sha, base, checks: config.checks.flat(), flaky, local: await syncLocal(top, target, sha) };
				} finally {
					releaseQueue();
				}
			} finally {
				stashDependencies(dir, cache);
				await git(top, ["worktree", "remove", "--force", dir]);
			}
		}
		return { kind: "rejected", why: `${remote}/${target} kept moving; ${ATTEMPTS} attempts lost the race. Last answer: ${lost}` };
	}
}

/** What a landing's result tells the agent. */
export function describe(result: LandResult): string {
	switch (result.kind) {
		case "landed":
			return [
				`Landed ${result.sha.slice(0, 12)} on top of ${result.base.slice(0, 12)} and pushed it, after these checks passed on the merged result: ${result.checks.map(c => `\`${c}\``).join(", ")}.`,
				...(result.flaky.length > 0 ? [`Flaky: ${result.flaky.join(", ")} failed once and passed when run again; say so in your reply.`] : []),
				result.local,
			].join("\n");
		case "nothing":
			return `Nothing to land: ${result.branch} in ${result.top} is already on ${result.target}. If your work is committed in another worktree, land again with \`path\` set to that worktree.`;
		case "refused":
			return `Not landed: ${result.reason}`;
		case "conflict":
			return `Not landed: merging into the target conflicts in ${result.paths.join(", ")}. Merge the target into your branch, resolve these, commit, and land again.`;
		case "failed":
			return [
				result.busy === undefined
					? `Not landed: \`${result.command}\` failed on the merged result, as ${result.why}. Fix the cause on your branch, commit, and land again.`
					: `Not landed: the machine was busy (load ${result.busy.toFixed(1)}), and \`${result.command}\` ran out of time: ${result.why}. This does not show a fault in your branch. Run the test files named below that cover your change alone; when they pass, land the same commit again once the load falls, without editing it.`,
				...(result.failures.length > 0 ? [`${result.busy === undefined ? "Failing" : "Failed before the stop"}:\n${result.failures.map(f => `- ${f}`).join("\n")}`] : []),
				`Last output:\n${result.tail}`,
			].join("\n\n");
		case "rejected":
			return `Not landed: the push was refused. ${result.why}`;
		default: {
			const unhandled: never = result;
			return unhandled;
		}
	}
}
