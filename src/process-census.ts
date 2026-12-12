/**
 * The processes one root process started, which a session keeper (`src/keeper.ts`) stops with omp. omp's background
 * jobs, kernels, and subagents lead process groups or sessions of their own and are reparented once omp exits, so only
 * a note taken while omp is still their parent finds them; a process omp started since the last note escapes.
 * The server's session process list (`src/server/session-processes.ts`) reads the same table, so this stays a leaf the keeper bundle loads.
 */
import { dlopen, FFIType, type Pointer, ptr } from "bun:ffi";
import { readdirSync, readFileSync, readlinkSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { type Libproc, loadLibproc } from "./libproc";
import { winProcesses } from "./winproc";

/** One process as `ps` lists it. */
export interface ProcessRow {
	pid: number;
	ppid: number;
	pgid: number;
	/** `ps`'s `lstart` in the C locale, such as `Thu Oct 23 11:21:58 2026`; with the pid it names the process. */
	started: string;
	/** Resident memory in KiB. */
	rssKb: number;
	/** macOS's footprint in KiB, which counts compressed and swapped pages that `rssKb` misses; set only where {@link readProcessTableWithFootprints} read it. */
	footprintKb?: number;
	/** `ps`'s `%cpu`: percent of one core, so a busy process can pass 100; on macOS a decaying average of recent use. */
	cpuPercent: number;
	/** The command line, as `ps` prints it. */
	command: string;
}

/** Every process by pid. */
export type ProcessTable = Map<number, ProcessRow>;

/** Processes by pid, each with its start time, which tells it from a later process that reuses the pid. */
export type Processes = Map<number, string>;

/** `ps` with the columns {@link parsePs} reads, and the locale that keeps `lstart` in English for `Date.parse` and `%cpu`'s decimal point a dot. */
export const PS_ARGV = ["ps", "-A", "-ww", "-o", "pid=,ppid=,pgid=,rss=,pcpu=,lstart=,args="];
export const PS_ENV = { LC_ALL: "C" };

/**
 * omp's shared workers run a command with this prefix (omp's `cli/worker-selectors.ts`). omp spawns each detached under
 * whichever omp first needs it, and every other omp on the computer uses it after, so it is never that session's to stop.
 */
export const OMP_WORKER_PREFIX = "__omp_worker_";

const PS_LINE = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+(?:\.\d+)?)\s+(\S+\s+\S+\s+\S+\s+\S+\s+\S+)\s?(.*)$/;

/** The table `ps` printed with {@link PS_ARGV}; a line it cannot read is skipped. */
export function parsePs(text: string): ProcessTable {
	const table: ProcessTable = new Map();
	for (const line of text.split("\n")) {
		const match = PS_LINE.exec(line);
		if (!match) continue;
		const [, pid, ppid, pgid, rss, cpu, started, command] = match;
		table.set(Number(pid), {
			pid: Number(pid),
			ppid: Number(ppid),
			pgid: Number(pgid),
			started: started.split(/\s+/).join(" "),
			rssKb: Number(rss),
			cpuPercent: Number(cpu),
			command: command.trim(),
		});
	}
	return table;
}

/** `lsof` listing every TCP port this user's processes listen on, in the fields {@link parseListeners} reads. */
export const LISTENERS_ARGV = ["lsof", "-nP", "-iTCP", "-sTCP:LISTEN", "-Fpn"];

/** The ports each pid listens on, sorted and unique, from {@link LISTENERS_ARGV}'s output: a `p<pid>` line, then an `n<address>:<port>` line per socket. */
export function parseListeners(text: string): Map<number, number[]> {
	const ports = new Map<number, Set<number>>();
	let pid: number | null = null;
	for (const line of text.split("\n")) {
		if (line.startsWith("p")) pid = Number(line.slice(1));
		else if (line.startsWith("n") && pid !== null) {
			const port = Number(line.slice(line.lastIndexOf(":") + 1));
			if (Number.isInteger(port) && port > 0) ports.set(pid, (ports.get(pid) ?? new Set()).add(port));
		}
	}
	return new Map([...ports].map(([each, set]) => [each, [...set].sort((a, b) => a - b)]));
}

