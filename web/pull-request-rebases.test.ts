import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import type { ReactNode } from "react";
import type { PullRequestRebase, PullRequestSummary, RebasedPullRequest, RebaseStep } from "../src/shared/github";
import { toasts } from "./components/toaster";
import { type RebaseHooks, type RebaseJob, rebasePullRequest, rebasePullRequests, rebaseStack } from "./pull-request-rebases";

const pr = (number: number, stackedOn: number | null = null): PullRequestSummary => ({
	owner: "acme",
	repo: "webapp",
	number,
	title: `PR ${number}`,
	author: { login: "me", avatarUrl: null },
	reviewers: [],
	role: "author",
	state: "open",
	review: "review-required",
	checks: "passing",
	conflicts: false,
	additions: 0,
	deletions: 0,
	head: `me/branch-${number}`,
	base: stackedOn === null ? "main" : `me/branch-${stackedOn}`,
	stackedOn: stackedOn === null ? null : `me/branch-${stackedOn}`,
	behind: true,
	unresolved: { count: 0, exact: true, bots: 0 },
	conversations: 0,
	viewerApproved: false,
	createdAt: 0,
	updatedAt: number,
});

const job = (number: number, stackedOn: number | null = null): RebaseJob => ({ pr: pr(number, stackedOn), cwd: "/work/webapp" });

const reply = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** The server's streamed answer, a line for each step and then the last one, cut every 7 bytes as a network may cut it. */
function streamed(steps: RebaseStep[], last: { done: RebasedPullRequest } | { error: string }): Response {
	const bytes = new TextEncoder().encode([...steps.map(step => ({ step })), last].map(line => `${JSON.stringify(line)}\n`).join(""));
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			for (let at = 0; at < bytes.length; at += 7) controller.enqueue(bytes.slice(at, at + 7));
			controller.close();
		},
	});
	return new Response(body, { headers: { "content-type": "application/x-ndjson" } });
}

/** The server's answer to each pull request number; a promise holds the queue on that rebase until it resolves. */
let answers: Record<number, Response | Promise<Response>>;
let requested: PullRequestRebase[];
/** A toast as the queue left it. */
interface Shown {
	type?: string;
	title?: ReactNode;
	description?: ReactNode;
}

/** Each toast as it reads now, by id, in the order they opened. */
let shown: Map<string, Shown>;
/** Stops recording what the toasts say. */
let stopShowing = (): void => {};
/** What each toast said, by id, every time it changed. */
let said: Map<string, string[]>;
/** Each toast's type, by id, every time it changed: `loading` while it shows a spinner. */
let typed: Map<string, (string | undefined)[]>;

function show(id: string, change: Shown): void {
	const toast = { ...shown.get(id), ...change };
	shown.set(id, toast);
	const words = [toast.title, toast.description].filter(Boolean).join(": ");
	const before = said.get(id) ?? [];
	if (before.at(-1) !== words) said.set(id, [...before, words]);
	const types = typed.get(id) ?? [];
	if (types.length === 0 || types.at(-1) !== toast.type) typed.set(id, [...types, toast.type]);
}

beforeEach(() => {
	requested = [];
	shown = new Map();
	said = new Map();
	typed = new Map();
	spyOn(globalThis, "fetch").mockImplementation((async (_url: string, init: RequestInit) => {
		const body = JSON.parse(String(init.body)) as PullRequestRebase;
		requested.push(body);
		return answers[body.number]!;
	}) as typeof fetch);
	stopShowing = toasts.subscribe(() => {
		for (const { id, type, title, description } of toasts.toasts()) show(id, { type, title, description });
	});
});

afterEach(() => {
	stopShowing();
	toasts.dismiss();
	mock.restore();
});

/** Runs `queue` and resolves once the run reads the list again, with the jobs handed to **Resolve conflicts**. */
function settled(queue: (hooks: RebaseHooks) => void): Promise<RebaseJob[]> {
	const resolved: RebaseJob[] = [];
	const { promise, resolve } = Promise.withResolvers<RebaseJob[]>();
	queue({ resolve: job => resolved.push(job), refresh: () => resolve(resolved) });
	return promise;
}

const rebased = (branch: string, kind: RebasedPullRequest["kind"] = "rebased", files = ["a.ts", "b.ts"]): RebasedPullRequest =>
	kind === "conflict" ? { kind, branch, onto: "main", files } : { kind, branch, onto: "main" };

