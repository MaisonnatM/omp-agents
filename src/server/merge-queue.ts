/**
 * Every merge the dashboard makes, kept in `merges.json` so it survives the page and the server: one pull request, or a
 * stack merged bottom first, each pull request retargeted onto the stack's base, marked ready, and its branch updated as
 * GitHub requires, then merged once its checks pass, by GitHub's auto-merge where the repository allows it. Only the
 * server that holds the owner lock steps the merges; each step reads where the pull request under way stands and takes
 * one step, so a restart picks up where the last server stopped. A merge stops at its first failure, with the reason,
 * until it is cancelled. A merge queued with **Merge when approved** first waits, following its branch, until the pull
 * request is out of draft, approved, and its checks pass; a close drops it. Once the queue armed GitHub's auto-merge, a
 * push to the branch is followed too, and merged once its checks pass; a merge GitHub refuses as out of date updates the
 * branch and waits again. A pull request merged at such a newer head is kept in `merged-newer-heads.json`, so its merged
 * row tells it after the merge left the list.
 */
import { ReducerFile } from "../fs";
import { errorText } from "../json";
import { type MergeStatus } from "../pull-request-merge";
import { mergesNow, type PullRequest, pullRequestName, repoKey, samePullRequest, type UpdateMethod } from "../shared/github";
import { type BranchCommit, isNewerHeadMerge, isQueuedMerge, type MergeQueueChange, type NewerHeadMerge, type QueuedMerge, type QueuedPullRequest, queuedMergeOf, type SettleStep } from "../shared/merge-queue";
import type { MergeMethod } from "../shared/source-control";
import { SerialLane } from "../serial-lane";

/** How often the merge queue looks at the pull requests it waits on: checks take minutes, and a click shows its first step at once. */
export const MERGE_QUEUE_TICK_MS = 15_000;
/** How long a change the queue asked GitHub for may not show in its reads, before the queue asks for it again. */
const SETTLE_MS = 60_000;
/** The most steps one look takes, which bounds the GitHub calls of one tick whatever its reads say. */
const STEPS_PER_LOOK = 6;
/** A gateway error `gh` reports, such as `gh: HTTP 502`, which GitHub answers now and then to a change it takes a moment later. */
const GATEWAY_ERROR = /\bHTTP 50[24]\b/;
/** How long a step GitHub answered with a gateway error waits before it asks once more. */
export const GATEWAY_RETRY_MS = 3_000;
/** GitHub's refusal of a merge whose branch must first be updated with its base, which the read did not show as behind. */
const OUT_OF_DATE = /\bHead branch is out of date\b/i;
/** GitHub's refusal to arm auto-merge on a pull request it can merge now: clean, or unstable as checks that are not required failed. */
const MERGEABLE_NOW = /\bis in (?:clean|unstable) status\b/i;
/** How many pull requests merged at a newer head the queue keeps, the latest ones: more than a page's **Recently merged** lists. */
const NEWER_HEADS_KEPT = 50;

/** What a merge waits for while GitHub does not show a change the queue asked for yet. */
const SETTLE_WHY: Record<SettleStep, string> = {
	retarget: "Waiting for GitHub to show the new base",
	ready: "Waiting for GitHub to show it ready for review",
	update: "Updating the branch",
	arm: "GitHub merges it once it is ready",
};

/** What the queue asks of GitHub; each mutation names the pull request by its node id. */
export interface MergeGitHub {
	status(pr: PullRequest): Promise<MergeStatus>;
	merge(id: string, method: MergeMethod, head: string): Promise<void>;
	/** Updates the branch only while its head is `head`; GitHub finishes after it answers. */
	update(id: string, head: string, method: UpdateMethod): Promise<void>;
	arm(id: string, method: MergeMethod, head: string): Promise<void>;
	disarm(id: string): Promise<void>;
	retarget(id: string, base: string): Promise<void>;
	ready(id: string): Promise<void>;
	/** The commits `to` adds over `from` in `pr`'s repository, oldest first. */
	commits(pr: PullRequest, from: string, to: string): Promise<BranchCommit[]>;
}