/** `lsof` listing the working directory of each of `pids`, in the fields {@link parseCwds} reads. */
export const cwdsArgv = (pids: readonly number[]): string[] => ["lsof", "-a", "-d", "cwd", "-Fpn", "-p", pids.join(",")];

/** The working directory of each pid, from {@link cwdsArgv}'s output: a `p<pid>` line, then its `n<path>` line. */
export function parseCwds(text: string): Map<number, string> {
	const cwds = new Map<number, string>();
	let pid: number | null = null;
	for (const line of text.split("\n")) {
		if (line.startsWith("p")) pid = Number(line.slice(1));
		else if (line.startsWith("n") && pid !== null) cwds.set(pid, line.slice(1));
	}
	return cwds;
}

/** `lsof` listing every file each of `pids` holds open, in the fields {@link parseOpenSessionFiles} reads. */
export const openFilesArgv = (pids: readonly number[]): string[] => ["lsof", "-nP", "-w", "-Fpn", "-p", pids.join(",")];

/**
 * The first omp session file each pid holds open, from {@link openFilesArgv}'s output: a `<root>/<dir>/<file>.jsonl`, one
 * directory below omp's sessions root `root`, so a subagent's deeper file or a `.lock` sidecar never counts.
 */
export function parseOpenSessionFiles(text: string, root: string): Map<number, string> {
	const files = new Map<number, string>();
	let pid: number | null = null;
	for (const line of text.split("\n")) {
		if (line.startsWith("p")) pid = Number(line.slice(1));
		else if (line.startsWith("n") && pid !== null && !files.has(pid)) {
			const path = line.slice(1);
			if (path.endsWith(".jsonl") && !basename(path).startsWith(".") && dirname(dirname(path)) === root) files.set(pid, path);
		}
	}
	return files;
}

/** `ps` printing each of `pids` with its environment after its command, in the form {@link parseSessionFiles} reads; macOS only. */
export const environmentsArgv = (pids: readonly number[]): string[] => ["ps", "-E", "-ww", "-o", "pid=,command=", "-p", pids.join(",")];

const SESSION_FILE = / PI_SESSION_FILE=(\S+)/;
const LAUNCHD_SERVICE = / XPC_SERVICE_NAME=(\S+)/;

/**
 * The omp session file of each process an omp bash tool started, from {@link environmentsArgv}'s output: omp's bash tool sets
 * `PI_SESSION_FILE` in each command's environment, and whatever the command starts inherits it. An app that `open` started
 * from such a command inherits it too, but launchd gives the app its own `XPC_SERVICE_NAME`, `application.<bundle id>.…`,
 * where a command keeps the one of the terminal or dashboard it runs under, `ownService`; such an app, like Docker Desktop,
 * is yours, so it is left out.
 */
export function parseSessionFiles(text: string, ownService: string | undefined): Map<number, string> {
	const files = new Map<number, string>();
	for (const line of text.split("\n")) {
		const match = /^\s*(\d+)\s(.*)$/.exec(line);
		if (!match) continue;
		const file = SESSION_FILE.exec(match[2])?.[1];
		if (!file) continue;
		const service = LAUNCHD_SERVICE.exec(match[2])?.[1];
		if (service?.startsWith("application.") && service !== ownService) continue;
		files.set(Number(match[1]), file);
	}
	return files;
}

/** TCP listen state in `/proc/net/tcp`. */
const PROC_LISTEN = "0A";

function listenInodes(text: string): Map<string, number> {
	const inodes = new Map<string, number>();
	for (const line of text.split("\n").slice(1)) {
		const fields = line.trim().split(/\s+/);
		if (fields.length < 10 || fields[3] !== PROC_LISTEN) continue;
		const port = Number.parseInt(fields[1]?.split(":")[1] ?? "", 16);
		const inode = fields[9];
		if (inode && Number.isInteger(port) && port > 0) inodes.set(inode, port);
	}
	return inodes;
}

