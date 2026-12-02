/**
 * macOS's process calls (`libproc.h`, `sysctl.h`), which read what `ps` and `lsof` print without starting either:
 * one call per process instead of a process per read. Struct offsets are those of the arm64 and x86_64 SDK headers,
 * which share them. Every read answers `null` or nothing for a process that is gone, or one this user may not inspect.
 */
import { dlopen, FFIType, ptr } from "bun:ffi";

const PROC_PIDLISTFDS = 1;
const PROC_PIDTBSDINFO = 3;
const PROC_PIDVNODEPATHINFO = 9;
const PROC_PIDFDSOCKETINFO = 3;
const PROX_FDTYPE_SOCKET = 2;
const SOCKINFO_TCP = 2;
const TSI_S_LISTEN = 1;
const RUSAGE_INFO_V0 = 0;
const CTL_KERN = 1;
const KERN_PROCARGS2 = 49;

/** `struct proc_bsdinfo`: its size, and where the parent, the process group, and the start time sit. */
const BSDINFO = { size: 136, ppid: 16, pgid: 100, startSec: 120 };
/** `struct proc_vnodepathinfo`: its size, and where the working directory's path starts. */
const VNODEPATH = { size: 2352, cwd: 152, max: 1024 };
/** `struct socket_fdinfo`: its size, the socket kind, the TCP state, and the local port in network order. */
const SOCKET = { size: 792, kind: 256, state: 344, port: 268 };
/** `struct rusage_info_v0` as 64-bit words: user and system time in Mach ticks, resident memory, and footprint. */
const RUSAGE = { words: 12, user: 2, system: 3, resident: 8, footprint: 9 };
/** The longest argument list `KERN_PROCARGS2` returns, macOS's `kern.argmax`. */
const ARGS_MAX = 1024 * 1024;

/** One process's identity: its parent, its process group, and its start time as `ps` prints `lstart`. */
export interface ProcIdentity {
	ppid: number;
	pgid: number;
	started: string;
}

export interface ProcUsage {
	/** User and system CPU time so far, in nanoseconds. */
	cpuNs: number;
	rssKb: number;
	footprintKb: number;
}

