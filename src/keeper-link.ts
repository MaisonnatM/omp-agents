/**
 * The server's side of a session keeper (`src/keeper.ts`): it starts one for each session the dashboard starts, finds
 * the ones a previous server left running, and connects to one as the process omp's `RpcClient` drives.
 */
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync } from "node:fs";
import { createConnection } from "node:net";
import { dirname, join } from "node:path";
import { isObject } from "./json";
import { addressOf, HELLO, type KeeperMeta, pidFileOf, STOP } from "./keeper-wire";
import type { RpcProcess } from "./omp/module-types/rpc";
import { keepersDir, privateSessionsDir } from "./paths";
import { stopTree } from "./process-census";
import { keeperLaunchScript, keeperScript } from "./server/resources";

/** One connection to a keeper. */
export interface KeeperLink {
	/** omp as the process its `RpcClient` drives: a kill stops omp, and `exited` settles with {@link ended}, either way. */
	process: RpcProcess;
	/** Why the connection ended: this server hung up ({@link detach}), or the keeper did, once omp exited. */
	ended: Promise<"detach" | "exit">;
	meta: KeeperMeta;
	/** Hangs up without stopping omp, which keeps running for the next server. */
	detach(): void;
}

/** How long a keeper gets to listen once spawned. */
const LISTEN_TIMEOUT_MS = 10_000;
/** How long a running keeper gets to greet a server that attaches; one greets at once unless it is stuck. */
const GREET_TIMEOUT_MS = 3_000;
/** How long a stuck keeper, its omp, and what omp started get to exit on SIGTERM before SIGKILL. */
const STUCK_GRACE_MS = 3_000;
/** The stderr tail `peekStderr` reads, as omp's `RpcClient` quotes it in a start error. */
const STDERR_TAIL_BYTES = 4_096;
/** macOS's `sun_path` holds 104 bytes with its NUL. */
const MAX_SOCKET_PATH_BYTES = 103;

const socketOf = (dir: string, instanceId: string): string => join(dir, `${instanceId}.sock`);
const logOf = (dir: string, instanceId: string): string => join(dir, `${instanceId}.log`);

/** The last {@link STDERR_TAIL_BYTES} of `path`, or `""` when it cannot be read. */
function tail(path: string): string {
	let fd: number | undefined;
	try {
		fd = openSync(path, "r");
		const { size } = fstatSync(fd);
		const length = Math.min(size, STDERR_TAIL_BYTES);
		const bytes = Buffer.alloc(length);
		readSync(fd, bytes, 0, length, size - length);
		return bytes.toString("utf8");
	} catch {
		return "";
	} finally {
		if (fd !== undefined) closeSync(fd);
	}
}

function parseMeta(value: unknown): KeeperMeta | null {
	return isObject(value) && typeof value.startedAt === "number" && typeof value.cwd === "string" ? { startedAt: value.startedAt, cwd: value.cwd } : null;
}

/** A keeper that took the connection and did not greet within `greetMs`, which the connection then hung up on. */
class KeeperSilent extends Error {}

/** The connect errors of a socket nobody listens on yet, or any more; a keeper that has not listened yet is retried. */
const NOT_LISTENING: Record<string, true> = { ENOENT: true, ECONNREFUSED: true };
const notListening = (error: unknown): boolean => isObject(error) && typeof error.code === "string" && Object.hasOwn(NOT_LISTENING, error.code);

/**
 * Connects to the keeper of session `instanceId` and reads its greeting. Rejects when none listens there, or it hangs
 * up before it greets, as one does whose omp exited before it was ready, or it does not greet within `greetMs`.
 */