/** Listening ports by pid, from a Linux `/proc` tree. Used when `lsof` is not installed. */
export function listeningPortsIn(procRoot: string): Map<number, number[]> {
	const inodes = new Map<string, number>();
	for (const name of ["net/tcp", "net/tcp6"]) {
		try {
			for (const [inode, port] of listenInodes(readFileSync(join(procRoot, name), "utf8"))) inodes.set(inode, port);
		} catch {
			// That stack's table is absent.
		}
	}
	const ports = new Map<number, Set<number>>();
	let names: string[] = [];
	try {
		names = readdirSync(procRoot);
	} catch {
		return new Map();
	}
	for (const pidText of names) {
		if (!/^\d+$/.test(pidText)) continue;
		const pid = Number(pidText);
		let fds: string[] = [];
		try {
			fds = readdirSync(join(procRoot, pidText, "fd"));
		} catch {
			continue;
		}
		for (const fd of fds) {
			let link = "";
			try {
				link = readlinkSync(join(procRoot, pidText, "fd", fd));
			} catch {
				continue;
			}
			const inode = /^socket:\[(\d+)\]$/.exec(link)?.[1];
			const port = inode ? inodes.get(inode) : undefined;
			if (port === undefined) continue;
			const set = ports.get(pid) ?? new Set<number>();
			set.add(port);
			ports.set(pid, set);
		}
	}
	return new Map([...ports].map(([pid, set]) => [pid, [...set].sort((a, b) => a - b)]));
}

/** Working directories from `/proc/<pid>/cwd`, for the pids that still have one. */
export function cwdsIn(procRoot: string, pids: readonly number[]): Map<number, string> {
	const cwds = new Map<number, string>();
	for (const pid of pids) {
		try {
			cwds.set(pid, readlinkSync(join(procRoot, String(pid), "cwd")));
		} catch {
			// The process exited, or its directory is unreadable.
		}
	}
	return cwds;
}

/** The omp session file in each of `pids`' environment under `procRoot`, for the pids that have one, as {@link parseSessionFiles} reads it on macOS. */
export function sessionFilesIn(procRoot: string, pids: readonly number[]): Map<number, string> {
	const files = new Map<number, string>();
	for (const pid of pids) {
		let environ: string;
		try {
			environ = readFileSync(join(procRoot, String(pid), "environ"), "utf8");
		} catch {
			continue;
		}
		const entry = environ.split("\0").find(each => each.startsWith("PI_SESSION_FILE="));
		if (entry) files.set(pid, entry.slice("PI_SESSION_FILE=".length));
	}
	return files;
}

/** Absolute paths open as file descriptors under `procRoot`. */
export function openPathsIn(procRoot: string): string[] {
	const paths: string[] = [];
	let names: string[] = [];
	try {
		names = readdirSync(procRoot);
	} catch {
		return paths;
	}
	for (const pidText of names) {
		if (!/^\d+$/.test(pidText)) continue;
		let fds: string[] = [];
		try {
			fds = readdirSync(join(procRoot, pidText, "fd"));
		} catch {
			continue;
		}
		for (const fd of fds) {
			try {
				const link = readlinkSync(join(procRoot, pidText, "fd", fd));
				if (link.startsWith("/")) paths.push(link);
			} catch {
				// The descriptor closed while it was listed.
			}
		}
	}
	return paths;
}

/** The environment `ps` runs in: this process's, with {@link PS_ENV}'s fixed locale. */
const psEnv = (): Record<string, string | undefined> => ({ ...process.env, ...PS_ENV });

/** Every process now; `null` when `ps` failed. Only the keeper's {@link ProcessCensus.note} reads it this way, as it must note before omp exits. */
function processTable(): ProcessTable | null {
	if (process.platform === "win32") return windowsTable();
	const ps = Bun.spawnSync(PS_ARGV, { env: psEnv() });
	return ps.success ? parsePs(ps.stdout.toString()) : null;
}

/** Every process now on Windows, which has no process groups, so each row is a group of its own; CPU share is not read yet. */
function windowsTable(): ProcessTable | null {
	const rows = winProcesses();
	return rows && new Map(rows.map(row => [row.pid, { ...row, pgid: row.pid, cpuPercent: 0 }]));
}

/** How long a `ps` read without blocking may run before it counts as failed. */
const PS_TIMEOUT_MS = 10_000;

