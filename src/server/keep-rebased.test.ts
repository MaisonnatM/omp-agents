import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KilledError } from "../proc";
import type { PullRequestList, PullRequestRebase, PullRequestSummary, RebasedPullRequest } from "../shared/github";
import { KeepRebased } from "./keep-rebased";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const pr = (fields: Partial<PullRequestSummary> = {}): PullRequestSummary => ({
	owner: "Acme",
	repo: "webapp",
	number: 7,
	title: "PR 7",
	author: { login: "me", avatarUrl: null },
	reviewers: [],
	role: "author",
	state: "open",
	review: "approved",
	checks: "passing",
	conflicts: true,
	additions: 0,
	deletions: 0,
	head: "branch-7",
	base: "main",
	stackedOn: null,
	behind: true,
	unresolved: { count: 0, exact: true, bots: 0 },
	conversations: 0,
	viewerApproved: false,
	createdAt: 0,
	updatedAt: 0,
	headOid: "head-7",
	baseOid: "main-1",
	...fields,
});

const list = (summary = pr()): PullRequestList => ({ repos: [{ owner: "Acme", repo: "webapp", cwds: ["/code/webapp"], pullRequests: [summary] }], unmatched: [] });

/** A **Keep rebased** on `path`, switched on for acme/webapp, whose rebase gives `outcome` and whose repairs land in `started`. */
function keepRebased(path: string, outcome: () => Promise<RebasedPullRequest>, started: string[], held: { reason: string | null } = { reason: null }): KeepRebased {
	const keep = new KeepRebased({
		path,
		rebase: (_: PullRequestRebase) => outcome(),
		queued: () => false,
		active: () => true,
		holdsUnattended: () => held.reason,
		resolveConflicts: async (summary, cwd) => {
			started.push(`${summary.number}@${cwd}`);
		},
		now: () => 1,
		onChange: () => {},
	});
	keep.apply({ repo: "acme/webapp", mode: "approved" });
	return keep;
}

const conflict = async (): Promise<RebasedPullRequest> => ({ branch: "branch-7", onto: "main", kind: "conflict", files: ["a.ts"] });

/** Runs `work` with `console.error` silenced, for a pass whose failure logs. */
async function quietly(work: () => Promise<void>): Promise<void> {
	const error = console.error;
	console.error = () => {};
	try {
		await work();
	} finally {
		console.error = error;
	}
}

async function pass(keep: KeepRebased, read = list()): Promise<void> {
	keep.read(read);
	await keep.idle();
}

const tempFile = (): string => {
	const dir = mkdtempSync(join(tmpdir(), "keep-rebased-"));
	dirs.push(dir);
	return join(dir, "keep-rebased.json");
};

describe("KeepRebased repairs", () => {
	test("a conflict starts Resolve conflicts once, across passes and a reload of the file", async () => {
		const path = tempFile();
		const started: string[] = [];
		const keep = keepRebased(path, conflict, started);
		await pass(keep);
		await pass(keep);
		expect(started).toEqual(["7@/code/webapp"]);
		await pass(keepRebased(path, conflict, started));
		expect(started).toEqual(["7@/code/webapp"]);
	});

	test("a held pass starts none and a later pass starts it", async () => {
		const started: string[] = [];
		const held = { reason: "Memory is short." as string | null };
		const keep = keepRebased(tempFile(), conflict, started, held);
		await pass(keep);
		expect(started).toEqual([]);
		held.reason = null;
		await pass(keep);
		expect(started).toEqual(["7@/code/webapp"]);
	});

	test("a failed rebase starts none", async () => {
		const started: string[] = [];
		const keep = keepRebased(tempFile(), () => Promise.reject(new Error("push refused")), started);
		await quietly(() => pass(keep));
		expect(keep.stops.map(stop => stop.outcome)).toEqual(["failed"]);
		expect(started).toEqual([]);
	});

	test("a start that fails stays unmarked, so the next pass tries again", async () => {
		const path = tempFile();
		let fails = true;
		const tried: number[] = [];
		const keep = new KeepRebased({
			path,
			rebase: conflict,
			queued: () => false,
			active: () => true,
			holdsUnattended: () => null,
			resolveConflicts: async summary => {
				tried.push(summary.number);
				if (fails) throw new Error("no worktree");
			},
			now: () => 1,
			onChange: () => {},
		});
		keep.apply({ repo: "acme/webapp", mode: "approved" });
		await quietly(() => pass(keep));
		fails = false;
		await pass(keep);
		await pass(keep);
		expect(tried).toEqual([7, 7]);
	});
});