function connect(dir: string, instanceId: string, greetMs: number | null): Promise<KeeperLink> {
	const log = logOf(dir, instanceId);
	const { promise, resolve, reject } = Promise.withResolvers<KeeperLink>();
	const socket = createConnection(addressOf(socketOf(dir, instanceId)));
	let output!: ReadableStreamDefaultController<Uint8Array>;
	const stdout = new ReadableStream<Uint8Array>({ start: controller => void (output = controller) });
	const ended = Promise.withResolvers<"detach" | "exit">();
	let greeted = false;
	let detached = false;
	/** The stderr tail once the keeper is gone and its log with it. */
	let lastStderr: string | null = null;
	let head = Buffer.alloc(0);
	const silence =
		greetMs === null
			? undefined
			: setTimeout(() => {
					socket.destroy();
					reject(new KeeperSilent(`The session keeper did not greet within ${greetMs / 1000} s.`));
				}, greetMs);

	socket.on("data", (chunk: Buffer) => {
		if (greeted) return output.enqueue(chunk);
		head = Buffer.concat([head, chunk]);
		const end = head.indexOf(0x0a);
		if (end === -1) return;
		let hello: unknown;
		try {
			hello = JSON.parse(head.subarray(0, end).toString("utf8"));
		} catch {
			hello = null;
		}
		const meta = isObject(hello) && hello.type === HELLO && Number.isSafeInteger(hello.pid) ? parseMeta(hello.meta) : null;
		if (!isObject(hello) || !meta) {
			socket.destroy();
			return reject(new Error("The session keeper did not greet as one."));
		}
		greeted = true;
		clearTimeout(silence);
		if (end + 1 < head.length) output.enqueue(head.subarray(end + 1));
		resolve({
			meta,
			ended: ended.promise,
			detach: () => {
				detached = true;
				socket.destroy();
			},
			process: {
				pid: hello.pid as number,
				// omp's `RpcClient` quotes it as an exit code.
				exited: ended.promise.then(() => 0),
				stdin: { write: data => socket.write(data) },
				stdout,
				peekStderr: () => lastStderr ?? tail(log),
				// omp's `RpcClient` also kills a process whose output ended: a hang-up, which must not stop omp.
				kill: () => {
					if (!detached && !socket.destroyed) socket.write(`${JSON.stringify(STOP)}\n`);
				},
			},
		});
	});
	/** Why the connection failed when no keeper listens; any other failure before the greeting is a hang-up. */
	let unreachable: unknown = null;
	socket.on("error", error => {
		if (notListening(error)) unreachable = error;
	});
	socket.on("close", () => {
		clearTimeout(silence);
		// A keeper whose omp exited closes its listener and exits, and Linux resets a connection still waiting in the
		// listener's backlog: that reset, like a plain close, means the keeper hung up, and the reason is in its log.
		if (!greeted) reject(unreachable ?? new Error(`The session keeper hung up before omp was ready. ${tail(log)}`.trim()));
		else if (!detached) {
			// The keeper hangs up once omp exited, so its log holds all omp wrote.
			lastStderr = tail(log);
			rmSync(log, { force: true });
		}
		try {
			output.close();
		} catch {
			// Already closed.
		}
		ended.resolve(detached ? "detach" : "exit");
	});
	return promise;
}

/** What a keeper runs: omp's `argv` in `cwd` with `env`, reading omp's output through omp's `rpc-frame.ts` at `frameModule`. */
export interface KeeperLaunch {
	cwd: string;
	argv: string[];
	env: Record<string, string | undefined>;
	frameModule: string;
	meta: KeeperMeta;
}

/**
 * Starts a keeper for session `instanceId` in `dir`, and connects to it once it listens. Detached, in its own session,
 * so neither the server's exit nor a signal to its process group reaches it.
 */
