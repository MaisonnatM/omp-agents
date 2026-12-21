import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { MergeStatus } from "../pull-request-merge";
import { type PullRequest, prKey } from "../shared/github";
import type { MergeQueueChange, QueuedMerge, QueuedPullRequest } from "../shared/merge-queue";
import { GATEWAY_RETRY_MS, type MergeGitHub, MergeQueue, nextStep, stackOrder } from "./merge-queue";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function mergesPath(): string {
	const dir = mkdtempSync(join(tmpdir(), "omp-agents-merges-"));
	dirs.push(dir);
	return join(dir, "merges.json");
}

const T0 = 1_000_000;

function status(overrides: Partial<MergeStatus> = {}): MergeStatus {
	return { id: "N12", state: "open", draft: false, branch: "feat", head: "h1", base: "main", title: "Feat", mergeState: "clean", checks: "passing", failingChecks: [], review: "none", parents: [], autoArmed: false, autoAllowed: false, ...overrides };
}

const queued = (overrides: Partial<QueuedMerge> = {}): QueuedMerge => ({
	id: "m1",
	method: "squash",
	base: "main",
	prs: [{ owner: "o", repo: "r", number: 12, title: "Feat", branch: "feat", head: "h1" }],
	merged: 0,
	auto: false,
	settling: null,
	state: { kind: "waiting", why: "Queued" },
	...overrides,
});

describe("nextStep", () => {
	test("a pull request ready now merges; a behind one updates its branch; pending checks wait or arm auto-merge", () => {
		expect(nextStep(queued(), status(), T0)).toEqual({ kind: "merge" });
		expect(nextStep(queued(), status({ mergeState: "behind" }), T0)).toEqual({ kind: "update" });
		expect(nextStep(queued({ settling: { step: "update", at: T0 - 5_000 } }), status({ mergeState: "behind" }), T0)).toEqual({ kind: "wait", why: "Updating the branch" });
		expect(nextStep(queued({ settling: { step: "update", at: T0 - 120_000 } }), status({ mergeState: "behind" }), T0)).toEqual({ kind: "update" });
		expect(nextStep(queued(), status({ mergeState: "blocked", checks: "pending" }), T0)).toEqual({ kind: "wait", why: "Waiting for checks" });
		expect(nextStep(queued(), status({ mergeState: "clean", checks: "pending" }), T0)).toEqual({ kind: "wait", why: "Waiting for checks" });
		expect(nextStep(queued(), status({ mergeState: "blocked", checks: "pending", autoAllowed: true }), T0)).toEqual({ kind: "arm" });
		expect(nextStep(queued(), status({ mergeState: "blocked", checks: "pending", autoArmed: true }), T0)).toEqual({ kind: "wait", why: "GitHub merges it once it is ready" });
	});

	test("a stack's next pull request is retargeted and marked ready before it merges", () => {
		expect(nextStep(queued(), status({ base: "feat-lower" }), T0)).toEqual({ kind: "retarget" });
		expect(nextStep(queued(), status({ draft: true, mergeState: "draft" }), T0)).toEqual({ kind: "ready" });
	});

	test("a change the queue asked for that the read does not show yet waits for a minute, and a step the read asks for next goes ahead", () => {
		expect(nextStep(queued({ settling: { step: "retarget", at: T0 - 5_000 } }), status({ base: "feat-lower" }), T0)).toEqual({ kind: "wait", why: "Waiting for GitHub to show the new base" });
		expect(nextStep(queued({ settling: { step: "ready", at: T0 - 5_000 } }), status({ draft: true, mergeState: "draft" }), T0)).toEqual({ kind: "wait", why: "Waiting for GitHub to show it ready for review" });
		expect(nextStep(queued({ settling: { step: "ready", at: T0 - 120_000 } }), status({ draft: true, mergeState: "draft" }), T0)).toEqual({ kind: "ready" });
		expect(nextStep(queued({ settling: { step: "retarget", at: T0 - 5_000 } }), status({ draft: true, mergeState: "draft" }), T0)).toEqual({ kind: "ready" });
		expect(nextStep(queued({ settling: { step: "arm", at: T0 - 5_000 } }), status({ mergeState: "blocked", checks: "pending", autoAllowed: true }), T0)).toEqual({ kind: "wait", why: "GitHub merges it once it is ready" });
	});

	test("it stops on a close, a moved branch, conflicts, and failing checks, with the reason", () => {
		expect(nextStep(queued(), status({ state: "merged" }), T0)).toEqual({ kind: "merged" });
		expect(nextStep(queued(), status({ state: "closed" }), T0)).toEqual({ kind: "fail", why: "#12 was closed." });
		expect(nextStep(queued({ settling: { step: "update", at: T0 } }), status({ head: "h2", parents: ["h1", "b1"] }), T0)).toEqual({ kind: "adopt", newer: false });
		expect(nextStep(queued({ settling: { step: "update", at: T0 } }), status({ head: "h2", parents: ["h1"] }), T0)).toMatchObject({ kind: "fail" });
		expect(nextStep(queued({ settling: { step: "update", at: T0 } }), status({ head: "h2", parents: ["x9", "h1"] }), T0)).toMatchObject({ kind: "fail" });
		expect(nextStep(queued({ settling: { step: "ready", at: T0 } }), status({ head: "h2", parents: ["h1", "b1"] }), T0)).toMatchObject({ kind: "fail" });
		expect(nextStep(queued(), status({ head: "h2", parents: ["h1", "b1"] }), T0)).toMatchObject({ kind: "fail" });
		expect(nextStep(queued(), status({ head: "h9" }), T0)).toEqual({ kind: "fail", why: "#12's branch moved after the merge was queued; review it and merge again.", movedTo: "h9" });
		expect(nextStep(queued({ auto: true }), status({ head: "h9", autoArmed: true }), T0)).toEqual({ kind: "adopt", newer: true });
		expect(nextStep(queued(), status({ mergeState: "dirty" }), T0)).toEqual({ kind: "fail", why: "#12 conflicts with main." });
		expect(nextStep(queued(), status({ checks: "failing", mergeState: "unstable" }), T0)).toEqual({ kind: "fail", why: "#12's checks failed." });
	});
});

