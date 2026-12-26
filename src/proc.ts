/** One place that runs a subprocess to completion and reads its output. */
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { CommandError, parsedAnswer } from "../templates/omp/agent/extensions/github/command";
import { WinJob } from "./winproc";
import { commandShell } from "./shell";

/**
 * What the server sets for itself: a dev server an agent or a terminal starts would take the dashboard's `PORT`, and
 * the desktop shell's `OMP_AGENTS_PARENT` would make a smoke server an agent starts exit as soon as its stdin ends.
 */
const SERVER_ENV = ["PORT", "OMP_AGENTS_PARENT"];

/** This process's environment without what the server sets for itself, for the omp sessions, shells, and routine commands it starts. */
export function childEnv(extra: Record<string, string> = {}): Record<string, string | undefined> {
	const env: Record<string, string | undefined> = { ...process.env, ...extra };
	for (const name of SERVER_ENV) delete env[name];
	return env;
}

export interface RunOptions {
	cwd?: string;
	/** Written to the child's stdin; without it stdin is closed. */
	input?: string | Uint8Array<ArrayBuffer>;
	/** Kills the child after this long. */
	timeoutMs?: number;
	/** Added to this process's environment. */
	env?: Record<string, string>;
	/** Leaves out what the server sets for itself, as {@link childEnv} does, for a command that may start a server of its own, such as a git hook. */
	child?: boolean;
	/** Stops the subprocess on abort. */
	signal?: AbortSignal;
}

export interface RunResult {
	stdout: string;
	stderr: string;
	code: number;
}

/** A command that a signal stopped before it finished, such as under memory pressure or at its time limit, so its failure says nothing about its work. */
export class KilledError extends Error {}

/** The exit codes of a command stopped by SIGINT, SIGKILL, or SIGTERM: 128 plus the signal, from Bun and from a wrapper script alike. */
const KILLED_CODES = [130, 137, 143];

/** The error for a command that exited with the non-zero `code`: a {@link KilledError} when a signal stopped it. */
export const exitError = (code: number, message: string): Error => (KILLED_CODES.includes(code) ? new KilledError(message) : new Error(message));

/** Runs `argv` (no shell) and settles when it exits, whatever its exit code. Rejects only when it cannot spawn. */
export async function run(argv: string[], opts: RunOptions = {}): Promise<RunResult> {
	opts.signal?.throwIfAborted();
	const child = Bun.spawn(argv, {
		cwd: opts.cwd,
		stdin: opts.input === undefined ? "ignore" : new Blob([opts.input]),
		stdout: "pipe",
		stderr: "pipe",
		timeout: opts.timeoutMs,
		// Bun's default is the environment this process started with, which misses a variable set since, such as the test environment's scratch omp directory.
		env: opts.child ? childEnv(opts.env) : { ...process.env, ...opts.env },
	});
	const stop = (): void => { child.kill(); };
	opts.signal?.addEventListener("abort", stop, { once: true });
	try {
		if (opts.signal?.aborted) stop();
		const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
		opts.signal?.throwIfAborted();
		return { stdout, stderr, code };
	} finally {
		opts.signal?.removeEventListener("abort", stop);
	}
}

export interface ShellOptions {
	/** Stops the command after this long while the Mac is awake. */
	timeoutMs: number;
	/** The output characters kept, the last ones. */
	maxOutput: number;
	/** Stops the command when it aborts. */
	signal?: AbortSignal;
	/** Set beside this process's environment. */
	env?: Record<string, string>;
}

/** What a shell command ended with: `exitCode` is null once it was stopped. */
export interface ShellResult {
	exitCode: number | null;
	output: string;
	/** How long the Mac slept while the command ran, in milliseconds, when a second or more. */
	slept?: number;
}

/**
 * Runs `command` through `sh -c` in `cwd` and settles when it exits, whatever its exit code. Rejects if already aborted or unable to spawn.
 * Its stderr goes into its output in order with stdout; output past `maxOutput` keeps its end, after `…`.
 */
