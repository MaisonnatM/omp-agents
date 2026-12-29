// Guards the checkouts agents change in place.
// - The main checkout on its default branch takes no `edit` or `write`: the agent works in a linked worktree, as AGENTS.md asks.
//   A file git ignores, such as `.env`, is in no worktree, so its edit goes ahead there once the user approves it.
// - Once this process has changed a linked worktree, a `read`, `edit`, or `write` of a relative path that lands in that
//   repository's main checkout is blocked: the session sits on main, so the short path opened main's copy, not the worktree's.
//   A read of a file git ignores that the worktree lacks passes, since the main checkout's copy is the only one.
// - A checkout belongs to the omp process that last changed it, a session and its in-process subagents. While that process
//   lives and the checkout holds uncommitted changes to tracked files, another process's edits, writes, and git or
//   `gh pr checkout` commands that change the checkout are blocked, and that process works in a worktree of its own.
// - Once HEAD is no longer where the owner left it, the owner's changes are blocked until a switch of its own succeeds. HEAD a bash call
//   of the owner's moved while it ran, a background job of the owner's moved, or an unfinished merge, cherry-pick, revert, or rebase moves
//   is the owner's own, and passes.
// - An isolated subagent's changes apply to the checkout its spawn names only where an edit could go; a refused apply keeps them as a patch.
// Reads, files outside git, internal URLs such as `local://`, and the clones omp makes for isolated subagents pass.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { BashToolResultEvent, ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { expandLiterals, located, positionals, within } from "./shell/commands";
import { startedAt } from "./shell/winproc";

const WINDOWS = process.platform === "win32";
/** A path git printed, in the form `resolve` gives: on Windows git writes `C:/x`, where every path it is compared with is `C:\x`. */
const native = (path: string) => (WINDOWS ? resolve(path) : path);
/** A `read` path's `:N-M` line range; on Windows a drive's `C:\` starts none. */
const RANGE = WINDOWS ? /:[^/\\]*$/ : /:[^/]*$/;

/** What a command does to the checkout it runs in: `switch` moves HEAD to a named branch or commit. */
type Effect = "read" | "switch" | "write";
/** How a call changes a checkout: by a command's effect, or `edit` for the edit and write tools. */
type Kind = Exclude<Effect, "read"> | "edit";

/** `git checkout` flags that create a branch, or restore paths such as one side of a conflict: each writes rather than switches. */
const CHECKOUT_WRITES = ["-b", "-B", "--orphan", "--", ".", "--ours", "--theirs", "-p", "--patch"];

/** git and gh subcommands that change the checkout they run in, each with its effect or a rule over its arguments; any other subcommand reads. */
const CHANGES: Record<"git" | "gh", Record<string, Effect | ((args: string[]) => Effect)>> = {
	git: {
		add: "write", am: "write", apply: "write", bisect: "write", "cherry-pick": "write", clean: "write", commit: "write", merge: "write",
		mv: "write", pull: "write", rebase: "write", reset: "write", restore: "write", revert: "write", rm: "write",
		branch: args => (args.some(a => ["-m", "-M", "--move"].includes(a)) ? "write" : "read"),
		stash: args => (args[0] === "list" || args[0] === "show" ? "read" : "write"),
		// Creating a branch carries the tree's state onto it, and restoring paths discards changes: both write rather than switch.
		switch: args => (args.some(a => ["-c", "-C", "--create", "--force-create", "--orphan"].includes(a)) ? "write" : "switch"),
		checkout: args => (args.some(a => CHECKOUT_WRITES.includes(a)) || positionals(args).length !== 1 ? "write" : "switch"),
		// Changes the worktree it names, which `changes` resolves; `--force` removes one with uncommitted changes.
		worktree: args => (args[0] === "remove" || args[0] === "move" ? "write" : "read"),
	},
	gh: {
		pr: args => (args[0] === "checkout" ? "switch" : "read"),
	},
};

/** The claim lives in a checkout's own git dir: `.git/` for a main checkout, `.git/worktrees/<name>/` for a linked one. */
const CLAIM = "omp-checkout-owner.json";
/** Present in a git dir while a merge, cherry-pick, revert, or rebase waits to be finished. */
const UNFINISHED = ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply"];

