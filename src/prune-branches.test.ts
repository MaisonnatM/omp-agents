import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type MergedPullRequest, pruneBranches } from "./prune-branches";

const DAY_MS = 86_400_000;
const IDENTITY = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): string {
	const result = Bun.spawnSync(["git", "-C", cwd, ...args], { env: { ...process.env, ...IDENTITY } });
	if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr.toString()}`);
	return result.stdout.toString().trim();
}

function commit(repo: string, file: string, text: string): string {
	writeFileSync(join(repo, file), text);
	git(repo, "add", file);
	git(repo, "commit", "-qm", `${file}: ${text}`);
	return git(repo, "rev-parse", "HEAD");
}

/** A clone of a new origin whose `main` holds one commit. */
function setUp(): { root: string; repo: string } {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "omp-agents-prune-")));
	dirs.push(root);
	git(root, "init", "-q", "--bare", "origin.git");
	git(root, "clone", "-q", join(root, "origin.git"), "repo");
	const repo = join(root, "repo");
	git(repo, "symbolic-ref", "HEAD", "refs/heads/main");
	commit(repo, "base.txt", "base");
	git(repo, "push", "-q", "-u", "origin", "main");
	return { root, repo };
}

/** Dates the reflogs of `branches` two days back, so only a branch left out counts as changed in the last day. */
function age(repo: string, ...branches: string[]): void {
	const old = (Date.now() - 2 * DAY_MS) / 1000;
	for (const branch of branches) utimesSync(join(repo, ".git", "logs", "refs", "heads", branch), old, old);
}

const branchesOf = (repo: string): string[] => git(repo, "for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads").split("\n");

test("deletes each branch whose work is on origin's main, pushed or not, and keeps unmerged work, a worktree's branch, a fresh branch, and main", async () => {
	const { root, repo } = setUp();
	// Landed by a local merge, as `land` does, while its upstream stays on origin.
	git(repo, "switch", "-qc", "landed");
	commit(repo, "landed.txt", "1");
	git(repo, "push", "-q", "-u", "origin", "landed");
	git(repo, "switch", "-q", "main");
	git(repo, "merge", "-q", "--no-ff", "-m", "Land landed", "landed");
	// Never pushed, its commit picked onto main under another id.
	git(repo, "switch", "-qc", "picked");
	const picked = commit(repo, "picked.txt", "1");
	git(repo, "switch", "-q", "main");
	commit(repo, "between.txt", "1");
	git(repo, "cherry-pick", picked);
	git(repo, "push", "-q", "origin", "main");
	git(repo, "switch", "-qc", "work");
	commit(repo, "work.txt", "1");
	git(repo, "switch", "-q", "main");
	git(repo, "branch", "held", "main");
	git(repo, "worktree", "add", "-q", join(root, "held"), "held");
	git(repo, "branch", "fresh", "main");
	age(repo, "landed", "picked", "work", "held");
	const asked: string[] = [];

	const report = await pruneBranches(repo, { apply: true, now: Date.now(), mergedPullRequests: async head => (asked.push(head), []) });

	expect(report.trunk).toBe("origin/main");
	expect(report.deleted).toEqual([
		{ branch: "landed", why: "its tip is on origin/main" },
		{ branch: "picked", why: "each of its commits is on origin/main" },
	]);
	expect(report.kept).toEqual([
		{ branch: "fresh", why: "changed in the last day" },
		{ branch: "held", why: "checked out in a worktree" },
		{ branch: "work", why: "commits not on origin/main, and no merged pull request" },
	]);
	expect(report.failed).toEqual([]);
	expect(asked).toEqual(["work"]);
	expect(branchesOf(repo)).toEqual(["fresh", "held", "main", "work"]);
	expect(Bun.spawnSync(["git", "-C", repo, "config", "--get", "branch.landed.remote"]).exitCode).toBe(1);
});

test("a squash-merged branch goes when its merged pull request, found by its upstream's name, holds its tip, and stays with a commit beyond it", async () => {
	const { repo } = setUp();
	git(repo, "switch", "-qc", "squashed");
	commit(repo, "one.txt", "1");
	const squashedTip = commit(repo, "two.txt", "2");
	git(repo, "push", "-q", "-u", "origin", "squashed:feature/squashed");
	git(repo, "switch", "-q", "main");
	git(repo, "merge", "-q", "--squash", "squashed");
	git(repo, "commit", "-qm", "Squash");
	git(repo, "switch", "-qc", "extra");
	const reviewed = commit(repo, "three.txt", "3");
	commit(repo, "four.txt", "4");
	git(repo, "switch", "-q", "main");
	git(repo, "merge", "-q", "--squash", reviewed);
	git(repo, "commit", "-qm", "Squash reviewed");
	git(repo, "push", "-q", "origin", "main");
	age(repo, "squashed", "extra");
	const pulls: Record<string, MergedPullRequest[]> = {
		"feature/squashed": [{ number: 7, headRefOid: squashedTip }],
		extra: [{ number: 8, headRefOid: reviewed }],
	};

	const report = await pruneBranches(repo, { apply: true, now: Date.now(), mergedPullRequests: async head => pulls[head] ?? [] });

	expect(report.deleted).toEqual([{ branch: "squashed", why: "pull request #7 merged it" }]);
	expect(report.kept).toEqual([{ branch: "extra", why: "commits beyond merged pull request #8" }]);
	expect(branchesOf(repo)).toEqual(["extra", "main"]);
});

test("a dry run lists what it would delete and deletes nothing, and a GitHub error keeps the branch", async () => {
	const { repo } = setUp();
	git(repo, "branch", "merged", "main");
	git(repo, "switch", "-qc", "unknown");
	commit(repo, "unknown.txt", "1");
	git(repo, "switch", "-q", "main");
	age(repo, "merged", "unknown");

	const report = await pruneBranches(repo, { apply: false, now: Date.now(), mergedPullRequests: async () => "HTTP 403: rate limited" });

	expect(report.deleted).toEqual([{ branch: "merged", why: "its tip is on origin/main" }]);
	expect(report.kept).toEqual([{ branch: "unknown", why: "GitHub could not list its pull requests: HTTP 403: rate limited" }]);
	expect(branchesOf(repo)).toEqual(["main", "merged", "unknown"]);
});
