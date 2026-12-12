/** The shells the dashboard starts: the POSIX one a routine's command runs in, and the one a terminal opens. */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { isWindowsPath } from "./shared/any-path";

/** Git for Windows's bash, in the installation `git` on PATH belongs to, else in the usual places; `null` without one. Never `System32\bash.exe`, which starts WSL. */
function gitBash(env: Record<string, string | undefined> = process.env): string | null {
	const git = Bun.which("git");
	const roots = [
		// `Git\cmd\git.exe`, `Git\bin\git.exe`, or `Git\ucrt64\bin\git.exe`.
		...(git ? [dirname(dirname(git)), dirname(dirname(dirname(git)))] : []),
		...(env.ProgramFiles ? [join(env.ProgramFiles, "Git")] : []),
		...(env.LOCALAPPDATA ? [join(env.LOCALAPPDATA, "Programs", "Git")] : []),
	];
	return roots.map(root => join(root, "bin", "bash.exe")).find(path => existsSync(path)) ?? null;
}

/** The shell that runs a routine's command. @throws Error naming what to install when Windows has none. */
export function commandShell(): string {
	if (process.platform !== "win32") return "/bin/sh";
	const bash = gitBash();
	if (!bash) throw new Error("Commands run in Git Bash on Windows, which is not installed; install Git for Windows.");
	return bash;
}

/** What a terminal runs: `$SHELL` as a login shell; on Windows Git Bash, else PowerShell. */
export function terminalCommand(): string[] {
	const named = process.env.SHELL;
	if (process.platform !== "win32") return [named || "/bin/sh", "-l"];
	// Git Bash sets SHELL to a path of its own, such as `/usr/bin/bash`, which Windows cannot start.
	const shell = named && isWindowsPath(named) && existsSync(named) ? named : gitBash();
	return shell ? [shell, "-l"] : ["powershell.exe", "-NoLogo"];
}