/** Every process now, read without blocking the event loop; `null` when `ps` failed or ran past {@link PS_TIMEOUT_MS}. */
export async function readProcessTable(): Promise<ProcessTable | null> {
	if (process.platform === "win32") return windowsTable();
	try {
		const ps = Bun.spawn(PS_ARGV, { env: psEnv(), stdout: "pipe", stderr: "ignore", timeout: PS_TIMEOUT_MS });
		const [text, code] = await Promise.all([new Response(ps.stdout).text(), ps.exited]);
		return code === 0 ? parsePs(text) : null;
	} catch {
		return null;
	}
}

/** `proc_pid_rusage`'s `rusage_info_v0` as 64-bit words: a 16-byte uuid, then counters, `ri_phys_footprint` the eighth. */
const RUSAGE_INFO_V0 = 0;
const RUSAGE_WORDS = 12;
const PHYS_FOOTPRINT_WORD = 9;

type ProcPidRusage = (pid: number, flavor: number, buffer: Pointer) => number;
let procPidRusage: ProcPidRusage | null | undefined;

/** libproc's `proc_pid_rusage`, loaded once; `null` off macOS or when it cannot load. */
function loadProcPidRusage(): ProcPidRusage | null {
	if (procPidRusage !== undefined) return procPidRusage;
	procPidRusage = null;
	if (process.platform !== "darwin") return null;
	try {
		procPidRusage = dlopen("/usr/lib/libproc.dylib", { proc_pid_rusage: { args: [FFIType.i32, FFIType.i32, FFIType.ptr], returns: FFIType.i32 } }).symbols.proc_pid_rusage;
	} catch {}
	return procPidRusage;
}

/**
 * Every process now with its footprint, the number Activity Monitor shows, read through libproc on macOS and by `ps`
 * elsewhere; `null` when `ps` failed. Off macOS rows keep only `rssKb`. Footprint counts compressed and swapped pages that resident memory misses, and leaves out pages a
 * process freed but the system has not taken back yet, which Bun keeps by the hundreds of megabytes after a burst.
 */
export async function readProcessTableWithFootprints(): Promise<ProcessTable | null> {
	const lib = loadLibproc();
	if (lib) return nativeTable(lib);
	const table = await readProcessTable();
	const rusage = loadProcPidRusage();
	if (!table || !rusage) return table;
	const info = new BigUint64Array(RUSAGE_WORDS);
	const pointer = ptr(info);
	for (const row of table.values()) {
		if (rusage(row.pid, RUSAGE_INFO_V0, pointer) === 0) row.footprintKb = Number((info[PHYS_FOOTPRINT_WORD] as bigint) / 1024n);
	}
	return table;
}

/** Each process's CPU time at the last {@link nativeTable}, which the next one measures its `cpuPercent` from. */
let lastCpu = new Map<number, { started: string; cpuNs: number; at: number }>();

/**
 * Every process this user may inspect, read through libproc with no `ps`. `cpuPercent` is the share of one core a
 * process used since the previous read, so a process first seen shows 0.
 */
function nativeTable(lib: Libproc): ProcessTable {
	const table: ProcessTable = new Map();
	const at = performance.now();
	const cpu = new Map<number, { started: string; cpuNs: number; at: number }>();
	for (const pid of lib.allPids()) {
		const identity = lib.identity(pid);
		if (!identity) continue;
		const usage = lib.usage(pid);
		const last = lastCpu.get(pid);
		const before = usage && last?.started === identity.started ? last : null;
		const cpuPercent = usage && before && at > before.at ? Math.max(0, ((usage.cpuNs - before.cpuNs) / ((at - before.at) * 1e6)) * 100) : 0;
		if (usage) cpu.set(pid, { started: identity.started, cpuNs: usage.cpuNs, at });
		const memory = usage ? { rssKb: usage.rssKb, footprintKb: usage.footprintKb } : { rssKb: 0 };
		table.set(pid, { pid, ...identity, ...memory, cpuPercent: Math.round(cpuPercent * 10) / 10, command: lib.command(pid) ?? "" });
	}
	lastCpu = cpu;
	return table;
}

