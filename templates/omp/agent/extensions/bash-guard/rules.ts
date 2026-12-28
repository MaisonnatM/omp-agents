// The rules `bash-guard.ts` applies before a bash or read call runs, each naming what the agent should do instead.
// A push to the target of a repository that lands through `land` is `land/gate.ts`'s; these fill the gaps around it.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, isAbsolute, join, posix, resolve, sep } from "node:path";
import { configAt, parseRefspec } from "../land/gate";
import { expandLiterals, located, type Parsed, parse, positionals, program, split, substitute, within } from "../shell/commands";
import { commandLine } from "../shell/winproc";

/** Why a call may not run; `ask` holds the question when the user may still allow it. */
export interface Verdict {
	reason: string;
	ask?: string;
}

function output(command: string, args: string[]): string {
	try {
		return execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
	} catch {
		return "";
	}
}

/** The verdict on a bash line run from `cwd`, or `undefined` when it may run. */
export function checkBash(line: string, cwd: string | null): Verdict | undefined {
	return secretRead(line) ?? skippedHooks(line, cwd) ?? defaultPort(line) ?? dashboardKill(line) ?? localMainMove(line, cwd) ?? forcePushMain(line, cwd) ?? ompDataRemoval(line, cwd) ?? scriptEdit(line, cwd);
}

/** The verdict on an `eval` cell's `code`, or `undefined` when it may run. */
export function checkEval(code: string): Verdict | undefined {
	const verdict = scriptRewrite(code);
	return verdict && cellWritesOnlyScratch(code) ? undefined : verdict;
}

/** The verdict on a `read` tool call of `path`, or `undefined` when it may run. */
export function checkRead(path: string): Verdict | undefined {
	if (path.includes("://")) return undefined;
	// A Windows path's `\` separates as `/` does, and its drive's `:` starts no line range.
	const file = process.platform === "win32" ? path.replaceAll("\\", "/") : path;
	const reason = secretFile(file.replace(/:[^/]*$/, ""));
	return reason ? { reason: reason(`This read of ${path}`) } : undefined;
}

// --- Secret files -------------------------------------------------------------------------------------------------

/** Commands that print a file's content. */
const READERS: Record<string, true> = { cat: true, tac: true, bat: true, head: true, tail: true, less: true, more: true, nl: true, strings: true, xxd: true, od: true, hexdump: true };
/** `.env` variants that hold placeholders, not values. */
const TEMPLATE = /\.(?:example|sample|template|tpl|dist|defaults|schema)$/i;

/** The reason a read of `path` exposes a secret, given how the call reads it, or `undefined` for any other file. */
function secretFile(path: string): ((what: string) => string) | undefined {
	const name = path.replace(/\/+$/, "");
	const base = name.slice(name.lastIndexOf("/") + 1);
	if (/(?:^|\/)omp-agents\/token$/.test(name)) {
		return what =>
			`${what} would print the omp-agents dashboard's access token into this session. To open a dashboard page, run \`bun scripts/browse.ts <url> --dashboard\`, which signs in itself (a smoke server's page needs no flag); to call its API, run \`sh ~/.omp/agent/scripts/dashboard-api.sh <path> [curl args…]\`, which sends the token in the request's header without printing it.`;
	}
	if (/^\.env(?:\..+|\*)?$/.test(base) && !TEMPLATE.test(base)) {
		return what =>
			`${what} would print the secrets in ${path} into this session. To see which variables it sets, run \`cut -d= -f1 ${path}\`; to use them, load the file in the command that needs them, as in \`set -a; . ${path}; set +a; <command>\`. Ask the user when you need a value itself.`;
	}
	return undefined;
}

/**
 * Reads that keep the secret out of the output: the dashboard token inside a curl `Authorization` header, as AGENTS.md
 * documents, and a `.env` loaded with `export $(...)` or `env $(...)`.
 */