export interface MergeQueueDeps {
	/** `merges.json`, which the servers beside each other share. */
	path: string;
	/** `merged-newer-heads.json`, the pull requests the queue merged at a head pushed after the merge was queued, shared the same way. */
	newerHeadsPath: string;
	github: MergeGitHub;
	now(): number;
	newId(): string;
	/** Whether this server steps the merges: the one that holds the owner lock, so only one server changes GitHub for them. */
	active(): boolean;
	/** The list, or the pull requests merged at a newer head, changed. */
	onChange(): void;
	/** `pr` merged through the queue. */
	onMerged(pr: QueuedPullRequest): void;
	/** Settles after `ms`, before a step GitHub answered with a gateway error asks again. */
	sleep(ms: number): Promise<void>;
}

/** The one step a queued merge takes next, from where its first pull request stands now. */
export type MergeStep =
	| { kind: "merged" }
	/** `movedTo` is the head a push moved the branch of a manual merge to, which **Merge new head** may take. */
	| { kind: "fail"; why: string; movedTo?: string }
	| { kind: "wait"; why: string }
	| { kind: SettleStep | "merge" }
	/** It takes the branch's new head; `newer` when that head was pushed after the merge was queued, not the queue's own update. */
	| { kind: "adopt"; newer: boolean }
	/** **Merge when approved**: it lost its approval or green checks after GitHub's auto-merge was armed, or it closed. */
	| { kind: "disarm"; why: string }
	| { kind: "drop" };

/** The step `merge` takes next, given where its first pull request stands at `now`; it waits while the read still asks for a change the queue asked GitHub for less than {@link SETTLE_MS} ago. */
export function nextStep(merge: QueuedMerge, status: MergeStatus, now: number): MergeStep {
	const [pr] = merge.prs;
	if (!pr) return { kind: "merged" };
	const step = askedStep(merge, pr, status);
	const { settling } = merge;
	return settling !== null && step.kind === settling.step && now - settling.at < SETTLE_MS ? { kind: "wait", why: SETTLE_WHY[settling.step] } : step;
}

/** The step the read `status` of `pr`, the first of `merge`, asks for. */
function askedStep(merge: QueuedMerge, pr: QueuedPullRequest, status: MergeStatus): MergeStep {
	const name = `#${pr.number}`;
	if (status.state === "merged") return { kind: "merged" };
	if (status.state === "closed") return merge.whenApproved ? { kind: "drop" } : { kind: "fail", why: `${name} was closed.` };
	if (merge.whenApproved) {
		// It follows its branch, since the approval it waits for is on whatever head the branch has.
		if (status.head !== pr.head) return { kind: "adopt", newer: false };
		const why = approvalWait(status);
		if (why) return status.autoArmed ? { kind: "disarm", why } : { kind: "wait", why };
	}
	// GitHub writes the queue's update of the branch later, as a merge of the base whose first parent is the head pinned before it.
	const updated = merge.settling?.step === "update" && status.parents.length === 2 && status.parents[0] === pr.head;
	if (status.head !== pr.head) {
		if (updated) return { kind: "adopt", newer: false };
		// Once GitHub's auto-merge is armed the user expects it merged whatever is pushed meanwhile, so it follows the branch and merges the new head once its checks pass.
		return merge.auto ? { kind: "adopt", newer: true } : { kind: "fail", why: `${name}'s branch moved after the merge was queued; review it and merge again.`, movedTo: status.head };
	}
	if (status.base !== merge.base) return { kind: "retarget" };
	if (status.draft) return { kind: "ready" };
	if (status.mergeState === "dirty") return { kind: "fail", why: `${name} conflicts with ${merge.base}.` };
	if (status.checks === "failing") return { kind: "fail", why: `${name}'s checks failed.` };
	if (status.mergeState === "behind") return { kind: "update" };
	if (status.autoArmed) return { kind: "wait", why: "GitHub merges it once it is ready" };
	if (mergesNow(status)) return { kind: "merge" };
	if (status.mergeState === "unknown") return { kind: "wait", why: "GitHub is checking whether it can merge" };
	if (status.autoAllowed) return { kind: "arm" };
	return { kind: "wait", why: status.checks === "pending" ? "Waiting for checks" : "Waiting for a review or a rule of the base branch" };
}

/** What a **Merge when approved** merge waits for before it goes on as any merge: the pull request out of draft, approved, and its checks passing or none; `null` once it has all three. */
function approvalWait(status: MergeStatus): string | null {
	if (status.draft) return "Waiting for it to be ready for review";
	if (status.review !== "approved") return "Waiting for approval";
	if (status.checks === "pending") return "Waiting for checks";
	if (status.checks === "failing") return "Waiting for its checks to pass";
	return null;
}