describe("stackOrder", () => {
	test("orders a stack bottom first, whatever order it came in, and refuses pull requests that are no one chain, such as one of another repository", () => {
		const top = { owner: "o", repo: "r", number: 3, name: "top", branch: "c", base: "b" };
		const middle = { owner: "o", repo: "r", number: 2, name: "middle", branch: "b", base: "a" };
		const bottom = { owner: "o", repo: "r", number: 1, name: "bottom", branch: "a", base: "main" };
		expect(stackOrder([top, bottom, middle])?.map(pr => pr.name)).toEqual(["bottom", "middle", "top"]);
		expect(stackOrder([bottom])?.map(pr => pr.name)).toEqual(["bottom"]);
		expect(stackOrder([top, bottom])).toBeNull();
		expect(stackOrder([bottom, { ...bottom, number: 4, name: "sibling", branch: "d" }])).toBeNull();
		expect(stackOrder([bottom, { ...middle, repo: "elsewhere" }])).toBeNull();
	});
});

/**
 * A GitHub of pull requests by number that answers the queue's reads and takes its steps, logging each. With `lag`, the
 * read right after a retarget, a ready, an update, or an arm still shows the pull request as it was before it. Each merge
 * first throws the next of `refusals`, as `gh` reports a failed request, until none is left; each update throws
 * `updateRefusal` when set. Between two heads it lists one commit, named after both, or throws `commitsRefusal` when set.
 */
function fakeGitHub(statuses: Map<number, MergeStatus>, lag: boolean, refusals: string[], updateRefusal: string | null, commitsRefusal: string | null, armRefusal: string | null) {
	const log: string[] = [];
	const pending: (() => void)[] = [];
	const later = (effect: () => void): void => {
		if (lag) pending.push(effect);
		else effect();
	};
	const byId = (id: string): MergeStatus => [...statuses.values()].find(one => one.id === id)!;
	const github: MergeGitHub = {
		status: async (pr: PullRequest) => {
			const answer = { ...statuses.get(pr.number)! };
			for (const effect of pending.splice(0)) effect();
			return answer;
		},
		merge: async (id, method, head) => {
			const pr = byId(id);
			log.push(`merge ${id} ${method} ${head}`);
			const refusal = refusals.shift();
			if (refusal) throw new Error(refusal);
			if (pr.mergeState === "dirty") throw new Error("Merge conflict");
			pr.state = "merged";
		},
		update: async (id, head) => {
			log.push(`update ${id} ${head}`);
			if (updateRefusal) throw new Error(updateRefusal);
			later(() => Object.assign(byId(id), { head: `${head}+`, parents: [head, "base1"], mergeState: "clean" }));
		},
		arm: async id => {
			log.push(`arm ${id}`);
			if (armRefusal) throw new Error(armRefusal);
			later(() => void (byId(id).autoArmed = true));
		},
		disarm: async id => void log.push(`disarm ${id}`),
		retarget: async (id, base) => {
			log.push(`retarget ${id} ${base}`);
			later(() => Object.assign(byId(id), { base, mergeState: "behind" }));
		},
		ready: async id => {
			log.push(`ready ${id}`);
			later(() => void (byId(id).draft = false));
		},
		commits: async (_pr, from, to) => {
			if (commitsRefusal) throw new Error(commitsRefusal);
			return [{ sha: to, subject: `Pushed on ${from}` }];
		},
	};
	return { github, log };
}