export async function startKeeper(dir: string, instanceId: string, { cwd, argv, env, frameModule, meta }: KeeperLaunch): Promise<KeeperLink> {
	const socket = socketOf(dir, instanceId);
	const windows = process.platform === "win32";
	if (!windows && Buffer.byteLength(socket) > MAX_SOCKET_PATH_BYTES) throw new Error(`The session socket path is too long for macOS: ${socket}. Set a shorter XDG_CONFIG_HOME.`);
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const log = logOf(dir, instanceId);
	const fd = openSync(log, "a", 0o600);
	let shell: Bun.Subprocess<"ignore", "pipe", number>;
	try {
		// The shell starts the keeper in the background and exits, so the keeper is no child of the server's: whatever
		// stops the server's process tree, not only its process group, misses it.
		const keeper = [process.execPath, keeperScript, socket, JSON.stringify(meta), frameModule, ...argv];
		const starter = windows ? [process.execPath, keeperLaunchScript, log] : ["/bin/sh", "-c", '"$@" >&2 </dev/null & echo $!', "keeper"];
		shell = Bun.spawn([...starter, ...keeper], { cwd, env, stdin: "ignore", stdout: "pipe", stderr: fd, detached: true, windowsHide: true });
	} finally {
		closeSync(fd);
	}
	const pid = Number((await new Response(shell.stdout).text()).trim());
	const running = (): boolean => {
		try {
			process.kill(pid, 0);
			return true;
		} catch {
			return false;
		}
	};
	// Whatever failed the start, a keeper still running holds an omp no server would reach again, so it stops with every
	// process under it. The keeper removes its socket on the way out. This client can see the hang-up first, and a bind
	// can land after that removal. A kill also skips the exit hook. Wait until the process is gone, then remove the path,
	// so the rejection leaves nothing for the next start.
	const release = async (): Promise<void> => {
		if (running()) await stopTree(pid, STUCK_GRACE_MS);
		const until = Date.now() + LISTEN_TIMEOUT_MS;
		while (running() && Date.now() < until) await Bun.sleep(10);
		rmSync(socket, { force: true });
		rmSync(pidFileOf(socket), { force: true });
	};
	const deadline = Date.now() + LISTEN_TIMEOUT_MS;
	let failure: Error | null = null;
	for (;;) {
		try {
			return await connect(dir, instanceId, null);
		} catch (error) {
			if (!notListening(error)) {
				failure = error instanceof Error ? error : new Error(String(error));
				break;
			}
		}
		if (!Number.isSafeInteger(pid) || !running()) {
			failure = new Error(`The session keeper exited. ${tail(log)}`.trim());
			break;
		}
		if (Date.now() > deadline) {
			failure = new Error(`The session keeper did not listen within ${LISTEN_TIMEOUT_MS / 1000} s.`);
			break;
		}
		await Bun.sleep(20);
	}
	await release();
	throw failure;
}

/**
 * Stops the keeper whose pid `pidFile` records, with its omp and every process under it, without its help, by
 * {@link stopTree}. Whether the file named a pid.
 */
async function endKeeper(pidFile: string): Promise<boolean> {
	let pid: number;
	try {
		pid = Number(readFileSync(pidFile, "utf8").trim());
	} catch {
		return false;
	}
	if (!Number.isSafeInteger(pid) || pid <= 1) return false;
	await stopTree(pid, STUCK_GRACE_MS);
	return true;
}

/**
 * Connects to the keeper of session `instanceId`; one that no longer listens leaves no files behind. One that takes the
 * connection and does not greet within {@link GREET_TIMEOUT_MS} is stuck: it is stopped with the omp it holds, so no
 * Resume starts a second omp on the session's file.
 */
export async function attachKeeper(dir: string, instanceId: string): Promise<KeeperLink> {
	const socket = socketOf(dir, instanceId);
	try {
		return await connect(dir, instanceId, GREET_TIMEOUT_MS);
	} catch (error) {
		const stuck = error instanceof KeeperSilent ? `${error.message} ${(await endKeeper(pidFileOf(socket))) ? "It was stopped with the omp it held." : "Its pid is not recorded, so it and its omp may still run."}` : null;
		for (const path of [socket, logOf(dir, instanceId), pidFileOf(socket)]) rmSync(path, { force: true });
		throw stuck === null ? error : new Error(stuck);
	}
}