/** Whether the read `status` of `pr`, the first of `merge`, shows `step`; an update shows as the new head that adopt takes. */
function shows(step: SettleStep, merge: QueuedMerge, pr: QueuedPullRequest, status: MergeStatus): boolean {
	switch (step) {
		case "retarget":
			return status.base === merge.base;
		case "ready":
			return !status.draft;
		case "update":
			return status.head !== pr.head;
		case "arm":
			return status.autoArmed;
		default: {
			const unhandled: never = step;
			return unhandled;
		}
	}
}

/**
 * `prs` ordered bottom first, each one's base the branch of the one before in the same repository; `null` when they do
 * not form one chain.
 */
export function stackOrder<T extends PullRequest & { branch: string; base: string }>(prs: readonly T[]): T[] | null {
	const ref = (pr: T, branch: string): string => `${repoKey(pr)}:${branch}`;
	const byBase = new Map(prs.map(pr => [ref(pr, pr.base), pr]));
	if (byBase.size !== prs.length) return null;
	const branches = new Set(prs.map(pr => ref(pr, pr.branch)));
	const bottom = prs.filter(pr => !branches.has(ref(pr, pr.base)));
	if (bottom.length !== 1) return null;
	const order = [bottom[0]!];
	for (let next = byBase.get(ref(bottom[0]!, bottom[0]!.branch)); next && order.length < prs.length; next = byBase.get(ref(next, next.branch))) order.push(next);
	return order.length === prs.length ? order : null;
}

/** A change to the list in `merges.json`. */
type QueueEdit = { op: "add"; merge: QueuedMerge } | { op: "remove"; id: string } | { op: "patch"; id: string; change: Partial<Omit<QueuedMerge, "id">> };

/** `list` after `edit`, or `list` itself when it changes nothing, such as an add of a pull request already queued. */
function applyQueueEdit(list: QueuedMerge[], edit: QueueEdit): QueuedMerge[] {
	switch (edit.op) {
		case "add":
			return edit.merge.prs.some(pr => queuedMergeOf(list, pr)) ? list : [...list, edit.merge];
		case "remove":
			return list.some(merge => merge.id === edit.id) ? list.filter(merge => merge.id !== edit.id) : list;
		case "patch": {
			const at = list.findIndex(merge => merge.id === edit.id);
			if (at < 0) return list;
			const next = { ...list[at]!, ...edit.change };
			return JSON.stringify(next) === JSON.stringify(list[at]) ? list : list.with(at, next);
		}
		default: {
			const unhandled: never = edit;
			return unhandled;
		}
	}
}

export class MergeQueue {
	readonly #deps: MergeQueueDeps;
	readonly #file: ReducerFile<QueuedMerge[], [QueueEdit]>;
	/** The latest pull requests merged at a newer head, oldest first. */
	readonly #newerHeads: ReducerFile<NewerHeadMerge[], [NewerHeadMerge]>;
	/** Adds, cancels, and ticks, one at a time, so two never step the same merge in this server. */
	readonly #lane = new SerialLane();