function queue(
	statuses: Map<number, MergeStatus>,
	{ now = () => T0, active = (): boolean => true, path = mergesPath(), lag = false, refusals = [] as string[], updateRefusal = null as string | null, commitsRefusal = null as string | null, armRefusal = null as string | null } = {},
) {
	const { github, log } = fakeGitHub(statuses, lag, refusals, updateRefusal, commitsRefusal, armRefusal);
	const merged: QueuedPullRequest[] = [];
	let ids = 0;
	const onMerged = (pr: QueuedPullRequest): void => void merged.push(pr);
	const sleep = async (ms: number): Promise<void> => void log.push(`sleep ${ms}`);
	const merges = new MergeQueue({ path, newerHeadsPath: join(dirname(path), "merged-newer-heads.json"), github, now, newId: () => `m${++ids}`, active, sleep, onChange: () => {}, onMerged });
	return { merges, log, merged, path };
}

describe("MergeQueue", () => {
	test("an auto-merge GitHub refuses as the pull request is in unstable status stops as mergeable now, naming the failing checks, and Merge now merges it with the same method", async () => {
		const statuses = new Map([[12, status({ mergeState: "blocked", checks: "pending", autoAllowed: true, failingChecks: ["lint-docs"] })]]);
		const { merges, log, merged } = queue(statuses, { armRefusal: "gh: Pull request Pull request is in unstable status (enablePullRequestAutoMerge)" });
		await merges.apply({ op: "add", method: "rebase", prs: [{ owner: "o", repo: "r", number: 12, head: "h1" }] });
		expect(merges.list).toMatchObject([{ state: { kind: "failed", why: "o/r#12 can merge now, but GitHub refused to arm auto-merge as checks that are not required failed.", mergeable: { failing: ["lint-docs"] } } }]);
		await merges.apply({ op: "merge-now", id: "m1" });
		expect(log).toEqual(["arm N12", "merge N12 rebase h1"]);
		expect(merged.map(prKey)).toEqual(["o/r#12"]);
		expect(merges.list).toEqual([]);
		await expect(merges.apply({ op: "merge-now", id: "m1" })).rejects.toThrow("This merge cannot merge now.");
	});
	test("a 2-pull-request stack merges bottom first, then retargets the top onto the base, marks it ready, updates its branch, and merges it", async () => {
		const statuses = new Map([
			[1, status({ id: "N1", branch: "lower", head: "l1", base: "main" })],
			[2, status({ id: "N2", branch: "upper", head: "u1", base: "lower", draft: true, mergeState: "draft" })],
		]);
		const { merges, log, merged } = queue(statuses);
		const answered = await merges.apply({ op: "add", method: "squash", prs: [{ owner: "o", repo: "r", number: 2, head: null }, { owner: "o", repo: "r", number: 1, head: "l1" }] });
		expect(answered.map(prKey)).toEqual(["o/r#1", "o/r#2"]);
		expect(log).toEqual(["merge N1 squash l1", "retarget N2 main", "ready N2", "update N2 u1", "merge N2 squash u1+"]);
		expect(merged.map(prKey)).toEqual(["o/r#1", "o/r#2"]);
		expect(merges.list).toEqual([]);
	});

	test("a change GitHub shows only a read later is asked for once: the queue waits on the retarget, the ready, and the update until a read shows each", async () => {
		const statuses = new Map([
			[1, status({ id: "N1", branch: "lower", head: "l1", base: "main" })],
			[2, status({ id: "N2", branch: "upper", head: "u1", base: "lower", draft: true, mergeState: "draft" })],
		]);
		const { merges, log, merged } = queue(statuses, { lag: true });
		await merges.apply({ op: "add", method: "squash", prs: [{ owner: "o", repo: "r", number: 1, head: "l1" }, { owner: "o", repo: "r", number: 2, head: "u1" }] });
		expect(log).toEqual(["merge N1 squash l1", "retarget N2 main"]);
		expect(merges.list).toMatchObject([{ settling: { step: "retarget", at: T0 }, state: { kind: "waiting", why: "Waiting for GitHub to show the new base" } }]);
		await merges.tick();
		expect(log.slice(2)).toEqual(["ready N2"]);
		expect(merges.list).toMatchObject([{ settling: { step: "ready", at: T0 }, state: { kind: "waiting", why: "Waiting for GitHub to show it ready for review" } }]);
		await merges.tick();
		expect(log.slice(3)).toEqual(["update N2 u1"]);
		expect(merges.list).toMatchObject([{ settling: { step: "update", at: T0 }, state: { kind: "waiting", why: "Updating the branch" } }]);
		await merges.tick();
		expect(log.slice(4)).toEqual(["merge N2 squash u1+"]);
		expect(merged.map(prKey)).toEqual(["o/r#1", "o/r#2"]);
		expect(merges.list).toEqual([]);
	});

	test("an auto-merge GitHub shows only a read later is armed once, and a cancel turns it off", async () => {
		const statuses = new Map([[12, status({ id: "N12", mergeState: "blocked", checks: "pending", autoAllowed: true })]]);
		const { merges, log } = queue(statuses, { lag: true });
		await merges.apply({ op: "add", method: "squash", prs: [{ owner: "o", repo: "r", number: 12, head: "h1" }] });
		await merges.tick();
		expect(log).toEqual(["arm N12"]);
		expect(merges.list).toMatchObject([{ auto: true, settling: null, state: { kind: "waiting", why: "GitHub merges it once it is ready" } }]);
		await merges.apply({ op: "cancel", id: "m1" });
		expect(log).toEqual(["arm N12", "disarm N12"]);
		expect(merges.list).toEqual([]);
	});

	test("a stack stops at its first failure with the reason, and leaves the pull requests above it unmerged until cancelled", async () => {
		const statuses = new Map([
			[1, status({ id: "N1", branch: "lower", head: "l1", base: "main", mergeState: "dirty" })],
			[2, status({ id: "N2", branch: "upper", head: "u1", base: "lower" })],
		]);
		const { merges, log, merged } = queue(statuses);
		await merges.apply({ op: "add", method: "merge", prs: [{ owner: "o", repo: "r", number: 1, head: null }, { owner: "o", repo: "r", number: 2, head: null }] });
		expect(log).toEqual([]);
		expect(merged).toEqual([]);
		expect(merges.list).toMatchObject([{ merged: 0, prs: [{ number: 1 }, { number: 2 }], state: { kind: "failed", why: "#1 conflicts with main." } }]);
		await merges.tick();
		expect(log).toEqual([]);
		await merges.apply({ op: "cancel", id: "m1" });
		expect(merges.list).toEqual([]);
	});

	test("a merge GitHub answers with a gateway error is asked once more after a pause; a second one, or any other refusal, fails the merge", async () => {
		const add: MergeQueueChange = { op: "add", method: "squash", prs: [{ owner: "o", repo: "r", number: 12, head: "h1" }] };
		const once = queue(new Map([[12, status()]]), { refusals: ["gh: HTTP 502"] });
		await once.merges.apply(add);
		expect(once.log).toEqual(["merge N12 squash h1", `sleep ${GATEWAY_RETRY_MS}`, "merge N12 squash h1"]);
		expect(once.merged.map(prKey)).toEqual(["o/r#12"]);
		expect(once.merges.list).toEqual([]);

		const twice = queue(new Map([[12, status()]]), { refusals: ["gh: HTTP 502", "gh: HTTP 504"] });
		await twice.merges.apply(add);
		expect(twice.log).toEqual(["merge N12 squash h1", `sleep ${GATEWAY_RETRY_MS}`, "merge N12 squash h1"]);
		expect(twice.merged).toEqual([]);
		expect(twice.merges.list).toMatchObject([{ state: { kind: "failed", why: "GitHub refused to merge o/r#12: gh: HTTP 504" } }]);

		const refused = queue(new Map([[12, status()]]), { refusals: ["gh: HTTP 422"] });
		await refused.merges.apply(add);
		expect(refused.log).toEqual(["merge N12 squash h1"]);
		expect(refused.merges.list).toMatchObject([{ state: { kind: "failed", why: "GitHub refused to merge o/r#12: gh: HTTP 422" } }]);
	});

	test("a merge GitHub refuses as out of date updates the branch and merges its new head; an update GitHub refuses fails the merge", async () => {
		const add: MergeQueueChange = { op: "add", method: "squash", prs: [{ owner: "o", repo: "r", number: 12, head: "h1" }] };
		const refusal = "GraphQL: Head branch is out of date. Review and try the merge again. (mergePullRequest)";
		const updated = queue(new Map([[12, status()]]), { refusals: [refusal] });
		await updated.merges.apply(add);
		expect(updated.log).toEqual(["merge N12 squash h1", "update N12 h1", "merge N12 squash h1+"]);
		expect(updated.merged.map(prKey)).toEqual(["o/r#12"]);
		expect(updated.merges.list).toEqual([]);

		const stuck = queue(new Map([[12, status()]]), { refusals: [refusal], updateRefusal: "gh: HTTP 422" });
		await stuck.merges.apply(add);
		expect(stuck.log).toEqual(["merge N12 squash h1", "update N12 h1"]);
		expect(stuck.merged).toEqual([]);
		expect(stuck.merges.list).toMatchObject([{ state: { kind: "failed", why: "GitHub refused to update o/r#12: gh: HTTP 422" } }]);
	});

	test("once the queue armed GitHub's auto-merge, a push is followed and its head merged once its checks pass, marked as a newer head", async () => {
		const statuses = new Map([[12, status({ id: "N12", head: "h1", mergeState: "blocked", checks: "pending", autoAllowed: true })]]);
		const { merges, log, merged, path } = queue(statuses);
		await merges.apply({ op: "add", method: "squash", prs: [{ owner: "o", repo: "r", number: 12, head: "h1" }] });
		expect(log).toEqual(["arm N12"]);
		Object.assign(statuses.get(12)!, { head: "h2", autoArmed: false });
		await merges.tick();
		expect(merges.list).toMatchObject([{ auto: true, prs: [{ head: "h2", newerHead: true }], state: { kind: "waiting", why: "GitHub merges it once it is ready" } }]);
		expect(log).toEqual(["arm N12", "arm N12"]);
		statuses.get(12)!.state = "merged";
		await merges.tick();
		expect(log).toEqual(["arm N12", "arm N12"]);
		expect(merged).toMatchObject([{ number: 12, head: "h2", newerHead: true }]);
		expect(merges.list).toEqual([]);
		// The merge left the list, yet its merged row still tells the newer head, on a server started later too.
		const record = { owner: "o", repo: "r", number: 12, head: "h2", at: T0 };
		expect(merges.newerHeads).toEqual([record]);
		expect(queue(new Map(), { path }).merges.newerHeads).toEqual([record]);
	});

	test("a pull request merged at the head that was queued leaves no newer-head record", async () => {
		const { merges, merged } = queue(new Map([[12, status()]]));
		await merges.apply({ op: "add", method: "squash", prs: [{ owner: "o", repo: "r", number: 12, head: "h1" }] });
		expect(merged.map(prKey)).toEqual(["o/r#12"]);
		expect(merges.newerHeads).toEqual([]);
	});

	test("a manual merge a push stopped lists the new commits, and Merge new head merges the head they end on with the same method", async () => {
		const statuses = new Map([[12, status({ mergeState: "blocked", checks: "pending" })]]);
		const { merges, log, merged } = queue(statuses);
		await merges.apply({ op: "add", method: "rebase", prs: [{ owner: "o", repo: "r", number: 12, head: "h1" }] });
		Object.assign(statuses.get(12)!, { head: "h2" });
		await merges.tick();
		expect(merges.list).toMatchObject([
			{ state: { kind: "failed", why: "#12's branch moved after the merge was queued; review it and merge again.", moved: { head: "h2", commits: [{ sha: "h2", subject: "Pushed on h1" }] } } },
		]);
		Object.assign(statuses.get(12)!, { mergeState: "clean", checks: "passing" });
		await merges.apply({ op: "merge-new-head", id: merges.list[0]!.id });
		expect(log).toEqual(["merge N12 rebase h2"]);
		expect(merged).toMatchObject([{ number: 12, head: "h2", newerHead: true }]);
		expect(merges.list).toEqual([]);
	});

	test("a stopped merge GitHub lists no new commits for still offers its new head; one stopped for another reason offers none", async () => {
		const statuses = new Map([[12, status({ mergeState: "blocked", checks: "pending" })]]);
		const unlisted = queue(statuses, { commitsRefusal: "gh: HTTP 404" });
		await unlisted.merges.apply({ op: "add", method: "squash", prs: [{ owner: "o", repo: "r", number: 12, head: "h1" }] });
		Object.assign(statuses.get(12)!, { head: "h2" });
		await unlisted.merges.tick();
		expect(unlisted.merges.list).toMatchObject([{ state: { kind: "failed", moved: { head: "h2", commits: null } } }]);

		const failing = queue(new Map([[12, status({ checks: "failing", mergeState: "unstable" })]]));
		await failing.merges.apply({ op: "add", method: "squash", prs: [{ owner: "o", repo: "r", number: 12, head: "h1" }] });
		expect(failing.merges.list).toMatchObject([{ state: { kind: "failed", why: "#12's checks failed." } }]);
		expect(failing.merges.list[0]!.state).not.toHaveProperty("moved");
		await expect(failing.merges.apply({ op: "merge-new-head", id: failing.merges.list[0]!.id })).rejects.toThrow("This merge has no new head to merge.");
		expect(failing.log).toEqual([]);
	});

	test("a queue refuses a pull request whose branch moved since the confirmation, and one already queued", async () => {
		const statuses = new Map([[12, status({ mergeState: "blocked", checks: "pending" })]]);
		const { merges } = queue(statuses);
		await expect(merges.apply({ op: "add", method: "squash", prs: [{ owner: "o", repo: "r", number: 12, head: "h0" }] })).rejects.toThrow("o/r#12's branch moved since you looked; review it and merge again.");
		await merges.apply({ op: "add", method: "squash", prs: [{ owner: "o", repo: "r", number: 12, head: "h1" }] });
		expect(merges.list).toMatchObject([{ state: { kind: "waiting", why: "Waiting for checks" } }]);
		await expect(merges.apply({ op: "add", method: "squash", prs: [{ owner: "o", repo: "r", number: 12, head: "h1" }] })).rejects.toThrow("o/r#12 is already queued to merge.");
	});

	test("only the server that holds the owner lock changes GitHub: it steps a merge another server queued at its next tick, and stops one that server cancelled", async () => {
		const statuses = new Map([
			[12, status({ id: "N12", head: "h1" })],
			[13, status({ id: "N13", branch: "other", head: "o1", mergeState: "blocked", checks: "pending" })],
		]);
		const owner = queue(statuses);
		const other = queue(statuses, { active: () => false, path: owner.path });
		expect(await other.merges.apply({ op: "add", method: "squash", prs: [{ owner: "o", repo: "r", number: 12, head: "h1" }] })).toEqual([]);
		expect(other.log).toEqual([]);
		expect(other.merges.list).toMatchObject([{ prs: [{ number: 12 }], state: { kind: "waiting", why: "Queued" } }]);
		await owner.merges.tick();
		expect(owner.log).toEqual(["merge N12 squash h1"]);
		expect(owner.merged.map(prKey)).toEqual(["o/r#12"]);
		await other.merges.tick();
		expect(other.merges.list).toEqual([]);

		await owner.merges.apply({ op: "add", method: "squash", prs: [{ owner: "o", repo: "r", number: 13, head: "o1" }] });
		const [waiting] = owner.merges.list;
		await other.merges.tick();
		await other.merges.apply({ op: "cancel", id: waiting!.id });
		statuses.get(13)!.checks = "passing";
		statuses.get(13)!.mergeState = "clean";
		await owner.merges.tick();
		expect(owner.log).toEqual(["merge N12 squash h1"]);
		expect(owner.merges.list).toEqual([]);
	});
});

