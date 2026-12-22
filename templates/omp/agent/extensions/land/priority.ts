/** The priority `land`'s checks run at. */
import { existsSync } from "node:fs";

/** The Perl every macOS ships. */
const PERL = "/usr/bin/perl";
/**
 * Leaves macOS's background priority, `setpriority(PRIO_DARWIN_PROCESS, 0, 0)`, then becomes the command in `@ARGV`.
 * `taskpolicy -B` does not do it: the children of the process it lifts stay in the background.
 */
const LEAVE_BACKGROUND = "setpriority(4, 0, 0); exec @ARGV; exit 127";

/**
 * The program and arguments that run shell command `command`, on macOS at normal priority even when this process runs in
 * the background, as a routine's session does, where a busy computer starves the checks until they run out of time.
 */
export function normalPriorityShell(command: string): [file: string, args: string[]] {
	if (process.platform !== "darwin" || !existsSync(PERL)) return ["sh", ["-c", command]];
	return [PERL, ["-e", LEAVE_BACKGROUND, "sh", "-c", command]];
}