export interface Libproc {
	/** Every pid now. */
	allPids(): number[];
	/** The pids whose parent is `pid`. */
	childPids(pid: number): number[];
	identity(pid: number): ProcIdentity | null;
	/** The command line, as `ps`'s `args` prints it. */
	command(pid: number): string | null;
	usage(pid: number): ProcUsage | null;
	/** The working directory. */
	cwd(pid: number): string | null;
	/** The TCP ports `pid` listens on. */
	listeningPorts(pid: number): number[];
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** `ps`'s `lstart` in the C locale for a start at `seconds` since the epoch, its spaces single as `parsePs` keeps them, such as `Wed Dec 2 15:51:41 2026`, so a start read here equals one `ps` read. */
export function lstartOf(seconds: number): string {
	const at = new Date(seconds * 1000);
	const time = [at.getHours(), at.getMinutes(), at.getSeconds()].map(part => String(part).padStart(2, "0")).join(":");
	return `${DAYS[at.getDay()]} ${MONTHS[at.getMonth()]} ${at.getDate()} ${time} ${at.getFullYear()}`;
}

let loaded: Libproc | null | undefined;

/** macOS's process calls, loaded once; `null` off macOS or when they cannot load. */
export function loadLibproc(): Libproc | null {
	if (loaded !== undefined) return loaded;
	loaded = null;
	if (process.platform !== "darwin") return null;
	try {
		loaded = open();
	} catch {}
	return loaded;
}

function open(): Libproc {
	const { symbols: proc } = dlopen("/usr/lib/libproc.dylib", {
		proc_listallpids: { args: [FFIType.ptr, FFIType.i32], returns: FFIType.i32 },
		proc_listchildpids: { args: [FFIType.i32, FFIType.ptr, FFIType.i32], returns: FFIType.i32 },
		proc_pidinfo: { args: [FFIType.i32, FFIType.i32, FFIType.u64, FFIType.ptr, FFIType.i32], returns: FFIType.i32 },
		proc_pidfdinfo: { args: [FFIType.i32, FFIType.i32, FFIType.i32, FFIType.ptr, FFIType.i32], returns: FFIType.i32 },
		proc_pid_rusage: { args: [FFIType.i32, FFIType.i32, FFIType.ptr], returns: FFIType.i32 },
	});
	const { symbols: system } = dlopen("/usr/lib/libSystem.B.dylib", {
		sysctl: { args: [FFIType.ptr, FFIType.u32, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.u64], returns: FFIType.i32 },
		mach_timebase_info: { args: [FFIType.ptr], returns: FFIType.i32 },
	});
	const timebase = new Uint32Array(2);
	system.mach_timebase_info(ptr(timebase));
	const nsPerTick = timebase[0]! / timebase[1]!;

	let pids = new Int32Array(4096);
	/** The pids `fill` writes into a buffer of `bytes`, which grows until they fit. */
	const listPids = (fill: (buffer: Int32Array) => number): number[] => {
		for (;;) {
			const count = fill(pids);
			if (count <= 0) return [];
			if (count < pids.length) return Array.from(pids.subarray(0, count)).filter(pid => pid > 0);
			pids = new Int32Array(pids.length * 2);
		}
	};
	const bsd = new Uint8Array(BSDINFO.size);
	const bsdView = new DataView(bsd.buffer);
	const vnode = new Uint8Array(VNODEPATH.size);
	const socket = new Uint8Array(SOCKET.size);
	const socketView = new DataView(socket.buffer);
	const rusage = new BigUint64Array(RUSAGE.words);
	let fds = new Int32Array(512);
	let args: Uint8Array | undefined;
	const mib = new Int32Array([CTL_KERN, KERN_PROCARGS2, 0]);
	const argsLength = new BigUint64Array(1);
	const cString = (bytes: Uint8Array, from: number, max: number): string => {
		const end = bytes.indexOf(0, from);
		return Buffer.from(bytes.buffer, bytes.byteOffset + from, (end === -1 ? from + max : Math.min(end, from + max)) - from).toString("utf8");
	};

	return {
		// Both answer a count of pids, not of bytes.
		allPids: () => listPids(buffer => proc.proc_listallpids(ptr(buffer), buffer.byteLength)),
		childPids: pid => listPids(buffer => proc.proc_listchildpids(pid, ptr(buffer), buffer.byteLength)),
		identity: pid => {
			if (proc.proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, ptr(bsd), BSDINFO.size) !== BSDINFO.size) return null;
			return {
				ppid: bsdView.getUint32(BSDINFO.ppid, true),
				pgid: bsdView.getUint32(BSDINFO.pgid, true),
				started: lstartOf(Number(bsdView.getBigUint64(BSDINFO.startSec, true))),
			};
		},
		command: pid => {
			args ??= new Uint8Array(ARGS_MAX);
			mib[2] = pid;
			argsLength[0] = BigInt(args.byteLength);
			if (system.sysctl(ptr(mib), 3, ptr(args), ptr(argsLength), null, 0) !== 0) return null;
			// An argument count, the executable's path and its padding, then the arguments, each ended by a NUL.
			const length = Number(argsLength[0]);
			const count = new DataView(args.buffer).getInt32(0, true);
			let at = args.indexOf(0, 4);
			if (at === -1 || at >= length) return null;
			while (at < length && args[at] === 0) at++;
			const parts: string[] = [];
			while (parts.length < count && at < length) {
				const end = args.indexOf(0, at);
				const stop = end === -1 || end > length ? length : end;
				parts.push(Buffer.from(args.buffer, at, stop - at).toString("utf8"));
				at = stop + 1;
			}
			return parts.join(" ");
		},
		usage: pid => {
			if (proc.proc_pid_rusage(pid, RUSAGE_INFO_V0, ptr(rusage)) !== 0) return null;
			return {
				cpuNs: Number((rusage[RUSAGE.user] as bigint) + (rusage[RUSAGE.system] as bigint)) * nsPerTick,
				rssKb: Number((rusage[RUSAGE.resident] as bigint) / 1024n),
				footprintKb: Number((rusage[RUSAGE.footprint] as bigint) / 1024n),
			};
		},
		cwd: pid => {
			if (proc.proc_pidinfo(pid, PROC_PIDVNODEPATHINFO, 0, ptr(vnode), VNODEPATH.size) !== VNODEPATH.size) return null;
			return cString(vnode, VNODEPATH.cwd, VNODEPATH.max) || null;
		},
		listeningPorts: pid => {
			let bytes: number;
			// Each `proc_fdinfo` is a descriptor and its type, two 32-bit words.
			for (;;) {
				bytes = proc.proc_pidinfo(pid, PROC_PIDLISTFDS, 0, ptr(fds), fds.byteLength);
				if (bytes < fds.byteLength) break;
				fds = new Int32Array(fds.length * 2);
			}
			const ports: number[] = [];
			for (let word = 0; word + 1 < bytes / 4; word += 2) {
				if (fds[word + 1] !== PROX_FDTYPE_SOCKET) continue;
				if (proc.proc_pidfdinfo(pid, fds[word]!, PROC_PIDFDSOCKETINFO, ptr(socket), SOCKET.size) !== SOCKET.size) continue;
				if (socketView.getInt32(SOCKET.kind, true) !== SOCKINFO_TCP || socketView.getInt32(SOCKET.state, true) !== TSI_S_LISTEN) continue;
				const port = socketView.getUint16(SOCKET.port, false);
				if (!ports.includes(port)) ports.push(port);
			}
			return ports;
		},
	};
}
