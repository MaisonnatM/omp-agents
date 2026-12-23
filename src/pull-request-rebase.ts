/**
 * **Rebase on main** on the Pull requests page: a pull request's branch rebased onto its base and force-pushed with a
 * lease on the commit it fetched, through the repository's pre-push hook, its checks. The rebase runs in a detached
 * worktree of its own, so a conflict or a refused push leaves every branch and worktree as it was. A branch stacked on
 * one that was since rebased or squash-merged moves only its own commits, the ones after the old base tip it holds.
 */
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { canonical, commonDir, git, worktreeOnBranch, worktreesOf } from "./git";
import { exitError, KilledError, run, type RunResult } from "./proc";
import { assertWorkspaceOf, formerBaseTips, headOf, type PullRequestHead } from "./pull-request-head";
import { SerialLane } from "./serial-lane";
import type { OnRebaseStep, PullRequestRebase, RebasedPullRequest } from "./shared/github";

const GIT_TIMEOUT_MS = 120_000;
/** The push runs the pre-push hook, which may run a repository's whole test suite. */
const PUSH_TIMEOUT_MS = 20 * 60_000;

/** Whether a git question answered yes; throws when a signal stopped git before it answered. */
function answered(code: number): boolean {
	const error = exitError(code, `git exited ${code}`);
	if (error instanceof KilledError) throw error;
	return code === 0;
}