describe("rebasePullRequest", () => {
	test("says each step the server starts in its loading toast, then turns that toast into how it ended", async () => {
		answers = { 1: streamed(["waiting", "fetching", "rebasing", "pushing"], { done: rebased("me/branch-1") }) };
		await settled(hooks => rebasePullRequest(job(1), hooks));
		expect([...said.values()]).toEqual([
			[
				"Rebasing me/branch-1 on main: Reading the pull request",
				"Rebasing me/branch-1 on main: Waiting for another rebase in this repository",
				"Rebasing me/branch-1 on main: Fetching main and me/branch-1",
				"Rebasing me/branch-1 on main: Rebasing onto main",
				"Rebasing me/branch-1 on main: Pushing through the pre-push checks",
				"Rebased me/branch-1 on main",
			],
		]);
		expect([...typed.values()]).toEqual([["loading", "default"]]);
	});

	test("ends after fetching when the branch already has its base", async () => {
		answers = { 1: streamed(["fetching"], { done: rebased("me/branch-1", "current") }) };
		await settled(hooks => rebasePullRequest(job(1), hooks));
		expect([...said.values()]).toEqual([
			["Rebasing me/branch-1 on main: Reading the pull request", "Rebasing me/branch-1 on main: Fetching main and me/branch-1", "me/branch-1 already has main"],
		]);
	});

	test("turns its loading toast into the server's reason for a refusal", async () => {
		answers = { 1: reply(409, { error: "The worktree has uncommitted changes." }) };
		expect(await settled(hooks => rebasePullRequest(job(1), hooks))).toEqual([]);
		expect([...said.values()]).toEqual([["Rebasing me/branch-1 on main: Reading the pull request", "Could not rebase me/branch-1: The worktree has uncommitted changes."]]);
		expect([...typed.values()]).toEqual([["loading", "default"]]);
	});

	test("turns its loading toast into why a step failed", async () => {
		answers = { 1: streamed(["fetching", "rebasing", "pushing"], { error: "2 tests failed" }) };
		await settled(hooks => rebasePullRequest(job(1), hooks));
		expect([...said.values()].map(words => words.slice(-2))).toEqual([["Rebasing me/branch-1 on main: Pushing through the pre-push checks", "Could not rebase me/branch-1: 2 tests failed"]]);
	});

	test("names the first conflicting files and counts the rest", async () => {
		answers = { 1: streamed(["fetching", "rebasing"], { done: rebased("me/branch-1", "conflict", ["a.ts", "b.ts", "c.ts", "d.ts", "e.ts"]) }) };
		await settled(hooks => rebasePullRequest(job(1), hooks));
		expect([...said.values()].map(words => words.at(-1))).toEqual(["me/branch-1 conflicts with main: 5 files conflict: a.ts, b.ts, c.ts, and 2 more. A Resolve conflicts session takes over."]);
	});
});