	constructor(deps: MergeQueueDeps) {
		this.#deps = deps;
		this.#file = new ReducerFile(deps.path, {
			parse: value => (Array.isArray(value) && value.every(isQueuedMerge) ? value : null),
			holds: "a list of queued merges",
			empty: [],
			reduce: applyQueueEdit,
		});
		this.#newerHeads = new ReducerFile<NewerHeadMerge[], [NewerHeadMerge]>(deps.newerHeadsPath, {
			parse: value => (Array.isArray(value) && value.every(isNewerHeadMerge) ? value : null),
			holds: "a list of pull requests merged at a newer head",
			empty: [],
			reduce: (list, merged) => [...list.filter(kept => !samePullRequest(kept, merged)), merged].slice(-NEWER_HEADS_KEPT),
		});
	}

	get list(): readonly QueuedMerge[] {
		return this.#file.value;
	}

	/** Whether a queued merge still holds `pr`, merging it now or later, so nothing else should push its branch. */
	holds(pr: PullRequest): boolean {
		return this.#file.value.some(merge => merge.prs.some(queued => samePullRequest(queued, pr)));
	}

	/** The latest pull requests the queue merged at a head pushed after the merge was queued. */
	get newerHeads(): readonly NewerHeadMerge[] {
		return this.#newerHeads.value;
	}

	/** Applies `change`; answers the pull requests it merged on the way, or rejects with the reason it refuses one. */
	apply(change: MergeQueueChange): Promise<QueuedPullRequest[]> {
		switch (change.op) {
			case "add":
				return this.#lane.run(() => this.#add(change.method, change.prs, change.whenApproved === true));
			case "cancel":
				return this.#lane.run(() => this.#cancel(change.id));
			case "merge-new-head":
				return this.#lane.run(() => this.#mergeNewHead(change.id));
			case "merge-now":
				return this.#lane.run(() => this.#mergeNow(change.id));
			default: {
				const unhandled: never = change;
				return unhandled;
			}
		}
	}

	/** Reads `merges.json` again, for what a server beside it saved, and on the server that steps them, steps every merge still waiting. */
	tick(): Promise<void> {
		return this.#lane.run(async () => {
			this.#reload();
			if (!this.#deps.active()) return;
			for (const merge of this.#file.value) if (merge.state.kind === "waiting") await this.#step(merge.id, []);
		});
	}

	async #add(method: MergeMethod, requested: (PullRequest & { head: string | null })[], whenApproved: boolean): Promise<QueuedPullRequest[]> {
		if (requested.length === 0) throw new Error("Name a pull request to merge.");
		if (whenApproved && requested.length > 1) throw new Error("Merge when approved takes one pull request.");
		this.#reload();
		const refuseQueued = (prs: readonly PullRequest[]): void => {
			const queued = prs.find(pr => queuedMergeOf(this.#file.value, pr));
			if (queued) throw new Error(`${pullRequestName(queued)} is already queued to merge.`);
		};
		refuseQueued(requested);
		const read: (QueuedPullRequest & { base: string })[] = [];
		for (const pr of requested) {
			const status = await this.#deps.github.status(pr);
			if (status.state !== "open") throw new Error(`${pullRequestName(pr)} is ${status.state}, not open.`);
			if (pr.head !== null && pr.head !== status.head) throw new Error(`${pullRequestName(pr)}'s branch moved since you looked; review it and merge again.`);
			read.push({ owner: pr.owner, repo: pr.repo, number: pr.number, title: status.title, branch: status.branch, head: status.head, base: status.base });
		}
		const order = stackOrder(read);
		if (!order) throw new Error("These pull requests do not form one stack.");
		const prs = order.map(({ base: _, ...pr }) => pr);
		const merge: QueuedMerge = {
			id: this.#deps.newId(),
			method,
			base: order[0]!.base,
			prs,
			merged: 0,
			auto: false,
			settling: null,
			state: { kind: "waiting", why: whenApproved ? "Waiting for approval" : "Queued" },
			...(whenApproved ? { whenApproved } : {}),
		};
		// A server beside this one may have queued one of them while this one read GitHub; the add then changes nothing.
		if (!this.#edit({ op: "add", merge })) refuseQueued(prs);
		const merged: QueuedPullRequest[] = [];
		// The server that steps the merges takes the first step at once, so a pull request GitHub merges now merges with the click.
		if (this.#deps.active()) await this.#step(merge.id, merged);
		return merged;
	}

	async #cancel(id: string): Promise<QueuedPullRequest[]> {
		this.#reload();
		const merge = this.#find(id);
		if (!merge || !this.#edit({ op: "remove", id })) return [];
		const [pr] = merge.prs;
		if (!merge.auto || !pr) return [];
		// The cancel is the user's own change, so the server that took it turns the auto-merge off at once, as any edit of the pull request.
		await this.#deps.github
			.status(pr)
			.then(status => (status.autoArmed ? this.#deps.github.disarm(status.id) : undefined))
			.catch((error: unknown) => console.error(`omp-agents: cannot turn off auto-merge of ${pullRequestName(pr)}: ${errorText(error)}`));
		return [];
	}

	/** **Merge new head**: merge `id`, stopped because its branch moved, goes on with the head the branch moved to, which its merged row then tells as a newer head. */
	async #mergeNewHead(id: string): Promise<QueuedPullRequest[]> {
		this.#reload();
		const merge = this.#find(id);
		const pr = merge?.prs[0];
		const moved = merge?.state.kind === "failed" ? merge.state.moved : undefined;
		if (!merge || !pr || !moved) throw new Error("This merge has no new head to merge.");
		// A push since the stop fails it again at its first step, with the commits from this head on.
		const adopted: QueuedPullRequest = { ...pr, head: moved.head, newerHead: true };
		if (!this.#patch(id, { prs: [adopted, ...merge.prs.slice(1)], settling: null, state: { kind: "waiting", why: "Queued" } })) return [];
		const merged: QueuedPullRequest[] = [];
		if (this.#deps.active()) await this.#step(id, merged);
		return merged;
	}

	/** **Merge now**: merge `id`, stopped because GitHub refused to arm auto-merge on a pull request it can merge now, merges at once with its method, and the rest of its stack goes on. */
	async #mergeNow(id: string): Promise<QueuedPullRequest[]> {
		this.#reload();
		const merge = this.#find(id);
		const pr = merge?.prs[0];
		if (!merge || !pr || merge.state.kind !== "failed" || !merge.state.mergeable) throw new Error("This merge cannot merge now.");
		const status = await this.#deps.github.status(pr);
		if (status.head !== pr.head) throw new Error(`${pullRequestName(pr)}'s branch moved since it stopped; review it and merge again.`);
		await this.#ask(() => this.#deps.github.merge(status.id, merge.method, pr.head));
		const merged: QueuedPullRequest[] = [];
		this.#landed(merge, pr, merged);
		if (merge.prs.length > 1 && this.#deps.active()) await this.#step(id, merged);
		return merged;
	}

	/** The commits `to` adds over `from` on `pr`, or `null` when GitHub does not list them, which leaves the stopped merge without its list. */
	#newCommits(pr: QueuedPullRequest, to: string): Promise<BranchCommit[] | null> {
		return this.#deps.github.commits(pr, pr.head, to).catch((error: unknown) => {
			console.error(`omp-agents: cannot list the new commits of ${pullRequestName(pr)}: ${errorText(error)}`);
			return null;
		});
	}

	/**
	 * Takes merge `id`'s next step, and the steps after it until one waits, such as the next of a stack once one merges,
	 * adding each pull request it merges to `merged`. Each step reads `merges.json` first, so a merge cancelled meanwhile stops.
	 */
	async #step(id: string, merged: QueuedPullRequest[]): Promise<void> {
		for (let steps = 0; steps < STEPS_PER_LOOK; steps++) {
			this.#reload();
			const merge = this.#find(id);
			const pr = merge?.prs[0];
			if (!merge || !pr || merge.state.kind === "failed") return;
			const { github } = this.#deps;
			let status: MergeStatus;
			try {
				status = await github.status(pr);
			} catch (error) {
				// A read that fails, such as offline, is tried again at the next tick.
				this.#patch(id, { state: { kind: "waiting", why: `Cannot read ${pullRequestName(pr)}: ${errorText(error)}` } });
				return;
			}
			const at = this.#deps.now();
			const step = nextStep(merge, status, at);
			const settling = merge.settling && !shows(merge.settling.step, merge, pr, status) ? merge.settling : null;
			// What the queue asks GitHub for, named in the reason when GitHub refuses it.
			let asking: string = step.kind;
			try {
				switch (step.kind) {
					case "wait":
						this.#patch(id, { settling, state: { kind: "waiting", why: step.why } });
						return;
					case "fail": {
						const moved = step.movedTo === undefined ? {} : { moved: { head: step.movedTo, commits: await this.#newCommits(pr, step.movedTo) } };
						this.#patch(id, { settling, state: { kind: "failed", why: step.why, ...moved } });
						return;
					}
					case "merged":
						this.#landed(merge, pr, merged);
						continue;
					case "merge":
						try {
							await this.#ask(() => github.merge(status.id, merge.method, pr.head));
						} catch (error) {
							if (!OUT_OF_DATE.test(errorText(error))) throw error;
							// The base branch requires it up to date, which the read did not show: it updates the branch and waits again.
							asking = "update";
							await this.#ask(() => github.update(status.id, pr.head, "merge"));
							if (this.#patch(id, { settling: { step: "update", at }, state: { kind: "waiting", why: SETTLE_WHY.update } })) continue;
							return;
						}
						this.#landed(merge, pr, merged);
						continue;
					case "adopt": {
						const adopted: QueuedPullRequest = { ...pr, head: status.head, ...(step.newer || pr.newerHead ? { newerHead: true } : {}) };
						if (!this.#patch(id, { settling, prs: [adopted, ...merge.prs.slice(1)] })) return;
						continue;
					}
					case "drop":
						this.#edit({ op: "remove", id });
						return;
					case "disarm":
						// GitHub would merge it without the approval or the green checks it waits for again.
						await this.#ask(() => github.disarm(status.id));
						this.#patch(id, { auto: false, settling: null, state: { kind: "waiting", why: step.why } });
						return;
					case "retarget":
						await this.#ask(() => github.retarget(status.id, merge.base));
						break;
					case "ready":
						await this.#ask(() => github.ready(status.id));
						break;
					case "update":
						await this.#ask(() => github.update(status.id, pr.head, "merge"));
						break;
					case "arm":
						await this.#ask(() => github.arm(status.id, merge.method, pr.head));
						break;
					default: {
						const unhandled: never = step;
						return unhandled;
					}
				}
				if (this.#patch(id, { auto: merge.auto || step.kind === "arm", settling: { step: step.kind, at }, state: { kind: "waiting", why: SETTLE_WHY[step.kind] } })) continue;
				// Cancelled while GitHub armed it: the cancel saw nothing to turn off.
				if (step.kind === "arm") await github.disarm(status.id);
				return;
			} catch (error) {
				const why = `GitHub refused to ${asking} ${pullRequestName(pr)}: ${errorText(error)}`;
				if (asking === "arm" && MERGEABLE_NOW.test(errorText(error))) {
					// It can merge now; a check that is not required failed after the read, so the queue reads which ones before it stops.
					const failing = await github.status(pr).then(
						read => read.failingChecks,
						() => status.failingChecks,
					);
					this.#patch(id, { state: { kind: "failed", why: `${pullRequestName(pr)} can merge now, but GitHub refused to arm auto-merge${failing.length > 0 ? " as checks that are not required failed" : ""}.`, mergeable: { failing } } });
					return;
				}
				this.#patch(id, { state: { kind: "failed", why } });
				return;
			}
		}
	}

	/** Runs `change`, and once more after a short pause when GitHub answers it with a gateway error; any other refusal throws at once. */
	async #ask(change: () => Promise<void>): Promise<void> {
		try {
			await change();
		} catch (error) {
			if (!GATEWAY_ERROR.test(errorText(error))) throw error;
			await this.#deps.sleep(GATEWAY_RETRY_MS);
			await change();
		}
	}

	/** `pr`, the first of `merge`, merged: the next one of a stack is under way, or the merge is done and leaves the list. */
	#landed(merge: QueuedMerge, pr: QueuedPullRequest, merged: QueuedPullRequest[]): void {
		const rest = merge.prs.slice(1);
		// Kept before the list changes, so the change it tells carries it too.
		if (pr.newerHead) this.#newerHeads.apply({ owner: pr.owner, repo: pr.repo, number: pr.number, head: pr.head, at: this.#deps.now() });
		if (rest.length === 0) this.#edit({ op: "remove", id: merge.id });
		else this.#patch(merge.id, { prs: rest, merged: merge.merged + 1, auto: false, settling: null, state: { kind: "waiting", why: pr.newerHead ? `Merged a newer head of #${pr.number}` : `Merged #${pr.number}` } });
		merged.push(pr);
		this.#deps.onMerged(pr);
	}

	#find(id: string): QueuedMerge | undefined {
		return this.#file.value.find(merge => merge.id === id);
	}

	/** Changes merge `id` as `merges.json` has it now; whether it is still listed, which a cancel from a server beside this one ends. */
	#patch(id: string, change: Partial<Omit<QueuedMerge, "id">>): boolean {
		this.#reload();
		if (!this.#find(id)) return false;
		this.#edit({ op: "patch", id, change });
		return true;
	}

	/** Applies `edit` to the list as the file has it; whether it changed it. */
	#edit(edit: QueueEdit): boolean {
		this.#reload();
		const changed = this.#file.apply(edit);
		if (changed) this.#deps.onChange();
		return changed;
	}

	/** Reads `merges.json` and `merged-newer-heads.json` again, and tells of a change a server beside this one saved. */
	#reload(): void {
		const before = JSON.stringify([this.#file.value, this.#newerHeads.value]);
		this.#file.reload();
		this.#newerHeads.reload();
		if (JSON.stringify([this.#file.value, this.#newerHeads.value]) !== before) this.#deps.onChange();
	}
}
