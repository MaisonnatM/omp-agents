// Which files a script may rewrite in place: scratch files, and files no git repository holds.
import { existsSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, posix, resolve, sep } from "node:path";
import { within } from "../shell/commands";

/** Scratch files no review reads, which a script may rewrite in place and the shell may print. */
const SCRATCH = /^(?:[A-Z]:)?(?:\/tmp\/|\/private\/tmp\/|(?:\/private)?\/var\/folders\/|\/dev\/null$)/;
/** The temporary directory of Windows, which lies under the user's home, written with `/`. */
const WINDOWS_TEMP = process.platform === "win32" ? `${resolve(tmpdir()).replaceAll(sep, "/")}/` : undefined;

/** A session's own scratch file, `local://<name>`, which lies in no repository; one with `..`, an escape, or an empty name is not. */
const SESSION_SCRATCH = /^local:\/\/(?!.*\.\.)[\w@+=:,.-][\w@+=:,./-]*$/;

export const inScratch = (path: string) => SCRATCH.test(path) || (WINDOWS_TEMP !== undefined && path.startsWith(WINDOWS_TEMP));

/** Where a write to `path` lands once the symlinks of the part that exists are followed. */
export function landing(path: string): string {
	// A root, `/` or `C:/`, is its own parent.
	for (let dir = path; dirname(dir) !== dir; dir = dirname(dir)) {
		try {
			return join(realpathSync(dir), path.slice(dir.length)).replaceAll(sep, "/");
		} catch {
			// Not there yet: its parent decides.
		}
	}
	return path;
}

/** Whether `path`, absolute and normalized, lies in a folder under `~/code` that no git repository holds, such as one of measurement scripts. */
function outsideRepos(path: string): boolean {
	const code = `${(process.env.HOME ?? homedir()).replaceAll(sep, "/")}/code`;
	const holds = (root: string, file: string) => {
		if (!file.startsWith(`${root}/`) || dirname(file) === root) return false;
		for (let dir = dirname(file); ; dir = dirname(dir)) {
			if (existsSync(join(dir, ".git"))) return false;
			if (dirname(dir) === dir) return true;
		}
	};
	return holds(code, path) && holds(landing(code), landing(path));
}

/** Whether `line` holds a redirect or a pipe outside quotes, which could write a file the rest of the line does not name. */
export const redirects = (line: string): boolean => /[|>]/.test(line.replace(/'[^']*'|"[^"]*"/g, ""));

/** Whether a script in `line` may rewrite `file`, named from `dir`, in place: a scratch file, or one `outsideRepos` when the script is `plain`, known to write only that file, and `line` holds no `..`, which could climb out of a symlinked folder unseen, and no redirect or pipe outside quotes, which could write another; one that an unknown `dir`, a variable, a glob, `~user`, or a symlink out of those directories decides is not. */
export function mayRewrite(line: string, plain: boolean, dir: string | null, file: string): boolean {
	if (SESSION_SCRATCH.test(file)) return true;
	// `within` gives Windows paths with backslashes; on other systems one in a path is an escape or part of a name.
	const path = file === "/dev/null" ? file : (within(dir, file)?.replaceAll(sep, "/") ?? null);
	if (path === null || /[$`*?[{\\]|\/~/.test(path)) return false;
	const named = posix.normalize(path);
	return (inScratch(named) && inScratch(landing(named))) || (plain && !line.includes("..") && !redirects(line) && outsideRepos(named));
}
