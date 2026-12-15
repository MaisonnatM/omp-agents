import { describe, expect, test } from "bun:test";
import { PULL_REQUEST_ACTIONS, pullRequestActions } from "./pull-request-actions";
import type { PullRequestSummary } from "./shared/github";

describe("pullRequestActions", () => {
	const pr = (fields: Partial<PullRequestSummary>): PullRequestSummary => ({
		owner: "acme",
		repo: "webapp",
		number: 1,
		title: "Add widgets",
		author: { login: "me", avatarUrl: null },
		reviewers: [],
		role: "author",
		state: "open",
		review: "review-required",
		checks: "passing",
		conflicts: false,
		additions: 0,
		deletions: 0,
		head: "me/widgets",
		base: "main",
		stackedOn: null,
		behind: false,
		unresolved: { count: 0, exact: true, bots: 0 },
		conversations: 0,
		viewerApproved: false,
		createdAt: 0,
		updatedAt: 1,
		...fields,
	});

	test("an own open PR offers each action whose problem it has, then babysitting and the thermonuclear review, in registry order", () => {
		const broken = { checks: "failing", conflicts: true, unresolved: { count: 2, exact: true, bots: 0 } } as const;
		expect(pullRequestActions(pr(broken))).toEqual(["fix-ci-and-conflicts", "fix-ci", "resolve-conflicts", "address-comments", "babysit", "thermonuclear-review"]);
		expect(pullRequestActions(pr({ checks: "failing" }))).toEqual(["fix-ci", "babysit", "thermonuclear-review"]);
		expect(pullRequestActions(pr({ conflicts: true }))).toEqual(["resolve-conflicts", "babysit", "thermonuclear-review"]);
		expect(pullRequestActions(pr({ ...broken, state: "merged" }))).toEqual([]);
	});

	test("an own draft offers ship, an own live PR babysitting until merged, never both", () => {
		expect(pullRequestActions(pr({}))).toEqual(["babysit", "thermonuclear-review"]);
		expect(pullRequestActions(pr({ state: "draft" }))).toEqual(["ship", "thermonuclear-review"]);
	});

	test("babysitting watches the PR until it is ready, and merges it", () => {
		const prompt = PULL_REQUEST_ACTIONS.babysit.prompt(pr({}));
		expect(prompt).toContain('watch_pull_request({url:"https://github.com/acme/webapp/pull/1", ready:true})');
		expect(prompt).toContain("gh pr merge 1 -R acme/webapp");
	});

	test("requested changes alone are enough to address comments", () => {
		expect(pullRequestActions(pr({ review: "changes-requested" }))).toEqual(["address-comments", "babysit", "thermonuclear-review"]);
	});

	test("a PR to review offers the reviews only, whatever its checks", () => {
		expect(pullRequestActions(pr({ role: "reviewer", checks: "failing" }))).toEqual(["review", "thermonuclear-review"]);
	});

	test("thermonuclear description updates use the checked CLI tool instead of a shell overwrite", () => {
		const prompt = PULL_REQUEST_ACTIONS["thermonuclear-review"].prompt(pr({}));
		expect(prompt).toContain('pr_description({repo:"acme/webapp",pr:1,change:{kind:"read"}})');
		expect(prompt).toContain('kind:"append"');
		expect(prompt).not.toContain("gh pr edit");
	});

	test("both rebase prompts carry the conflict steps: list the stop's files, take a side past post-checkout hooks, continue without an editor", () => {
		for (const id of ["resolve-conflicts", "fix-ci-and-conflicts"] as const) {
			const prompt = PULL_REQUEST_ACTIONS[id].prompt(pr({ conflicts: true }));
			expect(prompt).toContain("git diff --name-only --diff-filter=U");
			expect(prompt).toContain("git -c core.hooksPath=/dev/null checkout --theirs -- <file>");
			expect(prompt).toContain("GIT_EDITOR=true git rebase --continue");
		}
	});

	test("a draft's repair prompts ask for no ship_stage call, an open PR's record each kind of work", () => {
		const broken = { checks: "failing", conflicts: true, unresolved: { count: 2, exact: true, bots: 0 } } as const;
		for (const id of ["fix-ci-and-conflicts", "fix-ci", "resolve-conflicts", "address-comments"] as const) {
			expect(PULL_REQUEST_ACTIONS[id].prompt(pr({ ...broken, state: "draft" }))).not.toContain("ship_stage(");
			expect(PULL_REQUEST_ACTIONS[id].prompt(pr(broken))).toContain('ship_stage({repo:"acme/webapp", pr:1, stage:');
		}
	});
});
