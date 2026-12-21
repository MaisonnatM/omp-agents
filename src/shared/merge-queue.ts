/** Merges the server carries out once GitHub allows them: one pull request, or a stack bottom first. */
import { arrayOf, fields, type Guard, isNumber, isString, nullable, oneOf, optional, tagged } from "../json";
import { type PullRequest, samePullRequest } from "./github";
import { MERGE_METHODS, type MergeMethod } from "./source-control";

/** A pull request a queued merge takes, pinned to the head commit it may merge. */
export interface QueuedPullRequest extends PullRequest {
	title: string;
	/** Its head branch. */
	branch: string;
	/** The head commit the merge may take; the queue's own update of the branch moves it, and so does a push once the queue armed GitHub's auto-merge. */
	head: string;
	/** Set once the queue took a head pushed after the merge was queued, so what it merged is newer than what was confirmed. */
	newerHead?: true;
}

/** A pull request the queue merged at a head pushed after the merge was queued, which its merged row tells. */
export interface NewerHeadMerge extends PullRequest {
	/** The head commit it merged. */
	head: string;
	/** When it merged, in ms since the epoch. */
	at: number;
}

/** A commit pushed to a branch, as a stopped merge lists it. */
export interface BranchCommit {
	sha: string;
	/** The first line of its message. */
	subject: string;
}

/** Where the branch of a manual merge moved after the merge was queued, which **Merge new head** merges. */
export interface MovedHead {
	/** The head commit the branch moved to. */
	head: string;
	/** The commits that head adds over the one queued, oldest first; `null` when GitHub could not list them. */
	commits: BranchCommit[] | null;
}

/** A merge GitHub refused to arm auto-merge for because it can merge now, whose checks that are not required failed; **Merge now** merges it at once. */
export interface MergeableNow {
	/** The names of the checks that failed, none of them required. */
	failing: string[];
}

/** Where a queued merge stands: waiting on GitHub, or stopped with the reason, where its branch moved when a push stopped it, and whether it can merge now. */
export type QueuedMergeState = { kind: "waiting"; why: string } | { kind: "failed"; why: string; moved?: MovedHead; mergeable?: MergeableNow };

/** The changes the queue asks GitHub for that a read can show only later. */
export const SETTLE_STEPS = ["retarget", "ready", "update", "arm"] as const;
export type SettleStep = (typeof SETTLE_STEPS)[number];

/** A change the queue asked GitHub for at `at`, in ms since the epoch, that no read has shown yet. */
export interface Settling {
	step: SettleStep;
	at: number;
}

export interface QueuedMerge {
	id: string;
	method: MergeMethod;
	/** The branch every pull request of it lands in: the bottom one's base when it was queued. */
	base: string;
	/** The pull requests still to merge, bottom first; the first is the one under way. */
	prs: QueuedPullRequest[];
	/** How many of its pull requests merged already. */
	merged: number;
	/** Whether the queue armed GitHub's auto-merge on the first. */
	auto: boolean;
	/** The last change the queue asked GitHub for on the first, until a read shows it; `null` when none is still to show. */
	settling: Settling | null;
	state: QueuedMergeState;
	/**
	 * Set on a merge queued with **Merge when approved**: before each step it follows the pull request's branch and waits
	 * until it is out of draft, approved, and its checks pass; a close drops it. Absent on any other merge.
	 */
	whenApproved?: true;
}

/** The body of `PUT /api/merge-queue`: queue a pull request, or a stack in any order, or cancel a queued merge. */
export type MergeQueueChange =
	| {
			op: "add";
			method: MergeMethod;
			/** `head` is the commit the confirmation showed, `null` for one the server pins as it queues it. */
			prs: (PullRequest & { head: string | null })[];
			/** **Merge when approved**: one pull request, merged once it is approved and its checks pass; a close drops it. */
			whenApproved?: boolean;
	  }
	| { op: "cancel"; id: string }
	/** **Merge new head**: a merge stopped because its branch moved goes on with the head the branch moved to, its method unchanged. */
	| { op: "merge-new-head"; id: string }
	/** **Merge now**: a merge stopped because GitHub can merge it now, with checks that are not required failing, merges at once with its method. */
	| { op: "merge-now"; id: string };

/** The answer to `PUT /api/merge-queue`: the queued merges after the change, and the pull requests it merged on the way, which leave the list. */
export interface MergeQueueAnswer {
	merges: QueuedMerge[];
	merged: QueuedPullRequest[];
}

const isQueuedPullRequest = fields<QueuedPullRequest>({
	owner: isString,
	repo: isString,
	number: isNumber,
	title: isString,
	branch: isString,
	head: isString,
	newerHead: optional((value): value is true => value === true),
});

/** A queued merge as `merges.json` keeps it. */
export const isQueuedMerge: Guard<QueuedMerge> = fields<QueuedMerge>({
	id: isString,
	method: oneOf(MERGE_METHODS),
	base: isString,
	prs: arrayOf(isQueuedPullRequest),
	merged: isNumber,
	auto: (value): value is boolean => typeof value === "boolean",
	settling: nullable(fields<Settling>({ step: oneOf(SETTLE_STEPS), at: isNumber })),
	state: tagged<QueuedMergeState, "kind">("kind", {
		waiting: { why: isString },
		failed: {
			why: isString,
			moved: optional(fields<MovedHead>({ head: isString, commits: nullable(arrayOf(fields<BranchCommit>({ sha: isString, subject: isString }))) })),
			mergeable: optional(fields<MergeableNow>({ failing: arrayOf(isString) })),
		},
	}),
	whenApproved: optional((value): value is true => value === true),
});

/** A record of `merged-newer-heads.json`. */
export const isNewerHeadMerge: Guard<NewerHeadMerge> = fields<NewerHeadMerge>({ owner: isString, repo: isString, number: isNumber, head: isString, at: isNumber });

/** The record that the queue merged `pr` at a newer head than the one queued, if it did. */
export const newerHeadMergeOf = (list: readonly NewerHeadMerge[], pr: PullRequest): NewerHeadMerge | undefined => list.find(merged => samePullRequest(merged, pr));

/** The queued merge that takes `pr`, if any. */
export const queuedMergeOf = (merges: readonly QueuedMerge[], pr: PullRequest): QueuedMerge | undefined => merges.find(merge => merge.prs.some(queued => samePullRequest(queued, pr)));

/** Whether `merge` is a **Merge when approved** merge that has not stopped, which the pull request's row and header show. */
export const awaitsApproval = (merge: QueuedMerge): boolean => merge.whenApproved === true && merge.state.kind !== "failed";