interface Claim {
	pid: number;
	/** `ps -o lstart=` of the pid, or its creation time on Windows, so a reused pid reads as another process. */
	started: string;
	/** The session that took the claim, named in block reasons. */
	session: string;
	at: string;
}

/** This process: a session and its in-process subagents. omp loads the extension afresh for each session, so the state lives on `globalThis`. */
interface Family {
	pid: number;
	started: string;
	/** Where this process last left HEAD in each checkout it changed, by git dir: `refs/heads/<branch>`, or a commit when detached; `""` when it only saw the checkout in the middle of a rebase or merge. */
	expected: Map<string, string>;
	/** HEAD as each bash call started, by tool call id, in each checkout it changes and each this process expects HEAD in and found it there, or found mid-rebase where the call runs; `switched` marks a checkout whose HEAD was elsewhere than expected; `reach` lists the checkouts the call runs in or changes. */
	before: Map<string, { heads: { gitDir: string; head: string; switched: boolean }[]; reach: string[] }>;
	/** The background bash jobs this process started that still ran when last seen, by job id: the session that started each, which alone sees it in omp's job snapshot, and the checkouts it runs in or changes, where HEAD it moves is this process's. */
	jobs: Map<string, { session: string; gitDirs: string[] }>;
	/** Where each directory's checkout is, by directory, as {@link placeOf} last read it. */
	places: Map<string, { at: number; place: Place }>;
}

function family(): Family {
	const store = globalThis as Record<symbol, Family | undefined>;
	return (store[Symbol.for("omp-agents.worktree-guard")] ??= { pid: process.pid, started: startOf(process.pid), expected: new Map(), before: new Map(), jobs: new Map(), places: new Map() });
}

function startOf(pid: number): string {
	if (WINDOWS) return startedAt(pid);
	try {
		return execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
	} catch {
		return "";
	}
}

/** Whether the claim's process still runs; a process this one cannot inspect counts as running. */
function alive(claim: Claim): boolean {
	try {
		process.kill(claim.pid, 0);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ESRCH") return false;
	}
	const started = startOf(claim.pid);
	return started === "" || started === claim.started;
}

const mine = (claim: Claim | null, me: Family) => claim?.pid === me.pid && claim.started === me.started;

/** git's answer in `dir`, or `""` when it fails. */
function git(dir: string, args: string[]): string {
	try {
		return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
	} catch {
		return "";
	}
}

/** Where a directory's checkout keeps its git data and files, which a change in it does not move. */
interface Place {
	gitDir: string;
	commonDir: string;
	top: string;
}

/** How long {@link placeOf} answers a directory from what it read, so a run of edits in one checkout starts no `git`. */
const PLACE_TTL_MS = 60_000;

/** The checkout `dir` is in, or `null` outside git; kept for {@link PLACE_TTL_MS} while its git dir exists. */
function placeOf(dir: string): Place | null {
	const places = family().places;
	const kept = places.get(dir);
	if (kept && Date.now() - kept.at < PLACE_TTL_MS && existsSync(kept.place.gitDir)) return kept.place;
	const [gitDir, commonDir, top] = git(dir, ["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir", "--show-toplevel"]).split("\n");
	if (!gitDir || !commonDir || !top) {
		places.delete(dir);
		return null;
	}
	const place = { gitDir: native(gitDir), commonDir: native(commonDir), top: native(top) };
	places.set(dir, { at: Date.now(), place });
	return place;
}

interface Checkout {
	top: string;
	gitDir: string;
	commonDir: string;
	/** The repository's main checkout, not a linked worktree. */
	main: boolean;
	/** `refs/heads/<branch>`, or the commit a detached HEAD points at. */
	head: string;
}

