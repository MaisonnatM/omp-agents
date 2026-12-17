/**
 * Deletes the local branches of the git repository in the current directory whose work is already on its default branch
 * on `origin`, as each Workspace's built-in **Prune merged branches** routine runs it: `bun src/prune-branches.ts --apply`.
 * Without `--apply` it lists what it would delete and deletes nothing.
 *
 * A branch goes when its work is on `origin/<default>`: its tip is in it, `git cherry` finds each of its commits there, or
 * a merged pull request of that branch holds its tip or the same patches, as after a squash merge. Every local branch
 * counts, whether its upstream is gone, still there, or was never set, as for a branch landed by a local merge. A branch
 * stays while it is the default branch, while a worktree has it checked out or is rebasing it, and while its ref moved in
 * the last day, as a branch just made for a worktree not added yet. It is deleted only while it still points at the
 * commit checked.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { commonDir, worktreesOf } from "./git";
import { errorText, isObject } from "./json";
import { mapLimit } from "./map-limit";
import { run, type RunResult } from "./proc";

const DAY_MS = 86_400_000;
const GIT_TIMEOUT_MS = 120_000;

/** A merged pull request of a branch: its number and the last commit of its head. */
export interface MergedPullRequest {
	number: number;
	headRefOid: string;
}

export interface PruneOptions {
	/** Deletes the branches; `false` only lists them. */
	apply: boolean;
	now: number;
	/** The merged pull requests whose head branch is `head`, or why GitHub could not say. */
	mergedPullRequests(head: string): Promise<MergedPullRequest[] | string>;
}

/** A branch and why it went or stayed. */
export interface BranchVerdict {
	branch: string;
	why: string;
}

export interface PruneReport {
	/** The default branch on origin, such as `origin/main`. */
	trunk: string;
	/** The branches deleted, or that a dry run would delete, with why their work is on the trunk. */
	deleted: BranchVerdict[];
	kept: BranchVerdict[];
	/** The branches git refused to delete, with what it said. */
	failed: BranchVerdict[];
}

interface LocalBranch {
	tip: string;
	/** Its name on origin, which its pull requests name: its upstream's, else its own. */
	head: string;
}

