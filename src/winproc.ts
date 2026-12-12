/**
 * Windows's process calls (Toolhelp, `GetProcessTimes`, `NtQueryInformationProcess`), which give `src/process-census.ts`
 * what `ps` gives it elsewhere, in this process. A leaf, as `src/libproc.ts` is, so the keeper's bundle can load it.
 */
import { dlopen, FFIType, ptr } from "bun:ffi";

/** One process: `started` is its creation time in 100 ns units, which with the pid names it. */
export interface WinProcess {
	pid: number;
	ppid: number;
	started: string;
	rssKb: number;
	command: string;
}

const SNAP_PROCESS = 0x2;
const QUERY_LIMITED = 0x1000;
/** `PROCESS_SET_QUOTA` and `PROCESS_TERMINATE`, which a process joining a job must grant. */
const JOIN_JOB = 0x101;
const INVALID_HANDLE = 0xffffffffffffffffn;
/** `sizeof(PROCESSENTRY32W)` on 64-bit Windows, and the offsets of the fields read. */
const ENTRY_BYTES = 568;
const ENTRY_PID = 8;
const ENTRY_PPID = 32;
const ENTRY_NAME = 44;
/** `PROCESS_MEMORY_COUNTERS` and its `WorkingSetSize`. */
const MEMORY_BYTES = 72;
const WORKING_SET = 16;
/** `ProcessCommandLineInformation`, a `UNICODE_STRING` followed by its text. */
const COMMAND_LINE = 60;
const COMMAND_HEADER = 16;

const load = () => ({
	kernel: dlopen("kernel32.dll", {
		CreateToolhelp32Snapshot: { args: [FFIType.u32, FFIType.u32], returns: FFIType.u64 },
		Process32FirstW: { args: [FFIType.u64, FFIType.ptr], returns: FFIType.i32 },
		Process32NextW: { args: [FFIType.u64, FFIType.ptr], returns: FFIType.i32 },
		OpenProcess: { args: [FFIType.u32, FFIType.i32, FFIType.u32], returns: FFIType.u64 },
		GetProcessTimes: { args: [FFIType.u64, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
		K32GetProcessMemoryInfo: { args: [FFIType.u64, FFIType.ptr, FFIType.u32], returns: FFIType.i32 },
		CreateJobObjectW: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.u64 },
		AssignProcessToJobObject: { args: [FFIType.u64, FFIType.u64], returns: FFIType.i32 },
		TerminateJobObject: { args: [FFIType.u64, FFIType.u32], returns: FFIType.i32 },
		CloseHandle: { args: [FFIType.u64], returns: FFIType.i32 },
	}).symbols,
	nt: dlopen("ntdll.dll", {
		NtQueryInformationProcess: { args: [FFIType.u64, FFIType.u32, FFIType.ptr, FFIType.u32, FFIType.ptr], returns: FFIType.i32 },
	}).symbols,
});
let libraries: ReturnType<typeof load> | undefined;

/** Every process this user may inspect; one it may not open is left out, since nothing could stop it either. `null` when Windows gave no list. */
export function winProcesses(): WinProcess[] | null {
	libraries ??= load();
	const { kernel, nt } = libraries;
	const snapshot = BigInt(kernel.CreateToolhelp32Snapshot(SNAP_PROCESS, 0));
	if (snapshot === INVALID_HANDLE) return null;
	const found: WinProcess[] = [];
	try {
		const entry = Buffer.alloc(ENTRY_BYTES);
		entry.writeUInt32LE(ENTRY_BYTES, 0);
		const times = new BigUint64Array(4);
		const memory = Buffer.alloc(MEMORY_BYTES);
		const text = Buffer.alloc(COMMAND_HEADER + 65_536);
		const length = new Uint32Array(1);
		for (let more = kernel.Process32FirstW(snapshot, ptr(entry)); more !== 0; more = kernel.Process32NextW(snapshot, ptr(entry))) {
			const pid = entry.readUInt32LE(ENTRY_PID);
			const handle = BigInt(kernel.OpenProcess(QUERY_LIMITED, 0, pid));
			if (handle === 0n) continue;
			try {
				// A process that exited stays listed, with an exit time, while anything holds a handle to it.
				if (kernel.GetProcessTimes(handle, ptr(times), ptr(times, 8), ptr(times, 16), ptr(times, 24)) === 0 || times[1] !== 0n) continue;
				memory.writeUInt32LE(MEMORY_BYTES, 0);
				const rss = kernel.K32GetProcessMemoryInfo(handle, ptr(memory), MEMORY_BYTES) === 0 ? 0 : Number(memory.readBigUInt64LE(WORKING_SET) / 1024n);
				const name = entry.toString("utf16le", ENTRY_NAME, ENTRY_NAME + 520).split("\0", 1)[0] ?? "";
				const read = nt.NtQueryInformationProcess(handle, COMMAND_LINE, ptr(text), text.length, ptr(length)) === 0;
				found.push({
					pid,
					ppid: entry.readUInt32LE(ENTRY_PPID),
					started: String(times[0]),
					rssKb: rss,
					command: read ? text.toString("utf16le", COMMAND_HEADER, COMMAND_HEADER + text.readUInt16LE(0)) : name,
				});
			} finally {
				kernel.CloseHandle(handle);
			}
		}
	} finally {
		kernel.CloseHandle(snapshot);
	}
	// Windows keeps a dead parent's pid on its children and reuses pids, so a "parent" younger than its child is another process.
	const started = new Map(found.map(({ pid, started }) => [pid, BigInt(started)]));
	for (const row of found) {
		const parent = started.get(row.ppid);
		if (parent === undefined || parent > BigInt(row.started)) row.ppid = 0;
	}
	return found;
}

/**
 * A process just started and every process it starts from then on, stopped as one: Windows's stand-in for a process
 * group. Parent pids cannot name them, since Git Bash starts a command through processes that exit before it does.
 */
export class WinJob {
	#job: bigint;

	/** Takes in the process `pid`, which must be new: what it started before is not in the job. */
	constructor(pid: number) {
		libraries ??= load();
		const { kernel } = libraries;
		this.#job = BigInt(kernel.CreateJobObjectW(null, null));
		const handle = BigInt(kernel.OpenProcess(JOIN_JOB, 0, pid));
		// It exited already.
		if (handle === 0n) return;
		kernel.AssignProcessToJobObject(this.#job, handle);
		kernel.CloseHandle(handle);
	}

	/** Stops every process in the job at once. */
	stop(): void {
		if (this.#job !== 0n) libraries?.kernel.TerminateJobObject(this.#job, 1);
	}

	/** Forgets the job; what still runs in it runs on. */
	close(): void {
		if (this.#job !== 0n) libraries?.kernel.CloseHandle(this.#job);
		this.#job = 0n;
	}
}