/** {@link descendants} read through libproc, from `root` down, with no table of every process. */
function nativeDescendants(lib: Libproc, root: number): Processes {
	const found: Processes = new Map();
	const queue = lib.childPids(root);
	for (let pid = queue.shift(); pid !== undefined; pid = queue.shift()) {
		const identity = lib.identity(pid);
		if (!identity || lib.command(pid)?.includes(OMP_WORKER_PREFIX)) continue;
		found.set(pid, identity.started);
		queue.push(...lib.childPids(pid));
	}
	return found;
}

/** Each process's start time now, by pid: libproc's on macOS, else a `ps` table read without blocking; `null` when `ps` failed. */
async function startsNow(): Promise<((pid: number) => string | undefined) | null> {
	const lib = loadLibproc();
	if (lib) return pid => lib.identity(pid)?.started;
	const table = await readProcessTable();
	return table && (pid => table.get(pid)?.started);
}

/** The processes under `root` in `table`, without `root`, and without omp's shared workers and what they started. */
export function descendants(table: ProcessTable, root: number): Processes {
	const children = new Map<number, number[]>();
	for (const { pid, ppid } of table.values()) {
		const siblings = children.get(ppid);
		if (siblings) siblings.push(pid);
		else children.set(ppid, [pid]);
	}
	const found: Processes = new Map();
	const queue = [...(children.get(root) ?? [])];
	for (let pid = queue.shift(); pid !== undefined; pid = queue.shift()) {
		const row = table.get(pid);
		if (!row || row.command.includes(OMP_WORKER_PREFIX)) continue;
		found.set(pid, row.started);
		queue.push(...(children.get(pid) ?? []));
	}
	return found;
}

/** A session's processes: omp with what shares its process group, its MCP servers, and each other process group under it, a job. */
export interface SessionGroups {
	omp: ProcessRow[];
	/** Each job's processes, by process group id. */
	jobs: Map<number, ProcessRow[]>;
}

/** The process groups under `root`, as {@link SessionGroups}; `null` when `table` does not list `root`. */
export function sessionGroups(table: ProcessTable, root: number): SessionGroups | null {
	const omp = table.get(root);
	if (!omp) return null;
	const groups: SessionGroups = { omp: [omp], jobs: new Map() };
	for (const pid of descendants(table, root).keys()) {
		const row = table.get(pid);
		if (!row) continue;
		if (row.pgid === omp.pgid) groups.omp.push(row);
		else groups.jobs.set(row.pgid, [...(groups.jobs.get(row.pgid) ?? []), row]);
	}
	return groups;
}

/** Sends `name` to `pid`, which may be gone already. */
function signal(pid: number, name: NodeJS.Signals): void {
	try {
		process.kill(pid, name);
	} catch {
		// Gone already.
	}
}

/** Forgets the processes that no longer run under their start time, as `startedOf` reads it; whether it could read. */
function forgetGone(processes: Processes, startedOf: ((pid: number) => string | undefined) | null): boolean {
	if (!startedOf) return false;
	for (const [pid, started] of processes) if (startedOf(pid) !== started) processes.delete(pid);
	return true;
}

/**
 * Stops `processes`: SIGTERM, then SIGKILL after `graceMs` to those still running under the start time they had, so
 * a pid that a later process reuses is never signalled. Settles once none runs, or at the grace's end. Reads libproc
 * on macOS, else `ps` without blocking.
 */
export async function terminate(processes: Processes, graceMs: number): Promise<void> {
	let listed = forgetGone(processes, await startsNow());
	for (const pid of processes.keys()) signal(pid, "SIGTERM");
	const deadline = Date.now() + graceMs;
	while ((processes.size > 0 || !listed) && Date.now() < deadline) {
		await Bun.sleep(50);
		listed = forgetGone(processes, await startsNow());
	}
	for (const pid of processes.keys()) signal(pid, "SIGKILL");
	if (!listed) console.error(`omp-agents: ps failed, so these processes may still run: ${[...processes.keys()].join(" ")}`);
}