/** The checkout `path` is in, or `null` for a path outside git or in an isolated subagent's clone. */
function checkoutAt(path: string): Checkout | null {
	let dir = path;
	while (!existsSync(dir) && dirname(dir) !== dir) dir = dirname(dir);
	if (!statSync(dir).isDirectory()) dir = dirname(dir);
	const place = placeOf(dir);
	if (!place) return null;
	const { gitDir, commonDir, top } = place;
	// omp clones the repository to `<base>/m` for an isolated subagent and marks `<base>` with its owner.
	if (existsSync(join(dirname(top), ".omp-isolation-owner.json"))) return null;
	return { top, gitDir, commonDir, main: gitDir === commonDir, head: headOf(gitDir) };
}

/** A symbolic ref git keeps as a file in `gitDir`: `ref: <name>` gives `<name>`, a commit gives itself; `null` when the file is missing or a reftable placeholder. */
function refFile(gitDir: string, name: string): string | null {
	let text: string;
	try {
		text = readFileSync(join(gitDir, name), "utf8").trim();
	} catch {
		return null;
	}
	const ref = text.startsWith("ref: ") ? text.slice(5) : text;
	// A repository on reftable keeps this placeholder in `HEAD` and its refs elsewhere, so only git reads them.
	return ref === "refs/heads/.invalid" ? null : ref;
}

/** `refs/heads/<branch>`, the commit a detached HEAD points at, or `""` when `gitDir` is no longer a checkout's. Read from the file, as git would, without starting it. */
const headOf = (gitDir: string) => refFile(gitDir, "HEAD") ?? (git(gitDir, ["symbolic-ref", "--quiet", "HEAD"]) || git(gitDir, ["rev-parse", "HEAD"]));