/** Prunes the merged local branches of the repository at `repo`, after fetching origin. @throws Error when the fetch fails or origin names no default branch. */
export async function pruneBranches(repo: string, options: PruneOptions): Promise<PruneReport> {
	const git = (...args: string[]): Promise<RunResult> => run(["git", "-C", repo, ...args], { timeoutMs: GIT_TIMEOUT_MS });
	const out = async (...args: string[]): Promise<string> => {
		const result = await git(...args);
		if (result.code !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr.trim()}`);
		return result.stdout;
	};
	await out("fetch", "--prune", "--quiet", "origin");
	const trunk = await trunkOf(git);
	const common = await commonDir(repo);
	const branches = await localBranches(out);
	const onTrunk = new Set(lines(await out("for-each-ref", `--merged=${trunk}`, "--format=%(refname:lstrip=2)", "refs/heads")));
	const held = await heldBranches(repo, common);
	const report: PruneReport = { trunk, deleted: [], kept: [], failed: [] };
	const merged = new Map<string, string>();
	const unsure: string[] = [];
	for (const [branch, { tip }] of branches) {
		if (`origin/${branch}` === trunk) continue;
		if (held.has(branch)) report.kept.push({ branch, why: "checked out in a worktree" });
		else if (movedSince(common, branch, options.now - DAY_MS)) report.kept.push({ branch, why: "changed in the last day" });
		else if (onTrunk.has(branch)) merged.set(branch, `its tip is on ${trunk}`);
		else if (await samePatches(git, trunk, tip)) merged.set(branch, `each of its commits is on ${trunk}`);
		else unsure.push(branch);
	}
	const pulls = await mapLimit(unsure, 4, branch => options.mergedPullRequests(branches.get(branch)!.head));
	for (const [index, branch] of unsure.entries()) {
		const found = pulls[index]!;
		const why = typeof found === "string" ? null : await inPullRequest(git, branches.get(branch)!.tip, found);
		if (why) merged.set(branch, why);
		else if (typeof found === "string") report.kept.push({ branch, why: `GitHub could not list its pull requests: ${found}` });
		else if (found.length === 0) report.kept.push({ branch, why: `commits not on ${trunk}, and no merged pull request` });
		else report.kept.push({ branch, why: `commits beyond merged pull request ${found.map(pull => `#${pull.number}`).join(", ")}` });
	}
	if (!options.apply) {
		for (const [branch, why] of merged) report.deleted.push({ branch, why });
		return report;
	}
	// A worktree added during the checks holds its branch too.
	const heldNow = await heldBranches(repo, common);
	for (const [branch, why] of merged) {
		if (heldNow.has(branch)) {
			report.kept.push({ branch, why: "checked out in a worktree" });
			continue;
		}
		// `update-ref` deletes only while the branch still points at the commit checked, so a commit made meanwhile keeps it.
		const deleted = await git("update-ref", "-d", `refs/heads/${branch}`, branches.get(branch)!.tip);
		if (deleted.code !== 0) {
			report.failed.push({ branch, why: deleted.stderr.trim() });
			continue;
		}
		await git("config", "--remove-section", `branch.${branch}`);
		report.deleted.push({ branch, why });
	}
	return report;
}

const lines = (text: string): string[] => text.split("\n").filter(Boolean);

async function trunkOf(git: (...args: string[]) => Promise<RunResult>): Promise<string> {
	const head = await git("symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD");
	if (head.code === 0 && head.stdout.trim().startsWith("origin/")) return head.stdout.trim();
	for (const trunk of ["origin/main", "origin/master"]) if ((await git("rev-parse", "--verify", "--quiet", `refs/remotes/${trunk}`)).code === 0) return trunk;
	throw new Error("origin names no default branch; run `git remote set-head origin --auto`.");
}

async function localBranches(out: (...args: string[]) => Promise<string>): Promise<Map<string, LocalBranch>> {
	const branches = new Map<string, LocalBranch>();
	for (const line of lines(await out("for-each-ref", "--format=%(refname:lstrip=2)%00%(objectname)%00%(upstream:lstrip=3)", "refs/heads"))) {
		const [branch = "", tip = "", upstream = ""] = line.split("\0");
		branches.set(branch, { tip, head: upstream || branch });
	}
	return branches;
}

/** The branches a worktree has checked out or is rebasing, a missing worktree's included, since git still holds them. */
async function heldBranches(repo: string, common: string): Promise<Set<string>> {
	const held = new Set<string>();
	for (const worktree of await worktreesOf(repo)) if (worktree.branch) held.add(worktree.branch);
	const linked = join(common, "worktrees");
	const gitDirs = [common, ...(statSync(linked, { throwIfNoEntry: false })?.isDirectory() ? readdirSync(linked).map(name => join(linked, name)) : [])];
	for (const dir of gitDirs)
		for (const marker of ["rebase-merge", "rebase-apply"]) {
			const headName = readText(join(dir, marker, "head-name"));
			if (headName) held.add(headName.trim().replace(/^refs\/heads\//, ""));
		}
	return held;
}

function readText(path: string): string | null {
	try {
		return readFileSync(path, "utf8");
	} catch {
		return null;
	}
}

/** Whether branch `branch`'s reflog changed after `since`; a branch without one counts as old. */
function movedSince(common: string, branch: string, since: number): boolean {
	return (statSync(join(common, "logs", "refs", "heads", branch), { throwIfNoEntry: false })?.mtimeMs ?? 0) > since;
}

/** Whether `upstream` holds the patch of each commit of `tip` it lacks, as after a rebase or cherry-pick. */
async function samePatches(git: (...args: string[]) => Promise<RunResult>, upstream: string, tip: string): Promise<boolean> {
	const cherry = await git("cherry", upstream, tip);
	const marks = lines(cherry.stdout);
	return cherry.code === 0 && marks.length > 0 && marks.every(mark => mark.startsWith("-"));
}

/** Why `tip`'s work is in one of `pulls`, merged: its head is `tip`, contains it, or holds the same patches; `null` when none does. */
async function inPullRequest(git: (...args: string[]) => Promise<RunResult>, tip: string, pulls: readonly MergedPullRequest[]): Promise<string | null> {
	for (const pull of pulls) {
		if (pull.headRefOid === tip) return `pull request #${pull.number} merged it`;
		// GitHub may hold the head alone, such as a commit pushed from another checkout; fetching it writes no ref.
		if ((await git("cat-file", "-e", `${pull.headRefOid}^{commit}`)).code !== 0)
			await git("-c", "gc.auto=0", "fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "origin", `refs/pull/${pull.number}/head`);
		if ((await git("merge-base", "--is-ancestor", tip, pull.headRefOid)).code === 0) return `pull request #${pull.number} merged it`;
		if (await samePatches(git, pull.headRefOid, tip)) return `pull request #${pull.number} merged the same patches`;
	}
	return null;
}

/** The merged pull requests of head branch `head` in `repo`'s GitHub repository, through `gh`, or why it could not list them. */
async function ghMergedPullRequests(repo: string, head: string): Promise<MergedPullRequest[] | string> {
	try {
		const result = await run(["gh", "pr", "list", "--head", head, "--state", "merged", "--json", "number,headRefOid", "--limit", "50"], { cwd: repo, timeoutMs: 60_000 });
		if (result.code !== 0) return result.stderr.trim().slice(0, 200) || `gh exited with ${result.code}`;
		const listed: unknown = JSON.parse(result.stdout || "[]");
		if (!Array.isArray(listed)) return "gh answered something other than a list";
		return listed.filter((pull): pull is MergedPullRequest => isObject(pull) && typeof pull.number === "number" && typeof pull.headRefOid === "string");
	} catch (err) {
		return errorText(err);
	}
}

/** What a run prints: one count line, then each branch deleted, kept, and failed, with why. */
export function reportText(repo: string, report: PruneReport, apply: boolean): string {
	const verb = apply ? "Deleted" : "Would delete";
	const section = (title: string, verdicts: readonly BranchVerdict[]): string[] =>
		verdicts.length === 0 ? [] : [`${title}:`, ...verdicts.map(({ branch, why }) => `  ${branch}: ${why}`)];
	return [
		`${repo} against ${report.trunk}: ${verb.toLowerCase()} ${report.deleted.length}, kept ${report.kept.length}${report.failed.length > 0 ? `, failed ${report.failed.length}` : ""}.`,
		...section("Failed", report.failed),
		...section("Kept", report.kept),
		...section(verb, report.deleted),
	].join("\n");
}

if (import.meta.main) {
	const apply = process.argv.includes("--apply");
	const repo = process.cwd();
	try {
		const report = await pruneBranches(repo, { apply, now: Date.now(), mergedPullRequests: head => ghMergedPullRequests(repo, head) });
		console.log(reportText(repo, report, apply));
		process.exit(report.failed.length > 0 ? 1 : 0);
	} catch (err) {
		console.error(`${repo}: ${errorText(err)}`);
		process.exit(1);
	}
}