const HIDDEN_READS = [/Authorization:\s*Bearer\s+\$\(cat\s+("[^"]*"|'[^']*'|[^\s)]+)\)/g, /\b(?:export|env)\s+\$\([^)]*\)/g];

/** A variable set to the dashboard token, `t=$(cat …/omp-agents/token)`, and the file it reads. */
const TOKEN_VARIABLE = /\b([A-Za-z_]\w*)=\$\(cat\s+("[^"]*"|'[^']*'|[^\s)]+)\)/g;

/** The line with each token variable masked when every use of it sits in a curl `Authorization: Bearer` header, so nothing prints it. */
function maskTokenVariables(line: string): string {
	return line.replace(TOKEN_VARIABLE, (whole, name: string, path: string) => {
		if (!secretFile(path.replace(/^["']|["']$/g, ""))) return whole;
		const uses = line.match(new RegExp(`\\$(?:\\{${name}\\}|${name}\\b)`, "g"))?.length ?? 0;
		const inHeader = line.match(new RegExp(`Authorization:\\s*Bearer\\s+\\$(?:\\{${name}\\}|${name}\\b)`, "g"))?.length ?? 0;
		return uses > 0 && uses === inHeader ? `${name}=TOKEN` : whole;
	});
}

function secretRead(line: string): Verdict | undefined {
	let shown = line;
	if (split(line).some(words => program(words).words[0] === "curl")) shown = maskTokenVariables(shown).replace(HIDDEN_READS[0]!, "Authorization: Bearer TOKEN");
	shown = shown.replace(HIDDEN_READS[1]!, "export");
	for (const { words } of located(shown, null)) {
		const [tool, ...args] = words;
		if (tool === undefined || !Object.hasOwn(READERS, tool)) continue;
		for (const arg of positionals(args)) {
			const reason = secretFile(arg);
			if (reason) return { reason: reason(`\`${words.join(" ")}\``) };
		}
	}
	return undefined;
}

// --- git ----------------------------------------------------------------------------------------------------------

interface GitCommand {
	sub: string | undefined;
	args: string[];
	/** The directory it runs in, after `-C`; `null` when a variable names it. */
	at: string | null;
	/** `-c core.hooksPath=...` points the hooks elsewhere. */
	hooksMoved: boolean;
}

export function gitCommand(words: string[], dir: string | null): GitCommand | null {
	if (words[0] !== "git") return null;
	let at = dir;
	let hooksMoved = false;
	let i = 1;
	for (; i < words.length && words[i]!.startsWith("-"); i++) {
		const flag = words[i]!;
		if (flag === "-C") at = within(at, words[++i]);
		else if (flag === "-c") {
			// Read the setting even once hooks are moved, so the next `-c` value is not taken for the subcommand.
			const setting = words[++i] ?? "";
			hooksMoved ||= /^core\.hookspath=/i.test(setting);
		} else if (flag === "--git-dir" || flag === "--work-tree" || flag === "--namespace") i++;
	}
	return { sub: words[i], args: words.slice(i + 1), at, hooksMoved };
}

/** `git commit` options that take the next word as their value. */
const COMMIT_VALUE = /^--(?:message|file|author|date|template|reuse-message|reedit-message|fixup|squash|trailer|cleanup|pathspec-from-file)$/;

/** Whether `git <sub> <args>` skips the repository's hooks: `--no-verify`, or `-n` in a commit's short options. */
function skipsHooks(sub: string, args: string[]): boolean {
	for (let i = 0; i < args.length; i++) {
		const arg = args[i]!;
		if (arg === "--") return false;
		if (arg === "--no-verify") return true;
		if (sub !== "commit") continue;
		if (COMMIT_VALUE.test(arg)) {
			i++;
			continue;
		}
		const cluster = arg.match(/^-([A-Za-z]+)$/)?.[1];
		if (!cluster) continue;
		for (let k = 0; k < cluster.length; k++) {
			const c = cluster[k]!;
			if (c === "n") return true;
			// The rest of the word, or the next word, is this option's value; `-S` and `-u` take only an attached one.
			if ("mFCctSu".includes(c)) {
				if (k === cluster.length - 1 && "mFCct".includes(c)) i++;
				break;
			}
		}
	}
	return false;
}

function skippedHooks(line: string, cwd: string | null): Verdict | undefined {
	for (const { words, dir } of located(line, cwd)) {
		const git = gitCommand(words, dir);
		if (!git || (git.sub !== "commit" && git.sub !== "push")) continue;
		if (!git.hooksMoved && !skipsHooks(git.sub, git.args)) continue;
		return {
			reason: `\`${words.join(" ")}\` skips the repository's hooks, which run its checks. Run it without \`--no-verify\`, \`-n\`, or \`-c core.hooksPath\`, and fix what the hook reports; when the hook itself is broken, tell the user rather than skip it. To put screenshots in a pull request, skip the throwaway repository: \`gh pr edit <number> -R <owner>/<repo> --attach <file>#<alt text>\` uploads each image and appends it to the description.`,
		};
	}
	return undefined;
}

/** `git push` options that take the next word as their value. */
const PUSH_VALUE: Record<string, true> = { "-o": true, "--push-option": true, "--repo": true, "--receive-pack": true, "--exec": true };
const MAIN_BRANCHES = ["main", "master"];
/** A remote-tracking branch as a push source, `origin/main`, `remotes/origin/main`, or `refs/remotes/origin/main`: its remote and branch. */
const TRACKING = /^(?:refs\/remotes\/|remotes\/)?([^/]+)\/(.+)$/;

/** A `git push` of a remote's branch tip to a `refs/backup/` ref, which keeps that tip after a force-push rewrites the branch. */
interface Backup {
	/** Its index among the line's commands. */
	index: number;
	at: string;
	remote: string;
	branch: string;
}

/**
 * A force-push or delete that reaches main or master. A force-push with `--force-with-lease`, after an earlier command of the
 * line pushed the same remote branch's tip to a `refs/backup/` ref, may run: the lease checks the remote still holds the tip
 * that was backed up, and the backup keeps it, so the rewrite can be undone.
 */
function forcePushMain(line: string, cwd: string | null): Verdict | undefined {
	const backups: Backup[] = [];
	const pushes = located(line, cwd).flatMap(({ words, dir }, index) => {
		const git = gitCommand(words, dir);
		if (!git || git.sub !== "push" || git.at === null) return [];
		const args = git.args.filter((arg, i) => !Object.hasOwn(PUSH_VALUE, arg) && !Object.hasOwn(PUSH_VALUE, git.args[i - 1] ?? ""));
		const [remote = "origin", ...refspecs] = positionals(args);
		for (const refspec of refspecs) {
			const { src, dst } = parseRefspec(refspec);
			const tracked = src.match(TRACKING);
			if (tracked && dst?.startsWith("refs/backup/")) backups.push({ index, at: git.at, remote: tracked[1]!, branch: tracked[2]! });
		}
		return [{ words, index, at: git.at, args, remote, refspecs }];
	});
	for (const { words, index, at, args, remote, refspecs } of pushes) {
		const deletes = args.some(a => a === "--delete" || /^-[a-z]*d[a-z]*$/.test(a)) || refspecs.some(r => r.startsWith(":"));
		const forces = args.some(a => a === "--force" || /^-[a-z]*f[a-z]*$/.test(a)) || refspecs.some(r => r.startsWith("+"));
		const leases = args.some(a => a.startsWith("--force-with-lease"));
		if (!deletes && !forces && !leases) continue;
		const everything = args.some(a => a === "--all" || a === "--mirror" || a === "--branches");
		const current = () => output("git", ["-C", at, "symbolic-ref", "--short", "-q", "HEAD"]);
		const reached = everything
			? MAIN_BRANCHES
			: refspecs.length === 0
				? [current()]
				: refspecs.map(r => {
						const { src, dst = src } = parseRefspec(r);
						return dst === "HEAD" ? current() : dst;
					});
		const mains = MAIN_BRANCHES.filter(b => reached.includes(b));
		// A repository that lands through `land` refuses every push to its target in `land/gate.ts`.
		if (mains.length === 0 || configAt(at)) continue;
		const shown = words.join(" ");
		if (deletes) {
			return {
				reason: `\`${shown}\` deletes main or master on the remote, which every other clone builds on; AGENTS.md allows that only with the user's explicit approval.`,
				ask: `Allow \`${shown}\`? It deletes main or master on the remote.`,
			};
		}
		const backedUp = !everything && !forces && leases && mains.every(b => backups.some(k => k.index < index && k.at === at && k.remote === remote && k.branch === b));
		if (backedUp) continue;
		const branch = mains[0]!;
		const backup = `refs/backup/${branch}-${new Date().toISOString().replace(/[-:]|\.\d+/g, "")}`;
		const pushed = everything ? branch : refspecs.map(r => r.replace(/^\+/, "")).join(" ") || branch;
		return {
			reason: `\`${shown}\` force-pushes ${branch} without a backup of the remote's tip and a lease, which rewrites the history every other clone builds on with no way back. Back the tip up to a \`refs/backup/\` ref and force with \`--force-with-lease\` (never \`--force\`, \`-f\`, or a \`+\` refspec), in one command line: \`git fetch ${remote} ${branch} && git push ${remote} ${remote}/${branch}:${backup} && git push --force-with-lease ${remote} ${pushed}\`. The lease refuses the push when the remote moved past the backed-up tip, and \`${backup}\` on the remote keeps that tip, so the rewrite can be undone.`,
		};
	}
	return undefined;
}

/** `git fetch` options that take the next word as their value. */
const FETCH_VALUE: Record<string, true> = { "--depth": true, "--deepen": true, "--shallow-since": true, "--shallow-exclude": true, "-j": true, "--jobs": true, "-o": true, "--server-option": true, "--upload-pack": true, "--refmap": true, "--negotiation-tip": true };
const MESSAGE_VALUE: Record<string, true> = { "-m": true };
/** The git subcommands that can move a local branch without a merge or a commit on it, each with its options that take the next word as their value. */
const REF_MOVERS: Record<string, Record<string, true>> = {
	"update-ref": MESSAGE_VALUE, "symbolic-ref": MESSAGE_VALUE, branch: {}, checkout: {}, switch: {}, worktree: {}, fetch: FETCH_VALUE, pull: FETCH_VALUE, push: PUSH_VALUE,
};
/** The branch a line of `git update-ref --stdin` input changes; `verify` only reads. */
const STDIN_UPDATE = /\b(?:update|create|delete|symref-update|symref-create|symref-delete)\s+refs\/heads\/([^\s\\'"]+)/g;

const commonDir = (dir: string) => output("git", ["-C", dir, "rev-parse", "--path-format=absolute", "--git-common-dir"]);

/** Whether a fetch or push at `at` names its own repository as the remote: `.`, or a path to one of its checkouts, given as such, as a `file://` URL, or by a remote's name. */
function ownRepository(remote: string, at: string | null): boolean {
	if (remote === ".") return true;
	if (at === null || remote === "") return false;
	const url = output("git", ["-C", at, "ls-remote", "--get-url", remote]).replace(/^file:\/\/(?:\/(?=[A-Za-z]:))?/, "");
	// On Windows a path may start with its drive, `C:/x`, or `file:///C:/x` as a URL.
	const path = /^[./~]/.test(url) || isAbsolute(url) ? within(at, url) : null;
	return path !== null && commonDir(path) !== "" && commonDir(path) === commonDir(at);
}

/** The local branches `git` moves, renames, or deletes without merging or committing; one ending in `*` stands for every branch it matches. `line` holds what a `--stdin` reads. */
function movedBranches({ sub = "", args, at }: GitCommand, line: string): string[] {
	const values = REF_MOVERS[sub]!;
	const names = positionals(args.filter((arg, i) => !Object.hasOwn(values, arg) && !Object.hasOwn(values, args[i - 1] ?? "")));
	const has = (short: string, long: string) => args.some(a => a === long || new RegExp(`^-[A-Za-z]*[${short}]`).test(a));
	const current = () => (at === null ? "" : output("git", ["-C", at, "symbolic-ref", "--short", "-q", "HEAD"]));
	const inFull = (ref = "") => (ref.startsWith("refs/heads/") ? [ref.slice(11)] : []);
	/** The branch a flag such as `-B` resets, in the next word or attached. */
	const reset = (short: string, long?: string) =>
		args.flatMap((arg, i) => {
			if (arg === long) return [args[i + 1] ?? ""];
			if (long && arg.startsWith(`${long}=`)) return [arg.slice(long.length + 1)];
			const attached = arg.match(new RegExp(`^-[A-Za-z]*?${short}(.*)$`))?.[1];
			return attached === undefined ? [] : [attached || (args[i + 1] ?? "")];
		});
	switch (sub) {
		case "update-ref":
			if (args.includes("--stdin")) return [...line.matchAll(STDIN_UPDATE)].map(match => match[1]!);
			return names[0] === "HEAD" && !args.includes("--no-deref") ? [current()] : inFull(names[0]);
		case "symbolic-ref":
			return names.length > 1 || has("d", "--delete") ? inFull(names[0]) : [];
		case "branch": {
			if (has("dD", "--delete")) return has("r", "--remotes") ? [] : names;
			const to = names.at(-1) ?? "";
			if (has("mM", "--move")) {
				const from = names.length > 1 ? names[0]! : current();
				if (from === "" || from === to) return [];
				// `git branch -M main` on a new repository's `master` only renames its default branch.
				return MAIN_BRANCHES.includes(from) && MAIN_BRANCHES.includes(to) ? [to] : [from, to];
			}
			if (has("cC", "--copy")) return [to];
			return has("f", "--force") ? names.slice(0, 1) : [];
		}
		case "checkout":
			return reset("B");
		case "switch":
			return reset("C", "--force-create");
		case "worktree":
			return args[0] === "add" ? reset("B") : [];
	}
	const [remote = "", ...refspecs] = names;
	const own = ownRepository(remote, at);
	if (sub === "push" && !own) return [];
	const deletes = sub === "push" && has("d", "--delete");
	return refspecs.flatMap(refspec => {
		const { src, dst, forced } = parseRefspec(refspec);
		if (deletes) return [src];
		// Without `:`, a fetch writes no local branch and a push to this repository changes nothing.
		if (!dst) return [];
		// A plain `git fetch origin main:main` only fast-forwards the branch to the remote's own.
		const catchesUp = !own && src === dst && !forced && !has("f", "--force");
		return catchesUp ? [] : [dst];
	});
}

/** The names the default branch at `at` can have: the one `land` targets, `origin/HEAD`'s, or main and master, less those no local branch has yet. */
function defaultBranches(at: string): string[] {
	const target = configAt(at)?.target ?? output("git", ["-C", at, "symbolic-ref", "--short", "-q", "refs/remotes/origin/HEAD"]).replace(/^origin\//, "");
	return (target ? [target] : MAIN_BRANCHES).filter(b => output("git", ["-C", at, "rev-parse", "-q", "--verify", `refs/heads/${b}`]) !== "");
}

/**
 * A command that moves the local default branch by its ref, which neither `land/gate.ts`'s merge rule nor a push rule sees:
 * on 2026-12-22 a replayed agent advanced main with `git update-ref` after the user cancelled its question.
 */
function localMainMove(line: string, cwd: string | null): Verdict | undefined {
	const expanded = expandLiterals(line);
	for (const { words, dir } of located(expanded, cwd)) {
		const git = gitCommand(words, dir);
		if (!git?.sub || !Object.hasOwn(REF_MOVERS, git.sub)) continue;
		const moved = movedBranches(git, expanded);
		if (moved.length === 0) continue;
		const { at } = git;
		const branch = (at === null ? MAIN_BRANCHES : defaultBranches(at)).find(b => moved.some(m => m === b || (m.endsWith("*") && b.startsWith(m.slice(0, -1)))));
		if (!branch) continue;
		const shown = words.join(" ");
		if (at === null) {
			return {
				reason: `\`${shown}\` moves ${branch} in a directory this guard cannot locate, because a variable, a command substitution, or \`cd -\` names it, so it cannot tell whether that is a repository's default branch. Write the directory out, then retry.`,
			};
		}
		const config = configAt(at);
		const remote = config?.remote ?? "origin";
		const instead = config
			? `Commit on your branch and, once the user asked for it to land, call \`land\`, which moves the local ${branch} too.`
			: `Keep the work on its branch and tell the user it is ready; once they agree, run \`git merge <branch>\` in the checkout that is on ${branch}.`;
		return {
			reason: `\`${shown}\` moves the local ${branch}, the repository's default branch, without a merge or a push, so it skips the checks on both. ${instead} A question the user cancelled or left unanswered is not an agreement. To catch ${branch} up with the remote, run \`git fetch ${remote} ${branch}:${branch}\`, or \`git merge --ff-only ${remote}/${branch}\` in the checkout that is on it. When the user asked for this very command, give it to them to run.`,
		};
	}
	return undefined;
}

// --- omp data -----------------------------------------------------------------------------------------------------

/** Where `rm` deletes omp sessions, memory, or dashboard data with no undo: `~/.omp` except its worktrees, and `~/.config/omp-agents`. */
function ompData(path: string): boolean {
	const home = within(null, "~");
	if (home === null) return false;
	// `within` gives Windows paths with backslashes, so each prefix is joined with the platform's separator.
	const under = (dir: string): boolean => `${path}${sep}`.startsWith(`${join(home, dir)}${sep}`);
	return (under(".omp") && !under(join(".omp", "wt"))) || under(join(".config", "omp-agents"));
}

function ompDataRemoval(line: string, cwd: string | null): Verdict | undefined {
	for (const { words, dir } of located(line, cwd)) {
		const [name, ...args] = words;
		if (name !== "rm") continue;
		const hits = positionals(args).filter(target => {
			const path = within(dir, target);
			return path !== null && ompData(resolve(path));
		});
		if (hits.length === 0) continue;
		return {
			reason: `\`${words.join(" ")}\` deletes omp sessions, memory, or dashboard data under \`~/.omp\` or \`~/.config/omp-agents\`, with no undo. Move it to the Trash instead, where it stays recoverable: \`trash ${hits.join(" ")}\` (macOS \`/usr/bin/trash\`). Worktrees under \`~/.omp/wt/\` may still be removed with \`rm\`.`,
		};
	}
	return undefined;
}

// --- The omp-agents dashboard -------------------------------------------------------------------------------------

/** Command lines and names of the dashboard's processes: its server, the keepers that hold its sessions, and the desktop app. */
const DASHBOARD_LINES = [
	"/Users/u/code/omp-agents/node_modules/bun/bin/bun.exe /Users/u/code/omp-agents/src/server.ts",
	"/Users/u/code/omp-agents/node_modules/bun/bin/bun.exe /Users/u/code/omp-agents/src/keeper.ts /Users/u/.config/omp-agents/sessions/4317/abc",
	"/Users/u/code/omp-agents/desktop/dist/omp agents.app/Contents/MacOS/Electron /Users/u/code/omp-agents/desktop",
];
const DASHBOARD_NAMES = ["bun", "bun.exe", "Electron", "Electron Helper", "omp agents"];
/** A running process's command line that is the dashboard's. */
const DASHBOARD_PROCESS = /omp-agents\/(?:src\/(?:server|keeper)\.ts|desktop)|omp agents\.app/;
/** Text in a kill command that aims at the dashboard: its port, or its name outside a worktree path. */
const DASHBOARD_MENTION = /(?<!\d)4317(?!\d)|omp[- ]agents(?!-wt)/i;

/** `pkill` and `pgrep` options, and `killall` ones, that take the next word as their value. */
const PGREP_VALUE: Record<string, true> = { "-F": true, "-G": true, "-g": true, "-P": true, "-t": true, "-U": true, "-u": true, "-s": true };
const KILLALL_VALUE: Record<string, true> = { "-u": true, "-t": true, "-c": true };

/** Whether `pkill`/`pgrep` arguments select a dashboard process. */
function pgrepHits(args: string[]): boolean {
	const flags = args.filter(a => a.startsWith("-")).join("");
	const patterns = positionals(args.filter((a, i) => !Object.hasOwn(PGREP_VALUE, args[i - 1] ?? "")));
	const targets = flags.includes("f") ? DASHBOARD_LINES : DASHBOARD_NAMES;
	return patterns.some(pattern => {
		let re: RegExp;
		try {
			re = new RegExp(flags.includes("x") ? `^(?:${pattern})$` : pattern, flags.includes("i") ? "i" : "");
		} catch {
			return false;
		}
		return targets.some(t => re.test(t));
	});
}

function killallHits(args: string[]): boolean {
	const regex = args.includes("-m");
	const names = positionals(args.filter((a, i) => !Object.hasOwn(KILLALL_VALUE, args[i - 1] ?? "")));
	return names.some(name => {
		if (!regex) return DASHBOARD_NAMES.includes(name);
		try {
			return DASHBOARD_NAMES.some(n => new RegExp(name).test(n));
		} catch {
			return false;
		}
	});
}

/** Whether any of `pids` is a dashboard process, by its command line or by listening on 4317. */
function dashboardPid(pids: string[]): boolean {
	if (pids.length === 0) return false;
	// Windows's `ps` takes no `-o`, and its command lines separate paths with `\`.
	const commands = process.platform === "win32" ? pids.map(pid => commandLine(Number(pid))).join("\n").replaceAll("\\", "/") : output("ps", ["-o", "command=", "-p", pids.join(",")]);
	if (DASHBOARD_PROCESS.test(commands)) return true;
	const listener = output("lsof", ["-nP", "-iTCP:4317", "-sTCP:LISTEN", "-t"]).split("\n");
	return pids.some(pid => listener.includes(pid));
}

/** A command's words past `sudo`, `xargs`, `command`, and `exec`, with their flags. */
function unwrap(words: string[]): string[] {
	let w = program(words).words;
	while (["sudo", "xargs", "command", "exec", "nohup"].includes(w[0] ?? "")) {
		let k = 1;
		while (k < w.length && w[k]!.startsWith("-")) k++;
		w = w.slice(k);
	}
	return w;
}

function dashboardKill(line: string): Verdict | undefined {
	// One `&&`, `||`, `;`, or newline-separated part at a time, so a pipe or `$(...)` that finds the pid counts with its kill.
	for (const part of line.split(/&&|\|\||;|\n/)) {
		const commands = split(part).map(unwrap);
		const killer = commands.find(w => ["kill", "pkill", "killall", "osascript"].includes(w[0] ?? ""));
		if (!killer) continue;
		let hits = false;
		if (killer[0] === "osascript") hits = /\b(?:quit|kill)\b/i.test(part) && /omp[- ]agents|Electron/i.test(part);
		else if (killer[0] === "kill" && killer.slice(1).some(a => a === "-0" || a === "-l")) hits = false;
		else
			hits =
				DASHBOARD_MENTION.test(part) ||
				commands.some(([tool, ...args]) => ((tool === "pkill" || tool === "pgrep") && pgrepHits(args)) || (tool === "killall" && killallHits(args))) ||
				(killer[0] === "kill" && dashboardPid(positionals(killer.slice(1)).filter(a => /^\d+$/.test(a))));
		if (!hits) continue;
		return {
			reason: `\`${part.trim()}\` would stop the omp-agents dashboard, and its window and the sessions it shows go down with it. To load new commits, ask the dashboard to update itself as skill://dashboard-update shows; when it needs a restart, ask the user. To stop a server you started, kill it by the pid you started, not by name or port.`,
		};
	}
	return undefined;
}

// --- Default ports ------------------------------------------------------------------------------------------------

const DEFAULT_PORTS: Record<string, true> = { "3000": true, "3001": true, "4200": true, "4317": true, "5000": true, "5173": true, "8000": true, "8080": true };
/** Dev servers, where `-p` names the port rather than, as for `ssh` or `docker`, something else. */
const DEV_SERVERS: Record<string, true> = {
	vite: true, next: true, nuxt: true, nuxi: true, astro: true, remix: true, serve: true, "http-server": true, "live-server": true, webpack: true,
	"webpack-dev-server": true, ng: true, rails: true, flask: true, uvicorn: true, hugo: true, jekyll: true, storybook: true, wrangler: true, expo: true, parcel: true,
};
const RUNNERS: Record<string, true> = { bun: true, bunx: true, npm: true, npx: true, pnpm: true, yarn: true };
const SCRIPTS: Record<string, true> = { dev: true, start: true, serve: true, preview: true };
/** Clients whose `--port` names the server they connect to. */
const CLIENTS: Record<string, true> = { curl: true, wget: true, ssh: true, scp: true, sftp: true, nc: true, telnet: true, lsof: true, psql: true, mysql: true, "redis-cli": true, mongosh: true };

function defaultPort(line: string): Verdict | undefined {
	for (const raw of split(line)) {
		const words = unwrap(raw);
		const [tool] = words;
		let port: string | undefined;
		// `PORT=N cmd`, `env PORT=N cmd`, and `export PORT=N`.
		for (const word of raw) {
			const set = word.match(/^PORT=(\d+)$/)?.[1];
			if (set) port = set;
			else if (word !== "env" && word !== "export" && !/^[A-Za-z_]\w*=/.test(word)) break;
		}
		const dev = words.some(w => Object.hasOwn(DEV_SERVERS, w)) || (Object.hasOwn(RUNNERS, tool ?? "") && words.some(w => Object.hasOwn(SCRIPTS, w)));
		for (let i = 1; i < words.length && port === undefined && !Object.hasOwn(CLIENTS, tool ?? ""); i++) {
			const word = words[i]!;
			port = word.match(/^--port=(\d+)$/)?.[1] ?? (word === "--port" ? words[i + 1] : undefined);
			if (dev) port ??= word.match(/^-p(\d+)$/)?.[1] ?? (word === "-p" ? words[i + 1] : undefined);
			// `python -m http.server` listens on 8000 unless a port follows.
			if (word === "http.server") port ??= positionals(words.slice(i + 1)).find(w => /^\d+$/.test(w)) ?? "8000";
		}
		if (port === undefined || !Object.hasOwn(DEFAULT_PORTS, port)) continue;
		return {
			reason: `\`${raw.join(" ")}\` starts a listener on port ${port}, a default port (${Object.keys(DEFAULT_PORTS).join(", ")}) where the user's own servers, the dashboard, and other sessions run. Pick a free port instead, such as a random one between 20000 and 39999, and pass it the same way.`,
		};
	}
	return undefined;
}

// --- Script edits -------------------------------------------------------------------------------------------------

const SCRIPT_EDIT_REASON =
	"Edit an existing file with the `edit` tool, not a script: `edit` checks the change against the file's current lines and keeps its tag current. Read the lines to change first, with `read <file>:N-M` or the grep tool on the text, whose output carries the `[FILE#TAG]` snapshot, then send one `edit` with that tag. When `edit` refuses an anchor, re-read those lines and resend. A script stays for one transform across many files, which two or more named files, a loop, `find`, `xargs`, or a glob shows.";

/** Signs that a line applies one transform to many files, which AGENTS.md lets a script do. */
const BULK = /\b(?:for|while|xargs|find|fd|glob|rglob|os\.walk|forEach|map)\b|\$\(|`|\*/;
/** A Python or JavaScript write of a whole file. */
const WRITES = /\bopen\([^)]*,\s*["'](?:w|a|r\+|w\+)b?["']|\.write_text\(|\.write_bytes\(|\bBun\.write\(|\bwriteFileSync\(|(?<![.\w])write\(/;
/** A Python or JavaScript read of a whole file. */
const READS = /\.read_text\(|\.read_bytes\(|\.read\(\)|\breadFileSync\(|\bBun\.file\(/;
/** A text substitution on what was read. */
const SUBSTITUTES = /\.replace\(|\.replaceAll\(|\bre\.sub\(/;

/** A script that reads a file, substitutes text in it, and writes it back, for one file. */
function scriptRewrite(code: string): Verdict | undefined {
	if (READS.test(code) && WRITES.test(code) && SUBSTITUTES.test(code) && !BULK.test(code)) return { reason: SCRIPT_EDIT_REASON };
}

/** Scratch files no review reads, which a script may rewrite in place and the shell may print. */
const SCRATCH = /^(?:[A-Z]:)?(?:\/tmp\/|\/private\/tmp\/|(?:\/private)?\/var\/folders\/|\/dev\/null$)/;
/** The temporary directory of Windows, which lies under the user's home, written with `/`. */
const WINDOWS_TEMP = process.platform === "win32" ? `${resolve(tmpdir()).replaceAll(sep, "/")}/` : undefined;

const inScratch = (path: string) => SCRATCH.test(path) || (WINDOWS_TEMP !== undefined && path.startsWith(WINDOWS_TEMP));

/** Where a write to `path` lands once the symlinks of the part that exists are followed. */
function landing(path: string): string {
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

/** Whether a script in `line` may rewrite `file`, named from `dir`, in place: a scratch file, or one `outsideRepos` when the script is `plain`, known to write only that file, and `line` holds no `..`, which could climb out of a symlinked folder unseen, and no redirect or pipe outside quotes, which could write another; one that an unknown `dir`, a variable, a glob, `~user`, or a symlink out of those directories decides is not. */
function mayRewrite(line: string, plain: boolean, dir: string | null, file: string): boolean {
	// `within` gives Windows paths with backslashes; on other systems one in a path is an escape or part of a name.
	const path = file === "/dev/null" ? file : (within(dir, file)?.replaceAll(sep, "/") ?? null);
	if (path === null || /[$`*?[{\\]|\/~/.test(path)) return false;
	const named = posix.normalize(path);
	return (inScratch(named) && inScratch(landing(named))) || (plain && !line.includes("..") && !/[|>]/.test(line.replace(/'[^']*'|"[^"]*"/g, "")) && outsideRepos(named));
}

/** Whether the command after `before`, the first commands of `line`, surely runs where `located` says: a `cd` that failed, sat in a subshell, or ran only on another's failure would leave it elsewhere, so past a `cd` only an `&&` chain counts. */
function surelyPlaced(line: string, before: Parsed[]): boolean {
	if (!before.some(({ words }) => words.some(word => /^(?:cd|pushd|popd)$/.test(word)))) return true;
	return before.every(({ words, end }) => line.startsWith("&&", end) && !words.some(word => word === "!" || word.startsWith("#")));
}

/** Whether an in-place edit of `files` harms nothing when the one `cd` before it, alone, fails: none of them is in `cwd`, where the edit would then run. */
function absentWithoutCd(line: string, before: Parsed[], cwd: string | null, files: string[]): boolean {
	const [cd] = before;
	if (before.length !== 1 || cd?.words.length !== 2 || cd.words[0] !== "cd" || !/[;\n]/.test(line[cd.end] ?? "")) return false;
	return files.every(file => {
		const fallback = within(cwd, file);
		return fallback !== null && !existsSync(fallback);
	});
}

/** The assignments of literal values a line starts with, as in `d=/tmp/x; cd $d`. */
const FIRST_SETS = /^\s*(?:[A-Za-z_]\w*=[\w@%+=:,./~-]+[ \t]*(?:;|&&|\n)\s*)+/;

/** `line` with the variables its first commands set to a literal written out in the rest; `line` itself when the rest names one without a `$`, as `read d` and `for d in` do to set it again. */
function withFirstSets(line: string): string {
	const lead = line.match(FIRST_SETS)?.[0];
	if (lead === undefined) return line;
	const sets = [...lead.matchAll(/([A-Za-z_]\w*)=([\w@%+=:,./~-]+)/g)].map(([, name = "", value = ""]) => ({ name, value }));
	let rest = line.slice(lead.length);
	if (new Set(sets.map(({ name }) => name)).size < sets.length || sets.some(({ name }) => new RegExp(`(?<!\\$|\\$\\{|\\w)${name}\\b`).test(rest))) return line;
	for (const { name, value } of sets) rest = substitute(rest, name, value);
	return rest;
}

/** A line that saves a script through a quoted heredoc, then only runs a Python file: the file saved, the tag's quote, the tag, the script, and the file run. */
const SAVED_PYTHON = /^cat\s*>\s*([\w@%+=:,./-]+)\s*<<\s*(['"])(\w+)\2[ \t]*\n([\s\S]*?)\n\3\n\s*(?:[\w./-]*\/)?python3?(?:\.\d+)?\s+([\w@%+=:,./-]+)$/;

/** Whether an eval cell is Python whose every write goes to a scratch file it names in full; the kernel's own `write` and `tool`, and a `!` or `%` line, write unseen. */
function cellWritesOnlyScratch(code: string): boolean {
	if (/^\s*[!%]|(?<![.\w])write\s*\(|\b(?:tool|Bun)\b/m.test(code)) return false;
	const written = pythonWrites(code);
	return written !== undefined && written.length > 0 && written.every(path => mayRewrite(code, false, null, path));
}

/** A line that hands Python one script through a heredoc: what comes before the program, the tag's quote, the tag, the script, and what follows. */
const PYTHON_HEREDOC = /^([^\n]*?)(?<=^|\s)(?:[\w./-]*\/)?python3?(?:\.\d+)?(?:\s+-)?\s*<<\s*(['"]?)(\w+)\2[ \t]*\n([\s\S]*?)\n\3(?:\n([\s\S]*))?$/;

/** Whether `line` runs one Python heredoc, or a scratch script it saves through one, whose every write goes to a file it `mayRewrite`. */
function rewritesOnlyFree(line: string, cwd: string | null): boolean {
	const saved = line.trim().match(SAVED_PYTHON);
	if (saved) {
		const [, file = "", , , script = "", run] = saved;
		const written = pythonWrites(script);
		return run === file && written !== undefined && written.length > 0 && [file, ...written].every(path => mayRewrite(line, false, cwd, path));
	}
	const match = line.trim().match(PYTHON_HEREDOC);
	if (!match) return false;
	const [, before = "", quote, , code = "", after = ""] = match;
	// The shell expands the script of an unquoted tag before Python reads it.
	if (/\bpython/.test(before + after) || (!quote && /[$\\]/.test(code))) return false;
	const run = `${before}python3`;
	const at = located(run, cwd).at(-1);
	if (at?.words[0] !== "python3" || !surelyPlaced(run, parse(run).slice(0, -1))) return false;
	const written = pythonWrites(code);
	return written !== undefined && written.length > 0 && written.every(path => mayRewrite(line, true, at.dir, path));
}

/** Python calls that write no file, beside `open`, `write_text`, and `write_bytes`, whose path `pythonWrites` reads, and the keywords a parenthesis may follow. */
const PYTHON_CALLS: Record<string, true> = {
	Path: true, read: true, read_text: true, read_bytes: true, write: true, close: true, replace: true, sub: true, compile: true, escape: true, print: true, len: true, str: true, count: true, index: true,
	strip: true, split: true, splitlines: true, join: true, encode: true, decode: true, startswith: true, endswith: true, exit: true, if: true, elif: true, in: true, and: true, or: true, not: true, assert: true,
};

/** The paths a Python script writes, or `undefined` when one is not a literal or a variable set once to a literal, or when the script holds anything that could write unseen. */
function pythonWrites(script: string): string[] | undefined {
	const strings: string[] = [];
	let unread = false;
	// Each string becomes its number in double quotes, so no text inside one reads as code.
	const code = script.replace(/#[^\n]*|([A-Za-z]*)("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*')/g, (_whole, prefix: string | undefined, text: string | undefined) => {
		if (text === undefined) return "";
		if (prefix && !/^[rb]+$/i.test(prefix)) unread = true;
		const width = /^(?:"""|''')/.test(text) ? 3 : 1;
		return `"${strings.push(text.slice(width, -width)) - 1}"`;
	});
	if (unread || /['"]/.test(code.replace(/"\d+"/g, "")) || /\\|[)\]"]\s*\(|"\s*"|\b(?:def|lambda|class)\b/.test(code)) return undefined;
	// `Path.replace`, which moves a file, takes one argument, where a text's takes two.
	if ([...code.matchAll(/\.\s*replace\s*\(/g)].some(({ index, 0: call }) => !/^\s*(?:"\d+"|\w+)\s*,/.test(code.slice(index + call.length)))) return undefined;
	const literal = (text: string | undefined) => {
		const path = text === undefined ? undefined : strings[Number(text)];
		return path?.includes("\\") ? undefined : path;
	};
	const variable = (name: string) => {
		const sets = code.match(new RegExp(`\\b${name}\\b\\s*[-+*/%&|^@:<>]*=(?!=)`, "g")) ?? [];
		if (sets.length !== 1 || new RegExp(`\\bas\\s+${name}\\b|\\b${name}\\s*,[\\w\\s,]*=(?!=)`).test(code)) return undefined;
		return literal(code.match(new RegExp(`(?:^|[;\\n])[ \\t]*${name}[ \\t]*=[ \\t]*(?:"(\\d+)"|(?:pathlib\\.)?Path\\("(\\d+)"\\))[ \\t]*(?=[;\\n]|$)`))?.slice(1).find(Boolean));
	};
	const written: string[] = [];
	for (const { index, 1: name = "", 0: call } of code.matchAll(/(\w+)\s*\(/g)) {
		if (PYTHON_CALLS[name] === true) continue;
		let path: string | undefined;
		if (name === "open") {
			const args = code.slice(index + call.length).match(/^\s*(?:"(\d+)"|(\w+))\s*(?:,\s*"(\d+)"\s*)?(?:,\s*(?:encoding|newline|errors)\s*=\s*"\d+"\s*)*\)/);
			if (!args || /\.\s*$/.test(code.slice(0, index))) return undefined;
			if (/^(?:r[bt]?)?$/.test(args[3] === undefined ? "" : strings[Number(args[3])]!)) continue;
			path = args[2] === undefined ? literal(args[1]) : variable(args[2]);
		} else if (name === "write_text" || name === "write_bytes") {
			const on = code.slice(0, index).match(/(?:\bPath\(\s*"(\d+)"\s*\)|(?<![.\w])([A-Za-z_]\w*))\.$/);
			path = on?.[2] === undefined ? literal(on?.[1]) : variable(on[2]);
		}
		if (path === undefined) return undefined;
		written.push(path);
	}
	return written;
}

/** The script and the files of an in-place `sed` or `perl` edit: the `-e` value or, for `sed`, the first positional, and the positionals past it. */
function editedFiles(name: string, args: string[]): { script: string | undefined; files: string[] } {
	const rest: string[] = [];
	let script: string | undefined;
	let named = false;
	for (let i = 0; i < args.length; i++) {
		const arg = args[i]!;
		if (/^-(?:[a-zA-Z]*[ef]|-expression|-file)$/.test(arg)) {
			named = true;
			if (!/f$|^--file$/.test(arg)) script ??= args[i + 1];
			i++;
		} else if (/^--(?:expression|file)=/.test(arg)) {
			named = true;
			if (arg.startsWith("--expression=")) script ??= arg.slice("--expression=".length);
		} else rest.push(arg);
	}
	const files = positionals(rest).filter(file => file !== "");
	if (name === "sed" && !named) return { script: files[0], files: files.slice(1) };
	return { script, files };
}

/** The most lines of a file the block quotes. */
const QUOTED = 10;
/** Files above this size are not read for the lines a pattern matches. */
const QUOTE_LIMIT = 2_000_000;

/** A `sed` basic regular expression as a JavaScript one: `\(`, `\{`, `\+`, `\?`, `\|` are its operators, and the bare characters literal. */
function fromBasic(pattern: string): string {
	let out = "";
	for (let i = 0; i < pattern.length; i++) {
		const c = pattern[i]!;
		if (c === "\\" && i + 1 < pattern.length) {
			const next = pattern[++i]!;
			out += "(){}+?|".includes(next) ? next : `\\${next}`;
		} else out += "(){}+?|".includes(c) ? `\\${c}` : c;
	}
	return out;
}

/** The text up to the next unescaped `delim` from `from`, and the index past that delimiter; `undefined` when none closes it. */
function delimited(text: string, from: number, delim: string): [string, number] | undefined {
	for (let i = from; i < text.length; i++) {
		if (text[i] === "\\") i++;
		else if (text[i] === delim) return [text.slice(from, i), i + 1];
	}
}

/** Which lines of a file the script's first command selects: a line range, or the lines a regex matches. */
type Selection = { from: number; to: number } | RegExp;

/** What the first command of a `sed` or `perl` script selects, or `undefined` when it is none this reads. */
function selection(name: string, args: string[], script: string): Selection | undefined {
	const text = script.trim();
	const range = text.match(/^(\d+)(?:,(\d+))?/);
	if (name === "sed" && range) return { from: Number(range[1]), to: Number(range[2] ?? range[1]) };
	const extended = name === "perl" || args.some(a => a === "-E" || a === "-r" || a === "--regexp-extended" || /^-[a-zA-Z]*[Er][a-zA-Z]*$/.test(a));
	let pattern: string | undefined;
	let flags = "";
	if (text.startsWith("/")) pattern = delimited(text, 1, "/")?.[0];
	else if (text.startsWith("s") && text.length > 1 && !/[\w\s\\]/.test(text[1]!)) {
		const delim = text[1]!;
		const search = delimited(text, 2, delim);
		const replace = search && delimited(text, search[1], delim);
		if (!replace) return undefined;
		pattern = search[0];
		flags = text.slice(replace[1]).match(/^[a-zA-Z0-9]*/)![0];
	}
	if (!pattern) return undefined;
	try {
		return new RegExp(extended ? pattern : fromBasic(pattern), /[iI]/.test(flags) ? "i" : "");
	} catch {
		return undefined;
	}
}

/** Up to `QUOTED` `N: text` lines of `file` the selection picks, with a line saying how many more there are. */
function quoted(file: string, chosen: Selection): string[] {
	try {
		if (statSync(file).size > QUOTE_LIMIT) return [];
		const lines = readFileSync(file, "utf8").split("\n");
		const picked: number[] = [];
		lines.forEach((text, i) => {
			if (chosen instanceof RegExp ? chosen.test(text) : i + 1 >= chosen.from && i + 1 <= chosen.to) picked.push(i);
		});
		const shown = picked.slice(0, QUOTED).map(i => `${i + 1}: ${lines[i]}`);
		if (picked.length > QUOTED) shown.push(`… and ${picked.length - QUOTED} more`);
		return shown;
	} catch {
		return [];
	}
}

/** The block of an in-place `sed` or `perl` edit: the files it rewrites, then the lines its first command selects in each. */
function inPlaceReason(name: string, args: string[], script: string | undefined, files: string[], dir: string | null): string {
	const paths = files.map(file => within(dir, file) ?? file);
	const chosen = script === undefined ? undefined : selection(name, args, script);
	const parts = [`This \`${name}\` rewrites ${paths.map(path => `\`${path}\``).join(", ") || "a file"}. ${SCRIPT_EDIT_REASON}`];
	if (chosen) {
		for (const path of paths) {
			const lines = quoted(path, chosen);
			if (lines.length > 0) parts.push(`Lines of ${path} its \`${script!.trim()}\` selects; read them to get the tag:\n${lines.join("\n")}`);
		}
	}
	return parts.join("\n\n");
}

/** A `sed` or `perl` script of `s` commands alone, whose flags neither write another file nor run a command. */
const SUBSTITUTIONS = /^\s*(?:s([/|#,])(?:\\.|(?!\1)[^\\\n])*\1(?:\\.|(?!\1)[^\\\n])*\1[gIip\d]*\s*(?:;\s*|$))+$/;

/** An in-place `sed` or `perl` edit, or a Python one-off rewrite, of one file it may not rewrite. */
function scriptEdit(whole: string, cwd: string | null): Verdict | undefined {
	const line = withFirstSets(whole);
	const commands = located(line, cwd);
	// A `for` loop over literal paths edits those paths, as if the command named them; any other loop is bulk work.
	const loops = new Map<string, string[]>();
	let otherLoop = false;
	for (const { words } of commands) {
		if (words[0] !== "for") continue;
		if (words[2] === "in" && words.length > 3 && words.slice(3).every(word => !/[$`*?[]/.test(word))) loops.set(words[1]!, words.slice(3));
		else otherLoop = true;
	}
	if (otherLoop || BULK.test(loops.size > 0 ? line.replace(/\bfor\b/g, "") : line)) return;
	const parsed = parse(line);
	for (const { words, dir } of commands) {
		const [name, ...args] = words;
		const inPlace = name === "sed" ? args.some(a => a === "--in-place" || /^-[a-zA-Z]*i/.test(a)) : name === "perl" ? args.some(a => /^-[lnpaw0-9]*i/.test(a)) : false;
		if (!inPlace) continue;
		const edited = editedFiles(name!, args);
		const script = edited.script;
		const files = edited.files.flatMap(file => loops.get(file.match(/^\$\{?(\w+)\}?$/)?.[1] ?? "") ?? [file]);
		// One transform across two or more named files, such as a version bump, is the bulk work a script may do.
		const last = parsed.findLastIndex(command => command.words.includes(name!));
		const before = parsed.slice(0, last);
		const from = last !== -1 && (surelyPlaced(line, before) || absentWithoutCd(line, before, cwd, files)) ? dir : null;
		const oneScript = args.filter(arg => /^-[a-zA-Z0-9]*[ef]|^--(?:expression|file)/.test(arg)).length < 2;
		const plain = oneScript && script !== undefined && SUBSTITUTIONS.test(script) && !(name === "perl" && /@|\?\{/.test(script));
		if (files.length > 0 && files.filter(file => !mayRewrite(line, plain, from, file)).length !== 1) continue;
		return { reason: inPlaceReason(name!, args, script, files, dir) };
	}
	if (/\bpython3?\b/.test(whole) && !rewritesOnlyFree(whole, cwd)) return scriptRewrite(whole);
}
