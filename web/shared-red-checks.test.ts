import { describe, expect, test } from "bun:test";
import { PULL_REQUEST_ACTIONS } from "../src/pull-request-actions";
import type { PullRequestSummary, RepoPullRequests } from "../src/shared/github";
import { moveOf } from "../src/shared/moves";
import { onlySharedFailures } from "../src/shared/red-on-main";
import { fixCiReason, sharedChecksInList, sharedChecksOf, sharedRedChecks } from "./shared-red-checks";

const pr = (number: number, fields: Partial<PullRequestSummary> = {}): PullRequestSummary => ({
	owner: "acme",
	repo: "webapp",
	number,
	title: `PR ${number}`,
	author: { login: "me", avatarUrl: null },
	reviewers: [],
	role: "author",
	state: "open",
	review: "review-required",
	checks: "failing",
	conflicts: false,
	additions: 0,
	deletions: 0,
	head: `me/branch-${number}`,
	base: "main",
	stackedOn: null,
	behind: false,
	unresolved: { count: 0, exact: true, bots: 0 },
	conversations: 0,
	viewerApproved: false,
	createdAt: 0,
	updatedAt: number,
	...fields,
});

const repo = (pullRequests: PullRequestSummary[], name = "webapp"): RepoPullRequests => ({ owner: "acme", repo: name, cwds: [`/code/${name}`], pullRequests }) as RepoPullRequests;

describe("sharedRedChecks", () => {
	test("finds a check red on three open pull requests of a repository, not one red on two", () => {
		const repos = [repo([pr(1, { failingChecks: ["e2e", "lint"] }), pr(2, { failingChecks: ["e2e"] }), pr(3, { failingChecks: ["e2e", "lint"] }), pr(4, { checks: "passing" })])];
		const shared = sharedRedChecks(repos);
		expect(shared.map(red => [red.checks, red.base, red.pullRequests.map(({ number }) => number)])).toEqual([[["e2e"], "main", [1, 2, 3]]]);
	});

	test("checks red on exactly the same pull requests share one entry", () => {
		const three = [1, 2, 3].map(number => pr(number, { failingChecks: ["e2e", "ci-pass", ...(number === 3 ? ["lint"] : [])] }));
		expect(sharedRedChecks([repo(three)]).map(red => red.checks)).toEqual([["ci-pass", "e2e"]]);
		expect(sharedRedChecks([repo([...three, pr(4, { failingChecks: ["ci-pass"] })])]).map(red => red.checks)).toEqual([["ci-pass"], ["e2e"]]);
	});

	test("leaves out merged and stacked pull requests, and counts each repository on its own", () => {
		const repos = [
			repo([pr(1, { failingChecks: ["e2e"] }), pr(2, { failingChecks: ["e2e"] }), pr(3, { failingChecks: ["e2e"], state: "merged" }), pr(4, { failingChecks: ["e2e"], stackedOn: "me/branch-1", base: "me/branch-1" })]),
			repo([pr(5, { repo: "api", failingChecks: ["e2e"] })], "api"),
		];
		expect(sharedRedChecks(repos)).toEqual([]);
	});

	test("lowers its threshold on demand", () => {
		expect(sharedRedChecks([repo([pr(1, { failingChecks: ["e2e"] })])], 1).map(red => red.checks)).toEqual([["e2e"]]);
	});
});

describe("a pull request's shared checks", () => {
	const shared = sharedRedChecks([repo([1, 2, 3].map(number => pr(number, { failingChecks: ["e2e"] })))]);

	test("sets apart its own failures, stacked pull requests too", () => {
		const stacked = pr(9, { failingChecks: ["e2e", "lint"], stackedOn: "me/branch-1" });
		const mine = sharedChecksOf(shared, stacked);
		expect(mine).toEqual([{ name: "e2e", pullRequests: 3 }]);
		expect(onlySharedFailures(mine, stacked)).toBe(false);
		expect(fixCiReason(stacked, mine)).toBe("failing: lint · red on its base: e2e");
		expect(moveOf(stacked, null, mine)).toBe("fix-ci");
	});

	test("one failing only shared checks waits on main, not on you", () => {
		const target = pr(2, { failingChecks: ["e2e"] });
		expect(moveOf(target, null, sharedChecksOf(shared, target))).toBe("red-on-main");
		expect(moveOf(target, null)).toBe("fix-ci");
		expect(moveOf({ ...target, conflicts: true }, null, sharedChecksOf(shared, target))).toBe("rebase");
	});

	test("the details, the Inbox and the notifications read the same shared checks from the list", () => {
		const list = { repos: [repo([1, 2, 3].map(number => pr(number, { failingChecks: ["e2e"] })))] } as Parameters<typeof sharedChecksInList>[0];
		expect(sharedChecksInList(list, pr(2, { failingChecks: ["e2e", "lint"] }))).toEqual([{ name: "e2e", pullRequests: 3 }]);
	});

	test("Fix CI's prompt names the shared check and leaves it alone", () => {
		const target = pr(2, { failingChecks: ["e2e"] });
		const mine = sharedChecksOf(shared, target);
		expect(onlySharedFailures(mine, target)).toBe(true);
		const prompt = PULL_REQUEST_ACTIONS["fix-ci"].prompt(target, mine);
		expect(prompt).toContain("Leave this check alone: `e2e` (red on 3 open PRs)");
		expect(prompt).toContain("change no code");
		expect(PULL_REQUEST_ACTIONS["fix-ci"].prompt(target)).not.toContain("Leave");
	});

	test("a check red elsewhere does not mark another repository's pull request", () => {
		expect(sharedChecksOf(shared, pr(7, { repo: "api", failingChecks: ["e2e"] }))).toEqual([]);
	});
});
