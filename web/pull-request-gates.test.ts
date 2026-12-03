import { describe, expect, test } from "bun:test";
import type { Person, PullRequestCheck, PullRequestComment, PullRequestDetail, PullRequestThread, Reviewer, StackedPullRequest } from "../src/shared/github";
import { type Gate, type GateKind, gatesOf, stackBelow, verdictOf } from "./pull-request-gates";

const ann: Person = { login: "ann", avatarUrl: null };
const bob: Person = { login: "bob", avatarUrl: null };

const detail = (fields: Partial<PullRequestDetail> = {}): PullRequestDetail => ({
	owner: "acme",
	repo: "webapp",
	number: 7,
	title: "PR 7",
	body: "",
	author: ann,
	reviewers: [{ ...bob, state: "approved" }],
	state: "open",
	review: "approved",
	head: "ann/branch-7",
	base: "main",
	conflicts: false,
	additions: 0,
	deletions: 0,
	changedFiles: 0,
	source: null,
	files: [],
	checks: "passing",
	checkRuns: [check("lint", "passing"), check("test", "passing")],
	unresolved: { count: 0, exact: true, bots: 0 },
	threads: [],
	conversation: [],
	createdAt: 0,
	updatedAt: 0,
	mergedAt: null,
	closedAt: null,
	labels: [],
	commits: [],
	headOid: "",
	mergeMethods: ["squash"],
	mergeState: "clean",
	behindBy: 0,
	canComment: true,
	byViewer: true,
	viewerApproved: false,
	...fields,
});

function check(name: string, state: PullRequestCheck["state"]): PullRequestCheck {
	return { name, state, url: null };
}

const comment = (author: Person): PullRequestComment => ({ author, body: "Why?", at: 0, url: null, reactions: [] });

const thread = (id: string, comments: PullRequestComment[], resolved = false): PullRequestThread => ({
	id,
	path: "src/app.ts",
	line: 7,
	resolved,
	outdated: false,
	dismissed: false,
	can: { reply: true, resolve: true, unresolve: true },
	commentCount: comments.length,
	comments,
});

const stacked = (number: number): StackedPullRequest => ({ owner: "acme", repo: "webapp", number, title: `PR ${number}`, author: ann, state: "open", checks: "passing", head: `b${number}`, base: "main", updatedAt: 0 });

const gate = (gates: Gate[], kind: GateKind): Gate => {
	const found = gates.find(each => each.kind === kind);
	if (!found) throw new Error(`no ${kind} gate`);
	return found;
};

