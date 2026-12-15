// What the extension tests need to know about the machine they run on, where Windows differs from macOS and Linux.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/** Whether this account may create symlinks, which Windows allows only with Developer Mode or admin rights; without them there is no link to test. */
export function symlinksAllowed(): boolean {
	const probe = mkdtempSync(join(tmpdir(), "omp-symlink-probe-"));
	try {
		symlinkSync(join(probe, "target"), join(probe, "link"));
		return true;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "EPERM") return false;
		throw error;
	} finally {
		rmSync(probe, { recursive: true, force: true });
	}
}

let started: string | undefined;
/**
 * When this process started, as the worktree guard records it: `ps -o lstart=`, or on Windows, whose `ps` takes no `-o`,
 * the creation time PowerShell prints, which takes it seconds, so it is read once.
 */
export function ownStart(): string {
	started ??= (process.platform === "win32"
		? execFileSync("powershell", ["-NoProfile", "-Command", `(Get-Process -Id ${process.pid}).StartTime.ToFileTimeUtc()`], { encoding: "utf8" })
		: execFileSync("ps", ["-o", "lstart=", "-p", String(process.pid)], { encoding: "utf8" })).trim();
	return started;
}

/** The worktree guard's claim file in the git dir git printed: Git for Windows prints `C:/x`, which the guard names as `C:\x`. */
export const claimFileIn = (gitDir: string) => join(resolve(gitDir), "omp-checkout-owner.json");
