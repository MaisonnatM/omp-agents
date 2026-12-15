// What `ps` tells the guards about one process elsewhere, read on Windows through kernel32 and ntdll in this process:
// Git for Windows's `ps` takes no `-o`, and starting PowerShell for each answer would cost a second.
import { dlopen, FFIType, ptr } from "bun:ffi";

const QUERY_LIMITED = 0x1000;
/** `ProcessCommandLineInformation`, a `UNICODE_STRING` followed by its text. */
const COMMAND_LINE = 60;
const COMMAND_HEADER = 16;

const load = () => ({
	kernel: dlopen("kernel32.dll", {
		OpenProcess: { args: [FFIType.u32, FFIType.i32, FFIType.u32], returns: FFIType.u64 },
		GetProcessTimes: { args: [FFIType.u64, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
		CloseHandle: { args: [FFIType.u64], returns: FFIType.i32 },
	}).symbols,
	nt: dlopen("ntdll.dll", {
		NtQueryInformationProcess: { args: [FFIType.u64, FFIType.u32, FFIType.ptr, FFIType.u32, FFIType.ptr], returns: FFIType.i32 },
	}).symbols,
});
let libraries: ReturnType<typeof load> | undefined;

/** `read`'s answer for the process `pid`, or `""` when this user cannot open it or it no longer runs. */
function inspect(pid: number, read: (handle: bigint, libs: ReturnType<typeof load>) => string): string {
	libraries ??= load();
	const handle = BigInt(libraries.kernel.OpenProcess(QUERY_LIMITED, 0, pid));
	if (handle === 0n) return "";
	try {
		return read(handle, libraries);
	} finally {
		libraries.kernel.CloseHandle(handle);
	}
}

/** When the process `pid` started, in 100 ns units since 1601, which with the pid names it; `""` once it ended. */
export function startedAt(pid: number): string {
	return inspect(pid, (handle, { kernel }) => {
		const times = new BigUint64Array(4);
		// A process that exited stays open, with an exit time, while anything holds a handle to it.
		return kernel.GetProcessTimes(handle, ptr(times), ptr(times, 8), ptr(times, 16), ptr(times, 24)) !== 0 && times[1] === 0n ? String(times[0]) : "";
	});
}

/** The command line the process `pid` started with, or `""` when it cannot be read. */
export function commandLine(pid: number): string {
	return inspect(pid, (handle, { nt }) => {
		const text = Buffer.alloc(COMMAND_HEADER + 65_536);
		const length = new Uint32Array(1);
		if (nt.NtQueryInformationProcess(handle, COMMAND_LINE, ptr(text), text.length, ptr(length)) !== 0) return "";
		return text.toString("utf16le", COMMAND_HEADER, COMMAND_HEADER + text.readUInt16LE(0));
	});
}
