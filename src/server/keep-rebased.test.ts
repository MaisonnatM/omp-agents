import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
		active: () => true,
		holdsUnattended: () => held.reason,
		resolveConflicts: async (summary, cwd) => {
			started.push(`${summary.number}@${cwd}`);
		},
		now: () => 1,
		onChange: () => {},
	});
	keep.apply({ repo: "acme/webapp", on: true });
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
			active: () => true,
			holdsUnattended: () => null,
			resolveConflicts: async summary => {
				tried.push(summary.number);
				if (fails) throw new Error("no worktree");
			},
			now: () => 1,
			onChange: () => {},
		});
		keep.apply({ repo: "acme/webapp", on: true });
		await quietly(() => pass(keep));
		fails = false;
		await pass(keep);
		await pass(keep);
		expect(tried).toEqual([7, 7]);
	});
});