/** The sessions whose keeper may still listen in `dir`; a log or pid file that lost its keeper is removed. */
export function listKeepers(dir: string): string[] {
	let names: string[];
	try {
		names = readdirSync(dir);
	} catch {
		return [];
	}
	const ids = names.flatMap(name => (name.endsWith(".sock") ? [name.slice(0, -".sock".length)] : []));
	for (const name of names) {
		const id = name.replace(/\.(log|pid)$/, "");
		if (id !== name && !ids.includes(id)) rmSync(join(dir, name), { force: true });
	}
	return ids;
}

/** A keeper running on this computer, whichever port's server started it; its files are the only record of it. */
export interface KeptProcess {
	/** The port of the server that started it, which names its directory. */
	port: number;
	instanceId: string;
	keeperPid: number;
	/** Its session is private, so ending it deletes it. */
	private: boolean;
	/** When it wrote its pid file, which it does as it starts. */
	startedAt: number;
}

/** Whether a process `pid` runs; one this user may not signal runs too. */
function running(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return isObject(error) && error.code === "EPERM";
	}
}

/** The entries of directory `dir`; none when it cannot be read. */
function entriesOf(dir: string): string[] {
	try {
		return readdirSync(dir);
	} catch {
		return [];
	}
}

/**
 * Every keeper whose process runs, in every port's directory under `sessionsRoot`, private when its port's directory
 * under `privateRoot` holds its session. Reads only: another port's files are its server's to clean.
 */
export function listAllKeepers(sessionsRoot = dirname(keepersDir), privateRoot = dirname(privateSessionsDir)): KeptProcess[] {
	return entriesOf(sessionsRoot)
		.filter(port => /^\d+$/.test(port))
		.flatMap(port => {
			const dir = join(sessionsRoot, port);
			return entriesOf(dir).flatMap(name => {
				if (!name.endsWith(".sock")) return [];
				const instanceId = name.slice(0, -".sock".length);
				const pidFile = pidFileOf(join(dir, name));
				let keeperPid: number;
				let startedAt: number;
				try {
					keeperPid = Number(readFileSync(pidFile, "utf8").trim());
					startedAt = statSync(pidFile).mtimeMs;
				} catch {
					return [];
				}
				if (!Number.isSafeInteger(keeperPid) || keeperPid <= 1 || !running(keeperPid)) return [];
				return [{ port: Number(port), instanceId, keeperPid, private: existsSync(join(privateRoot, port, instanceId)), startedAt }];
			});
		});
}

/** How long a kept omp gets to exit once asked to stop; its keeper sends SIGKILL after 6 s. */
const END_TIMEOUT_MS = 10_000;

/**
 * Ends `keeper`'s omp through the keeper, as **End session** does, so the keeper reaps what omp started; a keeper that
 * does not greet, or does not exit in {@link END_TIMEOUT_MS}, is stopped with its tree. Holds when repeated, and leaves
 * none of its files. Only for a keeper no server holds a connection to.
 */
export async function endKept(keeper: KeptProcess, sessionsRoot = dirname(keepersDir)): Promise<void> {
	const dir = join(sessionsRoot, String(keeper.port));
	try {
		const link = await connect(dir, keeper.instanceId, GREET_TIMEOUT_MS);
		link.process.kill();
		const ended = await Promise.race([link.ended, Bun.sleep(END_TIMEOUT_MS).then(() => null)]);
		if (ended === null) link.detach();
	} catch {
		// No keeper greeted: it is gone, or stuck, which the tree stop below covers.
	}
	if (running(keeper.keeperPid)) await stopTree(keeper.keeperPid, STUCK_GRACE_MS);
	const socket = socketOf(dir, keeper.instanceId);
	for (const path of [socket, logOf(dir, keeper.instanceId), pidFileOf(socket)]) rmSync(path, { force: true });
}
