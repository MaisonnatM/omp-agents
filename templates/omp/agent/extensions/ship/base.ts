/** Finds the commit ship compares a branch with: where it left the base of its PR, the open PR it is stacked on, or the default branch. */

type Exec = (command: string, args: string[], options: { cwd: string }) => Promise<{ code: number; stdout: string }>;

/** An open PR, as `gh pr list` names it. */
export interface OpenPr {
	number: number;
	headRefName: string;
	baseRefName: string;
	isCrossRepository: boolean;
}

type ListedPr = OpenPr & { headRefOid: string };

const FIELDS = "number,headRefName,headRefOid,baseRefName,isCrossRepository";

/** The refs a branch's base may be found at, in order: its PR's base branch first, so a stacked PR is checked against its parent branch, then the default branch. */
export function baseRefs(prBase: string | undefined): string[] {
	const defaults = ["origin/HEAD", "origin/main", "origin/master", "main", "master"];
	return prBase ? [`origin/${prBase}`, prBase, ...defaults] : defaults;
}

/**
 * The commit where the branch checked out in `cwd` left its base, abbreviated: the base branch of its PR, else the branch of the open PR it is stacked on, else the default
 * branch. `undefined` when the checkout has no default branch. `ownPr` is the number of the branch's PR when the caller knows it.
 */
export async function comparisonBase(exec: Exec, cwd: string, ownPr: number | undefined): Promise<string | undefined> {
	const [branch] = await git(exec, cwd, "branch", "--show-current");
	const own = await ownPullRequest(exec, cwd, branch, ownPr);
	for (const ref of baseRefs(own?.baseRefName)) {
		const [base] = await git(exec, cwd, "merge-base", "HEAD", ref);
		if (base) return ((!own && branch && (await stackedOn(exec, cwd, branch, ref, base))) || base).slice(0, 12);
	}
	return undefined;
}

/**
 * The PR of `branch`: `ownPr` when known, which may come from another branch name or be one of several from this one. For a branch that tracks its parent, as
 * `git worktree add -b` from a remote branch leaves it, a bare `gh pr view` answers with the parent's PR, so only one from `branch` counts.
 */
async function ownPullRequest(exec: Exec, cwd: string, branch: string | undefined, ownPr: number | undefined): Promise<OpenPr | undefined> {
	const view = async (...selector: string[]) => [await ghJson(exec, cwd, "pr", "view", ...selector, "--json", FIELDS)].find(isListedPr);
	const named = ownPr === undefined ? undefined : await view(String(ownPr));
	if (named) return named;
	const tracked = await view();
	return !tracked || !branch || tracked.headRefName === branch ? tracked : view(branch);
}

/** The commit where `branch`, which has no PR of its own and left the default branch `trunk` at `base`, left the open PR's branch it is stacked on, or `undefined` when it is stacked on none. */
async function stackedOn(exec: Exec, cwd: string, branch: string, trunk: string, base: string): Promise<string | undefined> {
	const commits = await git(exec, cwd, "rev-list", "--topo-order", "--reverse", `${base}..HEAD`);
	if (commits.length < 2) return undefined;
	// A parent's branch holds the oldest commit, so a branch that shares it with no other one asks GitHub nothing.
	const sharing = (await git(exec, cwd, "for-each-ref", "--contains", commits[0]!, "--format=%(refname:lstrip=3)", "refs/remotes/origin")).filter(name => name !== branch);
	if (sharing.length === 0) return undefined;
	// `origin/HEAD` resolves to the default branch it points at.
	const [trunkRef = trunk] = await git(exec, cwd, "rev-parse", "--symbolic-full-name", trunk);
	const listed = await ghJson(exec, cwd, "pr", "list", "--state", "open", "--json", FIELDS, "--limit", "500");
	if (!Array.isArray(listed)) return undefined;
	return stackBase(commits, branch, trunkRef.replace(/^refs\/(remotes\/origin|heads)\//, ""), listed.filter(isListedPr), async pr => (sharing.includes(pr.headRefName) ? forkOf(exec, cwd, branch, pr) : undefined));
}

/**
 * The newest of `commits`, the ones `branch` has past the default branch `trunk`, oldest first, where it left the branch of an open PR of `prs`, as `forkOf` finds it, or
 * `undefined` when it is stacked on none. A PR counts only when open PRs lead from it down to `trunk` without passing `branch`, since each file under `branch` then gets a
 * review of its own in one of them. One holding all of `commits` sits on top of `branch`, so it never hides its own files.
 */
export async function stackBase<P extends OpenPr>(commits: string[], branch: string, trunk: string, prs: P[], forkOf: (pr: P) => Promise<string | undefined>): Promise<string | undefined> {
	const candidates = prs.filter(pr => !pr.isCrossRepository && pr.headRefName !== branch);
	const reviewed = new Set([trunk]);
	// A Set also visits what the loop adds, so this reaches the PRs stacked on those PRs too.
	for (const base of reviewed) for (const pr of candidates) if (pr.baseRefName === base) reviewed.add(pr.headRefName);
	const forks = new Set(await Promise.all(candidates.filter(pr => reviewed.has(pr.baseRefName)).map(forkOf)));
	return commits.slice(0, -1).findLast(commit => forks.has(commit));
}

/**
 * The commit where `branch`, checked out in `cwd`, left `pr`'s branch: one `pr`'s branch still holds on GitHub, and either was pushed at or saw `branch` created at. For a PR
 * that itself left `branch`, then was pushed with commits of its own, the commit they share is neither, and a parent rewritten since may no longer hold it.
 */
async function forkOf(exec: Exec, cwd: string, branch: string, pr: ListedPr): Promise<string | undefined> {
	const ref = `refs/remotes/origin/${pr.headRefName}`;
	const isCurrent = async () => (await git(exec, cwd, "rev-parse", "--verify", "--quiet", ref))[0] === pr.headRefOid;
	if (!(await isCurrent())) {
		await git(exec, cwd, "fetch", "--quiet", "--no-write-fetch-head", "origin", `+refs/heads/${pr.headRefName}:${ref}`);
		if (!(await isCurrent())) return undefined;
	}
	const [shared] = await git(exec, cwd, "merge-base", "HEAD", ref);
	const [pushed] = await git(exec, cwd, "merge-base", "--fork-point", ref, "HEAD");
	if (shared === pushed) return shared;
	const [created, why] = (await git(exec, cwd, "reflog", "show", "--format=%H%x09%gs", `refs/heads/${branch}`)).at(-1)?.split("\t") ?? [];
	return shared === created && why?.startsWith("branch: Created from") ? shared : undefined;
}

/** The lines `git args` prints in `cwd`, none when it fails. */
async function git(exec: Exec, cwd: string, ...args: string[]): Promise<string[]> {
	const r = await exec("git", args, { cwd });
	return r.code === 0 ? r.stdout.split("\n").map(line => line.trim()).filter(Boolean) : [];
}

/** The JSON `gh args` prints in `cwd`, or `undefined` when it fails or prints none. */
async function ghJson(exec: Exec, cwd: string, ...args: string[]): Promise<unknown> {
	const r = await exec("gh", args, { cwd });
	if (r.code !== 0) return undefined;
	try {
		return JSON.parse(r.stdout);
	} catch {
		return undefined;
	}
}

function isListedPr(value: unknown): value is ListedPr {
	if (typeof value !== "object" || value === null) return false;
	const pr = value as Record<string, unknown>;
	return typeof pr.number === "number" && typeof pr.headRefName === "string" && typeof pr.headRefOid === "string" && typeof pr.baseRefName === "string" && typeof pr.isCrossRepository === "boolean";
}