export async function runShell(command: string, cwd: string, opts: ShellOptions): Promise<ShellResult> {
	opts.signal?.throwIfAborted();
	const child = Bun.spawn([commandShell(), "-c", `exec 2>&1\n${command}`], { cwd, env: childEnv(opts.env), stdin: "ignore", stdout: "pipe", stderr: "ignore", detached: !WINDOWS, windowsHide: true });
	const job = WINDOWS ? new WinJob(child.pid) : null;
	let stopped = false;
	// The command's own children keep the pipe open after `sh` dies, so stopping it signals its whole process group.
	const stop = (): void => {
		stopped = true;
		if (job) return job.stop();
		try {
			process.kill(-child.pid, "SIGTERM");
		} catch {
			// Every process in the group already exited.
		}
	};
	// Timers and `Date.now()` count the time the Mac sleeps, while `performance.now()` stops, so the limit re-arms for the awake time left.
	const wallAt = Date.now();
	const awakeAt = performance.now();
	let timer: Timer;
	const limit = (): void => {
		const left = opts.timeoutMs - (performance.now() - awakeAt);
		if (left <= 0) stop();
		else timer = setTimeout(limit, left);
	};
	timer = setTimeout(limit, opts.timeoutMs);
	opts.signal?.addEventListener("abort", stop, { once: true });
	try {
		if (opts.signal?.aborted) stop();
		let output = "";
		let cut = false;
		const keep = (text: string): void => {
			output += text;
			if (output.length <= opts.maxOutput) return;
			output = output.slice(-opts.maxOutput);
			cut = true;
		};
		const decoder = new TextDecoder();
		for await (const chunk of child.stdout) keep(decoder.decode(chunk, { stream: true }));
		keep(decoder.decode());
		await child.exited;
		const slept = Math.floor((Date.now() - wallAt - (performance.now() - awakeAt)) / 1000) * 1000;
		return { exitCode: child.signalCode || (job && stopped) ? null : child.exitCode, output: cut ? `…${output}` : output, ...(slept > 0 ? { slept } : {}) };
	} finally {
		job?.close();
		clearTimeout(timer);
		opts.signal?.removeEventListener("abort", stop);
	}
}

/** @throws Error with the last non-empty stderr line, else `<argv[0]> exited <code>`, when the command exits non-zero; a {@link KilledError} when a signal stopped it. */
export async function runChecked(argv: string[], opts?: RunOptions): Promise<string> {
	const { stdout, stderr, code } = await run(argv, opts);
	if (code !== 0) throw exitError(code, stderr.split("\n").findLast(line => line.trim())?.trim() || `${argv[0]} exited ${code}`);
	return stdout;
}

const WINDOWS = process.platform === "win32";

/** macOS's tool that runs a command at background CPU and disk priority. */
const TASKPOLICY = "/usr/sbin/taskpolicy";

/**
 * Deletes the tree at `path`, as `rm -rf` does, and settles once it is gone; a missing `path` is not an error. On macOS it
 * runs as a background-priority `rm`, so a checkout's hundred thousand files never load the server's own threads;
 * OMP_HEAVY_QOS=default runs that `rm` at normal priority, as it does heavy.py's commands, since a background one can
 * wait for minutes while the CPUs are busy.
 */
export async function removeTree(path: string): Promise<void> {
	if (process.platform !== "darwin" || !existsSync(TASKPOLICY)) return rm(path, { recursive: true, force: true });
	const rmArgv = ["/bin/rm", "-rf", "--", path];
	await runChecked(process.env.OMP_HEAVY_QOS === "default" ? rmArgv : [TASKPOLICY, "-b", ...rmArgv]);
}

/**
 * Runs `argv` and parses stdout as JSON.
 * @throws CommandError when the command exits non-zero, even beside parseable stdout, so a caller never mistakes a failed read's partial output for an answer; its `answer` is that stdout parsed, when it parses. KilledError when a signal stopped it. Error as {@link runChecked} does when a successful command's stdout does not parse.
 */
export async function runJson(argv: string[], opts?: RunOptions): Promise<unknown> {
	const { stdout, stderr, code } = await run(argv, opts);
	const failure = stderr.split("\n").findLast(line => line.trim())?.trim() || `${argv[0]} exited ${code}`;
	const error = code === 0 ? null : exitError(code, failure);
	if (error instanceof KilledError) throw error;
	if (error) throw new CommandError(failure, parsedAnswer(stdout));
	try {
		return JSON.parse(stdout);
	} catch {
		throw new Error(failure);
	}
}