/** The default branch when the main checkout `c` has it checked out, from `origin/HEAD`, else `main` or `master`; `null` for a linked worktree or any other branch. Only edits ask, so a bash call reads no ref. */
function defaultBranchOf(c: Checkout): string | null {
	if (!c.main) return null;
	const branch = c.head.replace(/^refs\/heads\//, "");
	const remote = existsSync(join(c.commonDir, "reftable"))
		? git(c.commonDir, ["symbolic-ref", "--quiet", "refs/remotes/origin/HEAD"])
		: (refFile(c.commonDir, "refs/remotes/origin/HEAD") ?? "");
	// An `origin/HEAD` that holds a commit rather than a branch names no default, as `symbolic-ref` would fail on it.
	const originHead = remote.startsWith("refs/remotes/origin/") ? remote.slice(20) : "";
	return (originHead ? [originHead] : ["main", "master"]).includes(branch) ? branch : null;
}

/** Whether a merge, cherry-pick, revert, or rebase waits to be finished in the checkout of `gitDir`, moving HEAD as it goes. */
const unfinished = (gitDir: string) => UNFINISHED.some(name => existsSync(join(gitDir, name)));

/** Work a branch switch would carry off or break: uncommitted changes to tracked files, or an unfinished merge, cherry-pick, revert, or rebase. */
function working(c: Checkout): boolean {
	return unfinished(c.gitDir) || git(c.top, ["status", "--porcelain", "--untracked-files=no"]) !== "";
}

/** Takes where HEAD is now in the checkout of `gitDir` as where this process left it, while this process owns the checkout and no rebase or merge there is still moving HEAD. */
function adopt(me: Family, gitDir: string) {
	if (unfinished(gitDir)) return;
	const head = headOf(gitDir);
	// A process that took the checkout meanwhile owns what HEAD is now; this one's next change reports the switch.
	if (head && mine(readClaim(gitDir), me)) me.expected.set(gitDir, head);
}

/** Forgets the background jobs the session of `ctx` started that no longer run, or every one of them when `all`, adopting HEAD in the checkouts each reached: HEAD a job moved before it ended is this process's. */
function settleJobs(me: Family, ctx: ExtensionContext, all = false) {
	if (me.jobs.size === 0) return;
	const session = ctx.sessionManager.getSessionId();
	const running = new Set(all ? [] : ctx.getAsyncJobSnapshot()?.running.map(job => job.id));
	for (const [id, job] of me.jobs) {
		if (job.session !== session || running.has(id)) continue;
		me.jobs.delete(id);
		for (const gitDir of job.gitDirs) adopt(me, gitDir);
	}
}

const label = (head: string) => (head.startsWith("refs/heads/") ? `\`${head.slice(11)}\`` : `a detached HEAD at \`${head.slice(0, 12)}\``);
const switchTo = (top: string, head: string) => `git -C ${top} switch ${head.startsWith("refs/heads/") ? head.slice(11) : `--detach ${head}`}`;

function readClaim(gitDir: string): Claim | null {
	try {
		const claim = JSON.parse(readFileSync(join(gitDir, CLAIM), "utf8"));
		return typeof claim?.pid === "number" && typeof claim.started === "string" && typeof claim.session === "string" ? claim : null;
	} catch {
		return null;
	}
}

/**
 * The block reason for a change of `kind` to `c`, which `what` names, or `undefined` once this process owns `c` and the change may run.
 * Claims are written whole by rename, so a reader never sees half of one; two processes that take one checkout in the same instant can both pass.
 */
function guard(c: Checkout, kind: Kind, what: string, ctx: ExtensionContext): string | undefined {
	const me = family();
	const claim = readClaim(c.gitDir);
	if (claim && !mine(claim, me) && alive(claim) && working(c)) {
		return [
			`${c.top} belongs to another omp session (session ${claim.session}, pid ${claim.pid}), which has uncommitted changes or an unfinished merge or rebase on ${label(c.head)} there.`,
			`${what} would change that checkout under it.`,
			"Do your work in a worktree of your own: `python3 ~/.omp/agent/scripts/worktree-deps.py add ~/code/<repo> <branch> ~/code/<repo>-wt/<topic> <parent>`.",
			"This stays blocked while that session runs with changes there, however often you retry.",
			`Only if the user tells you that session is done, delete ${join(c.gitDir, CLAIM)}, then retry.`,
		].join(" ");
	}
	const expected = me.expected.get(c.gitDir);
	const drifted = !!expected && expected !== c.head;
	const midway = unfinished(c.gitDir);
	// A rebase or merge under way moves HEAD as it goes, and a background job this process started in the checkout may have moved it: neither is another process's switch.
	const own = drifted && (midway || (mine(claim, me) && [...me.jobs.values()].some(job => job.gitDirs.includes(c.gitDir))));
	if (drifted && !own && kind !== "switch") {
		return [
			`${c.top} is on ${label(c.head)}, but this session left it on ${label(expected)}: another process switched it.`,
			"Your uncommitted changes may have moved with it or into a stash, and the changes in the tree now may not be yours.",
			`Check \`git -C ${c.top} status\`, \`git -C ${c.top} stash list\`, and \`git -C ${c.top} reflog -n 5\`.`,
			`Then run one switch as its own command: \`${switchTo(c.top, expected)}\` to go back, or \`${switchTo(c.top, c.head)}\` to stay there on purpose.`,
			"Changes to this checkout stay blocked until a switch succeeds, however often you retry.",
		].join(" ");
	}
	const branch = kind === "edit" ? defaultBranchOf(c) : null;
	if (branch) {
		return [
			`${c.top} is the repository's main checkout, on its default branch \`${branch}\`.`,
			"Create a worktree on a new branch (`python3 ~/.omp/agent/scripts/worktree-deps.py add ~/code/<repo> <branch> ~/code/<repo>-wt/<topic> <parent>`) and make the change there.",
			"Edits on the default branch stay blocked, however often you retry. When the user asked you to work in place, switch the main checkout to a branch (`git switch -c <branch>`), then retry the call.",
		].join(" ");
	}
	if (!mine(claim, me)) {
		const file = join(c.gitDir, CLAIM);
		const next: Claim = { pid: me.pid, started: me.started, session: ctx.sessionManager.getSessionId(), at: new Date().toISOString() };
		writeFileSync(`${file}.${me.pid}`, JSON.stringify(next));
		renameSync(`${file}.${me.pid}`, file);
	}
	// HEAD in the middle of a rebase or merge is not where it will end, so what this process expected before stands.
	if (midway) me.expected.set(c.gitDir, expected ?? "");
	else if (!expected || own) me.expected.set(c.gitDir, c.head);
	return undefined;
}

interface Change {
	effect: Exclude<Effect, "read">;
	/** The directory the command runs in, or `null` when the line names it through a variable. */
	dir: string | null;
	words: string[];
}

/** A quoted heredoc that `cat` only saves to a file: what precedes it, its header, the file, the tag's quote, the tag, and the text. */
const SAVED_TEXT = /(^|[\n;&|]\s*)(cat\s*>>?\s*([\w@%+=:,./~-]+)\s*<<\s*(['"])(\w+)\4[ \t]*\n)([\s\S]*?\n)??\5(?=\n|$)/g;

/** `line` without the text that quoted heredocs only save to a file; the text of a file the line also hands to a shell, makes executable, or runs stays. */
function withoutSavedText(line: string): string {
	return line.replace(SAVED_TEXT, (whole: string, before: string, header: string, file: string, _quote: string, tag: string, _text: string, at: number) => {
		const name = basename(file);
		const runs = located(line.slice(at + whole.length), null).some(
			({ words }) => words.some(word => word.includes(name)) && (basename(words[0]!) === name || words.some(word => /^(?:.*\/)?(?:bash|sh|zsh|source|chmod)$|^\.$/.test(word))),
		);
		return runs ? whole : `${before}${header}${tag}`;
	});
}

/** Whether `words` remove one worktree without force, which git refuses for a worktree with uncommitted work; any further word could be a force flag. */
function removesOnlyClean(words: string[]): boolean {
	const at = words.indexOf("worktree");
	return words[0] === "git" && words[at + 1] === "remove" && words.length === at + 3 && !words[at + 2]!.startsWith("-");
}

/** The commands of a bash line run from `cwd` that change a checkout, in the directories `located` gives, then `git -C` and the worktree `git worktree` names. */
function changes(line: string, cwd: string | null): Change[] {
	const out: Change[] = [];
	for (const { words, dir } of located(expandLiterals(withoutSavedText(line)), cwd)) {
		const [tool, ...rest] = words;
		if (tool !== "git" && tool !== "gh") continue;
		let at = dir;
		let i = 0;
		for (; i < rest.length && rest[i].startsWith("-"); i++) {
			const flag = rest[i];
			if (tool === "git" && flag === "-C") at = within(at, rest[++i]);
			else if (tool === "git" && flag === "-c") i++;
			else if (tool === "git" && /^--(?:git-dir|work-tree)(?:=|$)/.test(flag)) {
				at = null;
				if (!flag.includes("=")) i++;
			}
		}
		const sub = rest[i] ?? "";
		const rule = Object.hasOwn(CHANGES[tool], sub) ? CHANGES[tool][sub] : "read";
		const effect = typeof rule === "function" ? rule(rest.slice(i + 1)) : rule;
		if (effect === "read") continue;
		if (tool === "git" && sub === "worktree") {
			const [target] = positionals(rest.slice(i + 2));
			if (target !== undefined) at = within(at, target);
		}
		out.push({ effect, dir: at, words });
	}
	return out;
}

/** The row of an edit payload that opens a file, its path as written or as a JSON string; a file's own row that reads like one is escaped with a leading `\`. */
const OPEN_ROW = /^@{2}:open[ \t]+(?:"(.+)"|(.+?))[ \t\r]*$/gm;

/**
 * The files an `edit` or `write` call touches: each file an edit payload's `@@:open path` rows open, else its `[path#TAG]` headers, else the call's `path`.
 * omp fills `path` from any payload row in square brackets, so an edit that adds the line `[debug]` arrives with the path `debug`, which counts only when no header names a file.
 */
function targets(input: Record<string, unknown>): string[] {
	const payload = typeof input.input === "string" ? input.input : "";
	let paths = [...payload.matchAll(OPEN_ROW)].map(([, quoted, bare]) => quoted?.replace(/\\(.)/g, "$1") ?? bare!);
	if (paths.length === 0) paths = [...payload.matchAll(/^\[(.+)#[0-9A-Fa-f]{4}\]$/gm)].map(match => match[1]!);
	if (paths.length === 0 && typeof input.path === "string") paths = [input.path];
	return paths.filter(path => !path.includes("://"));
}

/** The block reason for a relative `path` that resolves from `cwd` into the main checkout `c` while this process works in a linked worktree of the same repository, else `undefined`; a read of an ignored file the worktree lacks can mean no other copy. */
function wrongTree(path: string, c: Checkout, tool: string, cwd: string): string | undefined {
	if (!c.main || isAbsolute(path) || path.startsWith("~")) return undefined;
	// A linked worktree's git dir is `<main git dir>/worktrees/<name>`, and its `gitdir` file names `<worktree>/.git`.
	const worktree = [...family().expected.keys()].find(gitDir => dirname(dirname(gitDir)) === c.gitDir && existsSync(join(gitDir, "gitdir")));
	if (!worktree) return undefined;
	const top = dirname(native(readFileSync(join(worktree, "gitdir"), "utf8").trim()));
	const file = resolve(cwd, path);
	if (tool === "read" && !existsSync(join(top, relative(c.top, file))) && git(c.top, ["check-ignore", "--", file]) !== "") return undefined;
	return [
		`This ${tool} of the relative path ${path} opens ${c.top}, the main checkout, but this session works in the worktree ${top}.`,
		`The main checkout's copy is not your branch's. Retry with the absolute path ${join(top, path)}, or an absolute path into the main checkout when you mean it.`,
	].join(" ");
}

export default function worktreeGuard(pi: ExtensionAPI) {
	pi.on("tool_call", async (event, ctx) => {
		const input = event.input as Record<string, unknown>;
		const me = family();
		settleJobs(me, ctx);
		const bashCwd = typeof input.cwd === "string" ? resolve(ctx.cwd, input.cwd) : ctx.cwd;
		// Each checkout the call changes, judged once by the strongest change the call makes there: a write over a switch.
		const touched = new Map<string, { c: Checkout; kind: Kind; what: string }>();
		const touch = (c: Checkout | null, kind: Kind, what: string) => {
			if (c && touched.get(c.gitDir)?.kind !== "write") touched.set(c.gitDir, { c, kind, what });
		};
		// A file git ignores, such as `.env`, is in no worktree and moves with no branch, so in a main checkout on its default branch its edit waits for the user instead.
		const ignored: string[] = [];
		if (event.toolName === "edit" || event.toolName === "write" || event.toolName === "read") {
			for (const path of event.toolName === "read" ? targets({ path: input.path }) : targets(input)) {
				const file = resolve(ctx.cwd, path.replace(/^~(?=\/)/, process.env.HOME ?? "~"));
				const c = checkoutAt(file);
				const misplaced = c && wrongTree(path.replace(RANGE, ""), c, event.toolName, ctx.cwd);
				if (misplaced) return { block: true, reason: misplaced };
				if (event.toolName === "read") continue;
				// `git check-ignore` names an ignored path and stays silent for any other, including a tracked file an ignore rule matches.
				if (c && defaultBranchOf(c) && git(c.top, ["check-ignore", "--", file]) !== "") ignored.push(file);
				else touch(c, "edit", `This ${event.toolName} of ${path}`);
			}
		} else if (event.toolName === "bash" && typeof input.command === "string") {
			for (const change of changes(input.command, bashCwd)) {
				const command = `\`${change.words.join(" ")}\``;
				if (change.dir === null) {
					if (removesOnlyClean(change.words)) continue;
					return {
						block: true,
						reason: `${command} changes a checkout this guard cannot locate, because a variable, a command substitution, or \`cd -\` names its directory. Write the directory out, as in \`git -C /absolute/path ...\` or \`cd /absolute/path && ...\`, then retry.`,
					};
				}
				touch(checkoutAt(change.dir), change.effect, command);
			}
		}
		for (const { c, kind, what } of touched.values()) {
			const reason = guard(c, kind, what, ctx);
			if (reason) return { block: true, reason };
		}
		if (event.toolName === "bash" || event.toolName === "eval") {
			// HEAD as the call starts, for `tool_result` to tell the call's moves from earlier ones, such as an eval cell's `commit`; a checkout another process already switched keeps its drift block.
			const heads = [...touched.values()].map(({ c }) => ({ gitDir: c.gitDir, head: c.head, switched: me.expected.get(c.gitDir) !== c.head }));
			const home = checkoutAt(bashCwd)?.gitDir;
			for (const [gitDir, expected] of me.expected) {
				if (touched.has(gitDir)) continue;
				if (!existsSync(gitDir)) {
					me.expected.delete(gitDir);
					continue;
				}
				const head = headOf(gitDir);
				// A script the call runs may finish the rebase or merge under way where it runs.
				if (head === expected || (gitDir === home && unfinished(gitDir))) heads.push({ gitDir, head, switched: head !== expected });
			}
			if (heads.length > 0) me.before.set(event.toolCallId, { heads, reach: home ? [...touched.keys(), home] : [...touched.keys()] });
		}
		if (ignored.length === 0) return;
		const ignoredHere = `git ignores ${ignored.map(file => `\`${file}\``).join(", ")}, so no worktree has it, and its main checkout is on the default branch.`;
		if (ctx.hasUI && (await ctx.ui.confirm("Edit an ignored file on the default branch?", `${ignoredHere} Allow this edit there?`))) return;
		return {
			block: true,
			reason: ctx.hasUI
				? `${ignoredHere} The user declined this edit. Ask the user how to proceed, and do not edit the file through the shell.`
				: `${ignoredHere} Editing it there needs the user's approval, which this session cannot ask for. Ask the user to make the change, and do not edit the file through the shell.`,
		};
	});

	// The apply writes the subagent's changes into the checkout like an edit, so it answers to the same rules; omp keeps the patch when this refuses.
	pi.on("before_subagent_apply", (event, ctx) => {
		const c = checkoutAt(event.checkout);
		const reason = c && guard(c, "edit", `Applying the changes of isolated subagent ${event.agentId}`, ctx);
		if (!reason) return;
		return {
			block: true,
			reason: `${reason} Its changes were kept, not applied: apply the kept patch in the right checkout yourself, and spawn each later editing subagent without \`isolated\`, naming that checkout's absolute path for every file and command.`,
		};
	});

	// Adopts the HEAD each bash call of the owner left where HEAD was where the owner expected it as the call started: what moved it since is the call, a script it ran included.
	// Another call that ended meanwhile may have adopted a HEAD this one had moved, so where this call runs or changes, its own end decides.
	// After another process's switch, only the call's own switch adopts, once it succeeded or moved HEAD, as `git switch x && false` does; a switch git refused keeps the drift block.
	pi.on("tool_result", (event, ctx) => {
		const me = family();
		const before = me.before.get(event.toolCallId);
		me.before.delete(event.toolCallId);
		if (!before) return;
		const adopted: string[] = [];
		for (const { gitDir, head: was, switched } of before.heads) {
			const moved = switched ? !event.isError || headOf(gitDir) !== was : before.reach.includes(gitDir);
			if (me.expected.get(gitDir) !== was && !moved) continue;
			adopt(me, gitDir);
			adopted.push(gitDir);
		}
		// A command omp moved to the background keeps running after this result, so HEAD it moves where it runs or changes stays this process's until it ends.
		const job = event.toolName === "bash" ? (event as BashToolResultEvent).details?.async : undefined;
		if (job?.state === "running") me.jobs.set(job.jobId, { session: ctx.sessionManager.getSessionId(), gitDirs: adopted.filter(gitDir => before.reach.includes(gitDir)) });
	});

	pi.on("session_shutdown", (_event, ctx) => {
		const me = family();
		// A subagent's jobs end with it, and only its own session could see them end.
		settleJobs(me, ctx, true);
		if (ctx.agent.kind === "sub") return;
		for (const gitDir of me.expected.keys()) if (mine(readClaim(gitDir), me)) rmSync(join(gitDir, CLAIM), { force: true });
		me.expected.clear();
		me.before.clear();
		me.jobs.clear();
	});
}