describe("rebasePullRequests", () => {
	test("counts the run in one toast with each branch's step, hands a conflict to Resolve conflicts, skips the stack above it, and sums the run up", async () => {
		answers = {
			1: streamed(["fetching", "rebasing"], { done: rebased("me/branch-1", "conflict") }),
			4: streamed(["fetching"], { done: rebased("me/branch-4", "current") }),
			5: streamed(["fetching", "rebasing", "pushing"], { done: rebased("me/branch-5") }),
		};
		const resolved = await settled(hooks => rebasePullRequests([job(1), job(4), job(2, 1), job(3, 2), job(5)], hooks));
		expect(resolved).toEqual([job(1)]);
		expect(requested.map(({ number }) => number)).toEqual([1, 4, 5]);
		expect([...said.values()]).toEqual([
			[
				"Rebasing 1 of 5 pull requests: me/branch-1: Reading the pull request",
				"Rebasing 1 of 5 pull requests: me/branch-1: Fetching main and me/branch-1",
				"Rebasing 1 of 5 pull requests: me/branch-1: Rebasing onto main",
				"Rebasing 2 of 5 pull requests: me/branch-4: Reading the pull request",
				"Rebasing 2 of 5 pull requests: me/branch-4: Fetching main and me/branch-4",
				"Rebasing 5 of 5 pull requests: me/branch-5: Reading the pull request",
				"Rebasing 5 of 5 pull requests: me/branch-5: Fetching main and me/branch-5",
				"Rebasing 5 of 5 pull requests: me/branch-5: Rebasing onto main",
				"Rebasing 5 of 5 pull requests: me/branch-5: Pushing through the pre-push checks",
				"Rebased 1 of 5 pull requests: 1 already had its base, 1 stopped at a conflict, and 2 skipped, stacked on one that stopped.",
			],
			["me/branch-1 conflicts with main: 2 files conflict: a.ts and b.ts. A Resolve conflicts session takes over."],
		]);
		expect([...typed.values()]).toEqual([["loading", "default"], ["default"]]);
	});

	test("rebases what sits on a pull request once it is pushed", async () => {
		answers = { 1: streamed(["fetching", "rebasing", "pushing"], { done: rebased("me/branch-1") }), 2: streamed(["fetching", "rebasing", "pushing"], { done: rebased("me/branch-2") }) };
		await settled(hooks => rebasePullRequests([job(1), job(2, 1)], hooks));
		expect(requested.map(({ number }) => number)).toEqual([1, 2]);
		expect([...said.values()].map(words => words.at(-1))).toEqual(["Rebased 2 of 2 pull requests"]);
	});

	test("waits behind an earlier run, then skips a pull request stacked on one that run stopped at a conflict", async () => {
		answers = { 1: streamed(["fetching", "rebasing"], { done: rebased("me/branch-1", "conflict") }), 2: streamed(["fetching", "rebasing", "pushing"], { done: rebased("me/branch-2") }) };
		const single = settled(hooks => rebasePullRequest(job(1), hooks));
		const bulk = settled(hooks => rebasePullRequests([job(1), job(2, 1)], hooks));
		expect(await single).toEqual([job(1)]);
		await bulk;
		expect(requested.map(({ number }) => number)).toEqual([1]);
		expect([...said.values()]).toEqual([
			[
				"Rebasing me/branch-1 on main: Reading the pull request",
				"Rebasing me/branch-1 on main: Fetching main and me/branch-1",
				"Rebasing me/branch-1 on main: Rebasing onto main",
				"me/branch-1 conflicts with main: 2 files conflict: a.ts and b.ts. A Resolve conflicts session takes over.",
			],
			["Rebasing 1 of 1 pull request: Queued behind 1 rebase", "Rebased 0 of 1 pull request: 1 skipped, stacked on one that stopped."],
		]);

		await settled(hooks => rebasePullRequests([job(2, 1)], hooks));
		expect(requested.map(({ number }) => number)).toEqual([1, 2]);
	});

	test("rebases what sits on a pull request whose earlier rebase stopped, once it rebases again in the same busy queue", async () => {
		const held = Promise.withResolvers<Response>();
		answers = { 1: streamed(["fetching", "rebasing"], { done: rebased("me/branch-1", "conflict") }), 9: held.promise };
		const first = settled(hooks => rebasePullRequests([job(1), job(9)], hooks));
		while (!requested.some(({ number }) => number === 9)) await Bun.sleep(1);
		answers[1] = streamed(["fetching", "rebasing", "pushing"], { done: rebased("me/branch-1") });
		answers[2] = streamed(["fetching", "rebasing", "pushing"], { done: rebased("me/branch-2") });
		const second = settled(hooks => rebasePullRequests([job(1), job(2, 1)], hooks));
		held.resolve(streamed(["fetching"], { done: rebased("me/branch-9", "current") }));
		await Promise.all([first, second]);
		expect(requested.map(({ number }) => number)).toEqual([1, 9, 1, 2]);
	});

	test("a run whose list refresh throws leaves the queue running the next one", async () => {
		answers = { 1: streamed(["fetching"], { done: rebased("me/branch-1", "current") }), 2: streamed(["fetching"], { done: rebased("me/branch-2", "current") }) };
		const logged = spyOn(console, "error").mockImplementation(() => {});
		rebasePullRequest(job(1), { resolve: () => {}, refresh: () => { throw new Error("The list is gone."); } });
		await settled(hooks => rebasePullRequest(job(2), hooks));
		expect(requested.map(({ number }) => number)).toEqual([1, 2]);
		expect(logged).toHaveBeenCalledTimes(1);
	});
});

describe("rebaseStack", () => {
	test("rebases a pull request, then the ones stacked above it, bottom first, leaving the rest of the list", async () => {
		answers = Object.fromEntries([1, 2, 3].map(number => [number, streamed(["fetching", "rebasing", "pushing"], { done: rebased(`me/branch-${number}`) })]));
		const repos = [{ owner: "acme", repo: "webapp", cwds: ["/work/webapp"], pullRequests: [pr(3, 2), pr(4), pr(1), pr(2, 1)] }];
		await settled(hooks => rebaseStack(job(1), repos, hooks));
		expect(requested.map(({ number }) => number)).toEqual([1, 2, 3]);
		expect([...said.values()].map(words => words.at(-1))).toEqual(["Rebased 3 of 3 pull requests"]);
	});
});