describe("gatesOf", () => {
	test("a pull request that meets every requirement passes every gate, in the order a person clears them", () => {
		const gates = gatesOf(detail(), { files: [{ path: "a.ts", viewed: true }] });
		expect(gates.map(each => [each.kind, each.passed])).toEqual([
			["draft", true],
			["reviews", true],
			["checks", true],
			["conversations", true],
			["branch", true],
			["files", true],
		]);
	});

	test("a draft fails the Draft gate", () => {
		expect(gate(gatesOf(detail({ state: "draft" })), "draft").passed).toBe(false);
	});

	test("Reviews fails while changes are requested or a review is required, and names each reviewer once by login", () => {
		const reviewers: Reviewer[] = [
			{ ...bob, state: "changes-requested" },
			{ login: "cy", avatarUrl: null, state: "requested" },
		];
		const failing = gate(gatesOf(detail({ review: "changes-requested", reviewers })), "reviews");
		expect(failing.passed).toBe(false);
		expect(failing.summary).toBe("Changes requested by bob · Waiting on cy");
		const required = gate(gatesOf(detail({ review: "review-required", reviewers: [] })), "reviews");
		expect(required).toMatchObject({ passed: false, summary: "Nobody asked to review yet" });
		expect(gate(gatesOf(detail({ review: "none", reviewers: [] })), "reviews").passed).toBe(true);
	});

	test("Checks counts failing runs first, then running ones", () => {
		const failing = gate(gatesOf(detail({ checkRuns: [check("lint", "failing"), check("test", "pending"), check("e2e", "passing")] })), "checks");
		expect(failing).toMatchObject({ passed: false, summary: "1 of 3 checks failing" });
		const running = gate(gatesOf(detail({ checkRuns: [check("test", "pending"), check("e2e", "passing")] })), "checks");
		expect(running).toMatchObject({ passed: false, summary: "1 of 2 checks running" });
		expect(gate(gatesOf(detail()), "checks").summary).toBe("All 2 checks passed");
	});

	test("Conversations fails on an open thread and marks the ones whose last comment answers you on your own pull request", () => {
		const threads = [thread("t1", [comment(ann), comment(bob)]), thread("t2", [comment(bob), comment(ann)]), thread("t3", [comment(bob)], true)];
		const open = gate(gatesOf(detail({ threads, unresolved: { count: 2, exact: true, bots: 0 } })), "conversations");
		expect(open.passed).toBe(false);
		expect(open.summary).toBe("2 open threads, 1 waiting on you");
		expect(open.kind === "conversations" && [...open.waitingOnYou]).toEqual(["t1"]);
		const theirs = gate(gatesOf(detail({ threads, byViewer: false, unresolved: { count: 2, exact: true, bots: 0 } })), "conversations");
		expect(theirs.summary).toBe("2 open threads");
		const resolved = gate(gatesOf(detail({ threads: [thread("t3", [comment(bob)], true)] })), "conversations");
		expect(resolved).toMatchObject({ passed: true, summary: "1 thread resolved" });
	});

	test("Conversations fails while GitHub listed too few threads to tell", () => {
		expect(gate(gatesOf(detail({ unresolved: { count: 0, exact: false, bots: 0 } })), "conversations").passed).toBe(false);
	});

	test("Branch fails on a conflict, a base ahead of it, or a stack below it", () => {
		expect(gate(gatesOf(detail({ conflicts: true })), "branch")).toMatchObject({ passed: false, summary: "Conflicts with main" });
		expect(gate(gatesOf(detail({ mergeState: "behind", behindBy: 3 })), "branch")).toMatchObject({ passed: false, summary: "3 commits behind main" });
		expect(gate(gatesOf(detail(), { below: stacked(6) }), "branch")).toMatchObject({ passed: false, summary: "Stacked on #6, which merges first" });
		expect(gate(gatesOf(detail()), "branch")).toMatchObject({ passed: true, summary: "Up to date with main" });
	});

	test("Files fails while a file is not viewed, and is left out until the files are read", () => {
		const files = gate(gatesOf(detail(), { files: [{ path: "a.ts", viewed: true }, { path: "b.ts", viewed: false }] }), "files");
		expect(files).toMatchObject({ passed: false, summary: "1 of 2 files viewed" });
		expect(gatesOf(detail()).some(each => each.kind === "files")).toBe(false);
	});
});

describe("stackBelow", () => {
	test("is the pull request under it in the stack, top first, and none for the bottom one", () => {
		const stack = [stacked(8), stacked(7), stacked(6)];
		expect(stackBelow(detail(), stack)?.number).toBe(6);
		expect(stackBelow({ owner: "acme", repo: "webapp", number: 6 }, stack)).toBeNull();
	});
});

describe("verdictOf", () => {
	test("says what clears each failing gate, in order", () => {
		const gates = gatesOf(detail({ state: "draft", checkRuns: [check("lint", "failing")], conflicts: true }), { files: [{ path: "a.ts", viewed: false }] });
		expect(verdictOf(gates)).toEqual({ left: 4, line: "Mark it ready for review, fix 1 failing check, resolve the conflicts and view 1 more file." });
	});

	test("names who a review waits on", () => {
		expect(verdictOf(gatesOf(detail({ review: "review-required", reviewers: [{ ...bob, state: "requested" }] }))).line).toBe("Get bob's approval.");
	});

	test("on a ready pull request, says nothing any gate's summary says", () => {
		const gates = gatesOf(detail());
		const verdict = verdictOf(gates);
		expect(verdict.left).toBe(0);
		for (const each of gates) expect(verdict.line).not.toContain(each.summary);
	});
});