/** Stops `root` and every process under it now, as one `ps` finds them, by {@link terminate}, without blocking the server. */
export async function stopTree(root: number, graceMs: number): Promise<void> {
	const lib = loadLibproc();
	if (lib) {
		const started = lib.identity(root)?.started;
		return terminate(new Map([...(started === undefined ? [] : ([[root, started]] as const)), ...nativeDescendants(lib, root)]), graceMs);
	}
	const table = await readProcessTable();
	if (!table) return void console.error(`omp-agents: ps failed, so process ${root} and what it started may still run`);
	const started = table.get(root)?.started;
	const tree: Processes = new Map(started === undefined ? [] : [[root, started]]);
	for (const [pid, at] of descendants(table, root)) tree.set(pid, at);
	await terminate(tree, graceMs);
}

export interface CensusTimes {
	/** How often the census notes the processes under the root on its own. */
	everyMs: number;
	/** How long {@link ProcessCensus.noteSoon} waits, so a burst of calls costs one `ps`. */
	soonMs: number;
	/** How long a reaped process gets to exit on SIGTERM before SIGKILL. */
	graceMs: number;
}

export class ProcessCensus {
	readonly #root: number;
	readonly #times: CensusTimes;
	/** The processes seen under the root, as last seen. */
	readonly #noted: Processes = new Map();
	readonly #every: NodeJS.Timeout;
	#soon: NodeJS.Timeout | undefined;
	#reaping: Promise<void> | null = null;
	/** Whether a tool call ended since the last note began, so the root may have started something new. */
	#toolEnded = true;
	/** Whether a note without blocking is reading `ps` now. */
	#reading = false;

	constructor(root: number, times: CensusTimes) {
		this.#root = root;
		this.#times = times;
		this.#every = setInterval(() => {
			// An idle root starts nothing new: sample only after a tool call ended, or to forget noted processes that are gone.
			if (this.#toolEnded || this.#noted.size > 0) void this.#noteWithoutBlocking();
		}, times.everyMs);
	}

	/** Adds `table`'s processes under the root to the noted set, and forgets the noted ones it no longer lists. */
	#record(table: ProcessTable): void {
		forgetGone(this.#noted, pid => table.get(pid)?.started);
		for (const [pid, started] of descendants(table, this.#root)) this.#noted.set(pid, started);
	}

	/** {@link #record} through libproc: a walk down from the root and a check of each noted process, no `ps`. */
	#recordNative(lib: Libproc): void {
		forgetGone(this.#noted, pid => lib.identity(pid)?.started);
		for (const [pid, started] of nativeDescendants(lib, this.#root)) this.#noted.set(pid, started);
	}

	/**
	 * Notes the processes under the root now, blocking until `ps` answers, and forgets the noted ones that are gone;
	 * nothing once {@link reap} took the noted set. For the note that must land before the root exits.
	 */
	note(): void {
		if (this.#reaping) return;
		this.#toolEnded = false;
		const lib = loadLibproc();
		if (lib) return this.#recordNative(lib);
		const table = processTable();
		if (table) this.#record(table);
	}

	/** {@link note} without blocking the event loop; skipped while another such note reads `ps`, and dropped if {@link reap} began meanwhile. */
	async #noteWithoutBlocking(): Promise<void> {
		if (this.#reaping || this.#reading) return;
		const lib = loadLibproc();
		// libproc answers at once, in a fraction of a millisecond for omp's tree, so it never waits on another process.
		if (lib) return this.note();
		this.#reading = true;
		this.#toolEnded = false;
		try {
			const table = await readProcessTable();
			if (table && !this.#reaping) this.#record(table);
		} finally {
			this.#reading = false;
		}
	}

	/** Notes them in a moment, as an async tool call starts its background job just after it returns. */
	noteSoon(): void {
		if (this.#reaping) return;
		this.#toolEnded = true;
		this.#soon ??= setTimeout(() => {
			this.#soon = undefined;
			void this.#noteWithoutBlocking();
		}, this.#times.soonMs);
	}

	/**
	 * Stops noting, and stops every noted process: SIGTERM, then SIGKILL to those left after the grace. It goes by the
	 * noted set alone, which is all a root that exited leaves to find them by. Settles once none runs.
	 */
	reap(): Promise<void> {
		this.#reaping ??= (async () => {
			clearInterval(this.#every);
			clearTimeout(this.#soon);
			await terminate(this.#noted, this.#times.graceMs);
		})();
		return this.#reaping;
	}
}