async function commitOf(dir: string, ref: string): Promise<string | null> {
	const { stdout, code } = await run(["git", "-C", dir, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
	return answered(code) ? stdout.trim() : null;
}

const isAncestor = async (dir: string, ancestor: string, of: string): Promise<boolean> => answered((await run(["git", "-C", dir, "merge-base", "--is-ancestor", ancestor, of])).code);

/**
 * `git` in `dir`, killed after `timeoutMs`, with no prompt or editor and without the variables the server sets for
 * itself, since a hook may start a server of its own.
 */
function gitRun(dir: string, timeoutMs: number, ...args: string[]): Promise<RunResult> {
	return run(["git", "-C", dir, ...args], { timeoutMs, child: true, env: { GIT_TERMINAL_PROMPT: "0", GIT_EDITOR: "true" } });
}

/** The error of a git command that failed, with the last lines it wrote to stderr, which hold a hook's own output. */
function failure({ stderr, code }: RunResult): Error {
	return exitError(code, stderr.split("\n").map(line => line.trimEnd()).filter(line => line.trim()).slice(-12).join("\n") || `git exited ${code}`);
}

/**
 * The newest of `tips` that `head` holds and the new base `onto` does not: where the branch's own commits start once
 * the base it was built on was rewritten or squash-merged. `null` when none qualifies, or one is missing here.
 */
async function oldBaseOf(dir: string, tips: readonly string[], head: string, onto: string): Promise<string | null> {
	let newest: { tip: string; own: number } | null = null;
	for (const tip of tips) {
		if (!(await isAncestor(dir, tip, head)) || (await isAncestor(dir, tip, onto))) continue;
		const own = Number(await git(dir, "rev-list", "--count", `${tip}..${head}`));
		if (!newest || own < newest.own) newest = { tip, own };
	}
	return newest?.tip ?? null;
}

/**
 * Rebases the commit checked out in `dir` onto `origin/<base>` and pushes it to `head`, unless `origin`'s `head` moved
 * past `old`. With `from`, only the commits after it move, as `rebase --onto` does.
 */
async function rebaseAndPush(dir: string, { ref: head, base }: PullRequestHead, old: string, from: string | null, onStep: OnRebaseStep): Promise<RebasedPullRequest> {
	const onto = `refs/remotes/origin/${base}`;
	// Without a known old base tip, `--fork-point` reads `origin/<base>`'s reflog, so a branch stacked on one rebased here still replays only its own commits.
	const rebase = await gitRun(dir, GIT_TIMEOUT_MS, "rebase", "--no-update-refs", "--no-autostash", ...(from ? ["--onto", onto, from] : ["--fork-point", onto]));
	if (rebase.code !== 0) {
		const files = (await git(dir, "diff", "--name-only", "--diff-filter=U")).split("\n").filter(Boolean);
		await run(["git", "-C", dir, "rebase", "--abort"]);
		const error = failure(rebase);
		if (files.length === 0 || error instanceof KilledError) throw error;
		return { kind: "conflict", files, branch: head, onto: base };
	}
	onStep("pushing");
	const push = await gitRun(dir, PUSH_TIMEOUT_MS, "push", `--force-with-lease=refs/heads/${head}:${old}`, "origin", `HEAD:refs/heads/${head}`);
	if (push.code !== 0) throw failure(push);
	return { kind: "rebased", branch: head, onto: base };
}

/** In-progress operations whose state a reset would drop; `reset --keep` itself refuses only a merge. */
const UNFINISHED = ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD"];

/**
 * Moves the worktree at `path` from `from` to the rebased `to`, but only while it is still on `branch` at `from` with no
 * uncommitted change to a tracked file and no operation in progress; otherwise it stays as it is. `reset --keep` also
 * refuses to overwrite a change or an untracked file that appears meanwhile.
 */
async function moveHolder(path: string, branch: string, from: string, to: string): Promise<void> {
	const [on, at, status, unfinished] = await Promise.all([
		run(["git", "-C", path, "symbolic-ref", "--quiet", "HEAD"]),
		commitOf(path, "HEAD"),
		run(["git", "-C", path, "status", "--porcelain", "--untracked-files=no"]),
		git(path, "rev-parse", "--path-format=absolute", ...UNFINISHED.flatMap(name => ["--git-path", name])),
	]);
	if (on.stdout.trim() !== `refs/heads/${branch}` || at !== from || status.code !== 0 || status.stdout.trim()) return;
	if (unfinished.split("\n").some(file => file && existsSync(file))) return;
	await run(["git", "-C", path, "reset", "--quiet", "--keep", to]);
}

/**
 * Rebases the pull request's branch onto its base as `origin` has them, in a detached worktree of its own, which it
 * removes after. A local branch moves only when the push succeeds; one checked out in a worktree moves with it only
 * when that worktree is clean, so an edit made there is never discarded.
 */
async function rebaseBranch(request: PullRequestRebase, branches: PullRequestHead, onStep: OnRebaseStep): Promise<RebasedPullRequest> {
	const { cwd, number } = request;
	const { ref: head, base } = branches;
	const origin = (branch: string) => `refs/remotes/origin/${branch}`;
	onStep("fetching");
	const fetched = await gitRun(cwd, GIT_TIMEOUT_MS, "fetch", "--no-tags", "origin", `+refs/heads/${base}:${origin(base)}`, `+refs/heads/${head}:${origin(head)}`);
	if (fetched.code !== 0) throw failure(fetched);
	const old = await commitOf(cwd, origin(head));
	if (!old) throw new Error(`origin has no branch \`${head}\`.`);
	if (await isAncestor(cwd, origin(base), old)) return { kind: "current", branch: head, onto: base };
	onStep("rebasing");

	const holder = await worktreeOnBranch(cwd, head);
	const local = holder?.head ?? (await commitOf(cwd, `refs/heads/${head}`));
	if (local && !(await isAncestor(cwd, local, old))) throw new Error(`Local branch \`${head}\` has commits pull request #${number} does not. Push or drop them before rebasing it.`);
	const from = await oldBaseOf(cwd, await formerBaseTips(request), old, origin(base));

	await removeLeakedRebases(cwd);
	const dir = await mkdtemp(join(tmpdir(), REBASE_PREFIX));
	let registration: string | null = null;
	try {
		// A rebase needs git alone: a repository's checkout hook, such as one installing dependencies, would cost gigabytes and seconds.
		const added = await gitRun(cwd, GIT_TIMEOUT_MS, "-c", "core.hooksPath=/dev/null", "worktree", "add", "--detach", "--quiet", dir, old);
		if (added.code !== 0) throw failure(added);
		registration = (await git(dir, "rev-parse", "--absolute-git-dir")).trim();
		const outcome = await rebaseAndPush(dir, branches, old, from, onStep);
		if (outcome.kind === "rebased" && local) {
			const rebased = (await git(dir, "rev-parse", "HEAD")).trim();
			if (holder) await moveHolder(holder.path, head, local, rebased);
			else await git(cwd, "update-ref", `refs/heads/${head}`, rebased, local);
		}
		return outcome;
	} finally {
		await run(["git", "-C", cwd, "worktree", "remove", "--force", dir]);
		await rm(dir, { recursive: true, force: true });
		// Gone once `worktree remove` worked; after a failed one it would stay registered with no files.
		if (registration) await rm(registration, { recursive: true, force: true });
	}
}

const REBASE_PREFIX = "omp-agents-rebase-";

/**
 * Removes the rebase worktrees of `cwd`'s repository that a server stop left registered, cut short before their cleanup ran.
 * It runs in the repository's lane, so no rebase of this server holds one.
 */
export async function removeLeakedRebases(cwd: string): Promise<void> {
	const temps = new Set([tmpdir(), await canonical(tmpdir())]);
	for (const registration of await worktreesOf(cwd)) {
		if (registration.main || !basename(registration.path).startsWith(REBASE_PREFIX)) continue;
		const parent = dirname(registration.path);
		if (!temps.has(parent) && !temps.has(await canonical(parent).catch(() => parent))) continue;
		await run(["git", "-C", cwd, "worktree", "remove", "--force", registration.path]);
		await rm(registration.path, { recursive: true, force: true });
	}
}

/** One lane per repository while it has rebases running or waiting, so two rebases never share its refs or worktrees. */
const lanes = new Map<string, SerialLane>();

/**
 * Rebases `request`'s pull request onto its base and pushes it, calling `onStep` as each step starts; refuses a `cwd`
 * whose `origin` is another repository, or a fork's branch, before the first.
 */
export async function rebasePullRequest(request: PullRequestRebase, onStep: OnRebaseStep): Promise<RebasedPullRequest> {
	const [, branches] = await Promise.all([assertWorkspaceOf(request.cwd, request), headOf(request)]);
	if (branches.fork) throw new Error(`Pull request #${request.number}'s branch is in a fork, which this dashboard does not push to.`);
	const key = await commonDir(request.cwd);
	const lane = lanes.get(key) ?? new SerialLane();
	lanes.set(key, lane);
	if (lane.busy) onStep("waiting");
	try {
		return await lane.run(() => rebaseBranch(request, branches, onStep));
	} finally {
		if (!lane.busy && lanes.get(key) === lane) lanes.delete(key);
	}
}