describe("Merge when approved", () => {
	const gated = (overrides: Partial<QueuedMerge> = {}): QueuedMerge => queued({ whenApproved: true, state: { kind: "waiting", why: "Waiting for approval" }, ...overrides });

	test("it waits for a pull request out of draft, approved, and with green checks, following its branch meanwhile, and a close drops it", () => {
		expect(nextStep(gated(), status({ draft: true, mergeState: "draft", review: "approved" }), T0)).toEqual({ kind: "wait", why: "Waiting for it to be ready for review" });
		expect(nextStep(gated(), status({ review: "review-required", mergeState: "blocked" }), T0)).toEqual({ kind: "wait", why: "Waiting for approval" });
		expect(nextStep(gated(), status({ review: "none" }), T0)).toEqual({ kind: "wait", why: "Waiting for approval" });
		expect(nextStep(gated(), status({ review: "approved", checks: "pending" }), T0)).toEqual({ kind: "wait", why: "Waiting for checks" });
		expect(nextStep(gated(), status({ review: "approved", checks: "failing", mergeState: "unstable" }), T0)).toEqual({ kind: "wait", why: "Waiting for its checks to pass" });
		expect(nextStep(gated(), status({ review: "approved", head: "h2" }), T0)).toEqual({ kind: "adopt", newer: false });
		expect(nextStep(gated(), status({ review: "approved" }), T0)).toEqual({ kind: "merge" });
		expect(nextStep(gated(), status({ review: "approved", checks: "none" }), T0)).toEqual({ kind: "merge" });
		expect(nextStep(gated(), status({ state: "closed" }), T0)).toEqual({ kind: "drop" });
		expect(nextStep(gated({ auto: true }), status({ review: "review-required", mergeState: "blocked", autoArmed: true }), T0)).toEqual({ kind: "disarm", why: "Waiting for approval" });
	});

	test("a toggled pull request merges through the queue only once approved with green checks, and tells which merge it was", async () => {
		const statuses = new Map([[12, status({ id: "N12", head: "h1", review: "review-required", mergeState: "blocked", checks: "pending" })]]);
		const { merges, log, merged } = queue(statuses);
		expect(await merges.apply({ op: "add", method: "squash", prs: [{ owner: "o", repo: "r", number: 12, head: null }], whenApproved: true })).toEqual([]);
		expect(merges.list).toMatchObject([{ whenApproved: true, state: { kind: "waiting", why: "Waiting for approval" } }]);
		Object.assign(statuses.get(12)!, { head: "h2", review: "approved" });
		await merges.tick();
		expect(log).toEqual([]);
		expect(merges.list).toMatchObject([{ whenApproved: true, prs: [{ head: "h2" }], state: { kind: "waiting", why: "Waiting for checks" } }]);
		Object.assign(statuses.get(12)!, { checks: "passing", mergeState: "clean" });
		await merges.tick();
		expect(log).toEqual(["merge N12 squash h2"]);
		expect(merged.map(prKey)).toEqual(["o/r#12"]);
		expect(merges.list).toEqual([]);
	});

	test("a toggled pull request that closes leaves the list, and the toggle takes one pull request", async () => {
		const statuses = new Map([[12, status({ id: "N12", review: "review-required", mergeState: "blocked" })]]);
		const { merges, log } = queue(statuses);
		await merges.apply({ op: "add", method: "merge", prs: [{ owner: "o", repo: "r", number: 12, head: null }], whenApproved: true });
		statuses.get(12)!.state = "closed";
		await merges.tick();
		expect(merges.list).toEqual([]);
		expect(log).toEqual([]);
		await expect(
			merges.apply({ op: "add", method: "merge", prs: [{ owner: "o", repo: "r", number: 12, head: null }, { owner: "o", repo: "r", number: 13, head: null }], whenApproved: true }),
		).rejects.toThrow("Merge when approved takes one pull request.");
	});

	test("a push after GitHub's auto-merge was armed turns it off until the new head is approved", async () => {
		const statuses = new Map([[12, status({ id: "N12", head: "h1", review: "approved", mergeState: "blocked", checks: "passing", autoAllowed: true })]]);
		const { merges, log } = queue(statuses);
		await merges.apply({ op: "add", method: "squash", prs: [{ owner: "o", repo: "r", number: 12, head: null }], whenApproved: true });
		expect(log).toEqual(["arm N12"]);
		Object.assign(statuses.get(12)!, { head: "h2", review: "review-required", autoArmed: true });
		await merges.tick();
		expect(log).toEqual(["arm N12", "disarm N12"]);
		expect(merges.list).toMatchObject([{ whenApproved: true, auto: false, prs: [{ head: "h2" }], state: { kind: "waiting", why: "Waiting for approval" } }]);
	});
});