describe("KeepRebased when a command is killed", () => {
	const killed = (): Promise<never> => Promise.reject(new KilledError("gh exited 143"));
	const rebased = async (): Promise<RebasedPullRequest> => ({ branch: "branch-7", onto: "main", kind: "rebased" });

	test("the next read tries again, while a push refusal stays stopped", async () => {
		for (const [error, tries, stops] of [[new KilledError("gh exited 143"), 2, 0], [new Error("push refused"), 1, 1]] as const) {
			let tried = 0;
			const keep = keepRebased(tempFile(), () => (++tried === 1 ? Promise.reject(error) : rebased()), []);
			await quietly(() => pass(keep));
			expect(keep.stops).toHaveLength(stops);
			await pass(keep);
			await pass(keep);
			expect(tried).toBe(tries);
		}
	});

	test("the third kill in a row on the same commits stops it, and new commits start the count again", async () => {
		let tried = 0;
		const keep = keepRebased(tempFile(), () => (tried++, killed()), []);
		await quietly(async () => {
			await pass(keep);
			await pass(keep);
			expect(keep.stops).toEqual([]);
			await pass(keep, list(pr({ baseOid: "main-2" })));
			await pass(keep, list(pr({ baseOid: "main-2" })));
			expect(keep.stops).toEqual([]);
			await pass(keep, list(pr({ baseOid: "main-2" })));
			await pass(keep, list(pr({ baseOid: "main-2" })));
		});
		expect(tried).toBe(5);
		expect(keep.stops.map(stop => stop.why)).toEqual(["gh exited 143"]);
	});

	test("a pull request stacked on it waits for the next read", async () => {
		const tried: number[] = [];
		const keep = new KeepRebased({
			path: tempFile(),
			rebase: ({ number }) => (tried.push(number), tried.length === 1 ? killed() : rebased()),
			queued: () => false,
			active: () => true,
			holdsUnattended: () => null,
			resolveConflicts: async () => {},
			now: () => 1,
			onChange: () => {},
		});
		keep.apply({ repo: "acme/webapp", mode: "every" });
		const above = pr({ number: 8, head: "branch-8", headOid: "head-8", base: "branch-7", stackedOn: "branch-7", baseOid: "head-7" });
		const stack: PullRequestList = { repos: [{ owner: "Acme", repo: "webapp", cwds: ["/code/webapp"], pullRequests: [pr(), above] }], unmatched: [] };
		await quietly(() => pass(keep, stack));
		expect(tried).toEqual([7]);
		expect(keep.stops).toEqual([]);
		await pass(keep, stack);
		expect(tried).toEqual([7, 7]);
	});
});

describe("KeepRebased when main moves", () => {
	/** Your pull requests on main's commit `base`: 1 behind with no review yet, 2 behind and in the merge queue, 3 conflicting, 4 behind and approved with passing checks. */
	const moved = (base: string): PullRequestList => ({
		repos: [
			{
				owner: "Acme",
				repo: "webapp",
				cwds: ["/code/webapp"],
				pullRequests: [
					pr({ number: 1, head: "branch-1", headOid: "head-1", conflicts: false, review: "review-required", checks: "pending", mergeState: "blocked", baseOid: base }),
					pr({ number: 2, head: "branch-2", headOid: "head-2", conflicts: false, mergeState: "behind", baseOid: base }),
					pr({ number: 3, head: "branch-3", headOid: "head-3", conflicts: true, behind: false, baseOid: base }),
					pr({ number: 4, head: "branch-4", headOid: "head-4", conflicts: false, mergeState: "behind", baseOid: base }),
				],
			},
		],
		unmatched: [],
	});

	/** A **Keep rebased** whose rebases land in `rebased`: 3 conflicts, the others push, and GitHub's next read still shows them behind. */
	function following(rebased: number[]): KeepRebased {
		return new KeepRebased({
			path: tempFile(),
			rebase: async ({ number }) => {
				rebased.push(number);
				return number === 3 ? { branch: "branch-3", onto: "main", kind: "conflict", files: ["a.ts"] } : { branch: `branch-${number}`, onto: "main", kind: "rebased" };
			},
			queued: ({ number }) => number === 2,
			active: () => true,
			holdsUnattended: () => null,
			resolveConflicts: async () => {},
			now: () => 1,
			onChange: () => {},
		});
	}

	test("every pull request behind: rebases each once per commit of main, leaving the queued one and a conflict it stopped on", async () => {
		const rebased: number[] = [];
		const keep = following(rebased);
		keep.apply({ repo: "acme/webapp", mode: "every" });
		await pass(keep, moved("main-1"));
		expect(rebased).toEqual([1, 3, 4]);
		expect(keep.stops.map(stop => stop.number)).toEqual([3]);
		await pass(keep, moved("main-1"));
		expect(rebased).toEqual([1, 3, 4]);
		await pass(keep, moved("main-2"));
		expect(rebased).toEqual([1, 3, 4, 1, 3, 4]);
	});

	test("approved only: rebases the approved one with passing checks, and tries the conflict once", async () => {
		const rebased: number[] = [];
		const keep = following(rebased);
		keep.apply({ repo: "acme/webapp", mode: "approved" });
		await pass(keep, moved("main-1"));
		await pass(keep, moved("main-1"));
		expect(rebased).toEqual([3, 4]);
	});

	test("off: rebases nothing, and turning it off forgets what it rebased", async () => {
		const rebased: number[] = [];
		const keep = following(rebased);
		await pass(keep, moved("main-1"));
		expect(rebased).toEqual([]);
		keep.apply({ repo: "acme/webapp", mode: "every" });
		await pass(keep, moved("main-1"));
		keep.apply({ repo: "acme/webapp", mode: "off" });
		await pass(keep, moved("main-2"));
		expect(rebased).toEqual([1, 3, 4]);
		keep.apply({ repo: "acme/webapp", mode: "every" });
		await pass(keep, moved("main-1"));
		expect(rebased).toEqual([1, 3, 4, 1, 3, 4]);
	});
});
