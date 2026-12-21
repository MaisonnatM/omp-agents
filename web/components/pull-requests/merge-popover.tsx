import { IconLayersTwo, IconMerged } from "central-icons";
import type { ReactElement } from "react";
import { Radio, RadioGroup, RadioIndicator } from "@ui-sdk/react/radio";
import { mergesNow, type PullRequest, type PullRequestDetail, pullRequestName, type StackedPullRequest } from "../../../src/shared/github";
import { shortCommit } from "../../../src/shared/dashboard-update";
import type { MergeableNow, MovedHead, QueuedMerge } from "../../../src/shared/merge-queue";
import { MERGE_METHOD_LABELS, type MergeMethod } from "../../../src/shared/source-control";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import { useRead } from "../../reads";
import type { Action } from "../../use-action";
import { useMergeController, useMergeNewHead, useMergeNow } from "./use-merge-controller";

/** What a merge of `pr` needs, read from GitHub only while its confirmation is `open`, for a place that holds no details of it. */
export const useMergeTarget = (pr: PullRequest, open: boolean) =>
	useRead<PullRequestDetail>(open ? `/api/pull-request?${new URLSearchParams({ owner: pr.owner, repo: pr.repo, number: String(pr.number) })}` : null);

/** What a merge needs from GitHub: where it lands, the head it is pinned to, the methods allowed, and whether it can merge now. */
export type MergeTarget = Pick<PullRequestDetail, "base" | "headOid" | "mergeMethods" | "mergeState" | "checks">;

/** Why `target` cannot merge now, said after its name. */
function waitReason({ mergeState, checks, base }: MergeTarget): string {
	if (mergeState === "behind") return `is behind ${base}, so its branch is updated first`;
	if (checks === "pending") return "has checks still running";
	if (mergeState === "blocked") return "waits on a review or a rule of its base branch";
	return "is still being checked by GitHub";
}

/** Where a queued merge stands, in a line: the pull request under way and what it waits on, or why it stopped. */
export function queuedMergeText(merge: QueuedMerge): string {
	const [pr] = merge.prs;
	const total = merge.merged + merge.prs.length;
	const place = total > 1 ? ` (${merge.merged} of ${total} merged)` : "";
	switch (merge.state.kind) {
		case "waiting":
			return merge.whenApproved ? `Merging #${pr?.number ?? "?"} once approved: ${merge.state.why}.` : `Merging #${pr?.number ?? "?"} when ready${place}: ${merge.state.why}.`;
		case "failed": {
			const failing = merge.state.mergeable?.failing ?? [];
			return `Stopped at #${pr?.number ?? "?"}${place}: ${merge.state.why}${failing.length > 0 ? ` Failed: ${failing.join(", ")}.` : ""}`;
		}
		default: {
			const unhandled: never = merge.state;
			return unhandled;
		}
	}
}

/** A queued merge's line and its **Cancel**, or **Dismiss** once it stopped; a merge a push stopped also lists the new commits, with **Merge new head**, and one GitHub can merge now offers **Merge now**. */
export function QueuedMergeNote({ merge, cancel }: { merge: QueuedMerge; cancel: Action<[]> }) {
	const moved = merge.state.kind === "failed" ? merge.state.moved : undefined;
	const mergeable = merge.state.kind === "failed" ? merge.state.mergeable : undefined;
	return (
		<div className="space-y-2 text-[13px]">
			<div className="flex items-start gap-2">
				<p role={merge.state.kind === "failed" ? "alert" : "status"} className={merge.state.kind === "failed" ? "flex-1 text-destructive-foreground" : "flex-1 text-muted-foreground"}>
					{queuedMergeText(merge)}
				</p>
				<Button variant="ghost" size="compact" loading={cancel.pending} onClick={() => cancel.run()}>
					{merge.state.kind === "failed" ? "Dismiss" : "Cancel"}
				</Button>
			</div>
			{moved && <MovedHeadNote merge={merge} moved={moved} />}
			{mergeable && <MergeableNowNote merge={merge} mergeable={mergeable} />}
		</div>
	);
}

/** The checks that are not required and failed on a merge GitHub can merge now, and **Merge now**, which merges it at once with the same method. */
function MergeableNowNote({ merge, mergeable }: { merge: QueuedMerge; mergeable: MergeableNow }) {
	const mergeNow = useMergeNow(merge);
	return (
		<>
			{mergeable.failing.length > 0 && (
				<ul aria-label="Failing checks that are not required" className="max-h-40 space-y-1 overflow-y-auto">
					{mergeable.failing.map(name => (
						<li key={name} className="truncate text-muted-foreground">
							{name}
						</li>
					))}
				</ul>
			)}
			<Button variant="secondary" size="compact" leadingIcon={IconMerged} loading={mergeNow.pending} onClick={() => mergeNow.run()}>
				Merge now ({MERGE_METHOD_LABELS[merge.method].toLowerCase()})
			</Button>
		</>
	);
}

/** The commits a push added to a stopped merge's branch, and **Merge new head**, which merges the head they end on with the same method. */
function MovedHeadNote({ merge, moved }: { merge: QueuedMerge; moved: MovedHead }) {
	const mergeNewHead = useMergeNewHead(merge);
	return (
		<>
			{moved.commits === null ? (
				<p className="text-muted-foreground">GitHub could not list the new commits; review them on GitHub.</p>
			) : (
				<ul aria-label="New commits" className="max-h-40 space-y-1 overflow-y-auto">
					{moved.commits.map(commit => (
						<li key={commit.sha} className="flex min-w-0 gap-2">
							<code className="shrink-0 text-muted-foreground">{shortCommit(commit.sha)}</code>
							<span className="truncate">{commit.subject}</span>
						</li>
					))}
				</ul>
			)}
			<Button variant="secondary" size="compact" leadingIcon={IconMerged} loading={mergeNewHead.pending} onClick={() => mergeNewHead.run()}>
				Merge new head
			</Button>
		</>
	);
}

/** What the trigger shows: the method the merge starts with, the queued merge that takes it, and whether the server is taking one now. */
export interface MergeTrigger {
	method: MergeMethod | null;
	queued: QueuedMerge | undefined;
	pending: boolean;
}

export interface MergePopoverProps {
	/** The pull request to merge: the bottom one of `stack`, when it merges a stack. */
	pr: PullRequest;
	/** The stack to merge, top first as its rail lists it; absent to merge `pr` alone. */
	stack?: StackedPullRequest[];
	/** What the merge needs from GitHub; `null` while it is read. */
	target: MergeTarget | null;
	/** Why `target` could not be read, if it could not. */
	error?: string | null;
	/** The server took the merge, whether it merged at once or waits. */
	onQueued?: () => void;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** The trigger's tooltip, if any. */
	tooltip?: string;
	/** Which edge of the trigger the confirmation lines up with. */
	align?: "start" | "end";
	children: (trigger: MergeTrigger) => ReactElement;
}

/**
 * Merges on GitHub with the method Settings starts it on, after a confirmation that can switch the method, through the
 * server's merge queue, which merges once GitHub allows it, pinned to the head the confirmation showed; while queued, the
 * confirmation says where it stands and cancels it.
 */
export function MergePopover({ pr, stack, target, error = null, onQueued, open, onOpenChange, tooltip, align = "end", children }: MergePopoverProps) {
	const { allowed, method, pick, queued, merging, merge, cancel } = useMergeController({ pr, stack, target, onQueued });
	// Only the wording follows whether GitHub merges it now; the queue decides what the merge does.
	const later = stack !== undefined || (target !== null && !mergesNow(target));
	const confirm = (): void => {
		onOpenChange(false);
		merge();
	};
	const trigger = <PopoverTrigger render={children({ method, queued, pending: merging })} />;
	const question = (): ReactElement => {
		if (target === null)
			return (
				<p role={error ? "alert" : undefined} className="text-[13px] text-muted-foreground">
					{error ?? "Reading the pull request…"}
				</p>
			);
		if (stack)
			return (
				<p className="text-[13px] text-pretty">
					Merge the {stack.length} pull requests of this stack into <span className="font-mono">{target.base}</span>, bottom first? Each waits for the one below it, then is retargeted and updated as GitHub requires; the first failure stops the rest.
				</p>
			);
		if (later)
			return (
				<p className="text-[13px] text-pretty">
					{pullRequestName(pr)} {waitReason(target)}. Merge it into <span className="font-mono">{target.base}</span> once it is ready? The dashboard waits for it, even with this page closed.
				</p>
			);
		return (
			<p className="text-[13px] text-pretty">
				Merge {pullRequestName(pr)} into <span className="font-mono">{target.base}</span> on GitHub?
			</p>
		);
	};
	return (
		<Popover open={open} onOpenChange={onOpenChange}>
			{tooltip ? (
				<Tooltip content={queued ? queuedMergeText(queued) : tooltip} forceOpen={open ? false : undefined}>
					{trigger}
				</Tooltip>
			) : (
				trigger
			)}
			<PopoverContent align={align} className="w-72 space-y-3 p-3">
				{queued ? (
					<QueuedMergeNote merge={queued} cancel={cancel} />
				) : (
					<>
						{question()}
						{target && allowed.length === 0 && <p className="text-[13px] text-muted-foreground">The repository allows no merge method.</p>}
						{allowed.length > 1 && method && (
							<RadioGroup aria-label="Merge method" value={method} onValueChange={value => { const candidate = allowed.find(each => each === value); if (candidate) pick(candidate); }} className="space-y-1">
								{allowed.map(candidate => (
									<label key={candidate} className="flex cursor-pointer items-center gap-2 text-[13px]">
										<Radio value={candidate} className="flex size-3.5 items-center justify-center rounded-full shadow-[0_0_0_1px_var(--border)] outline-none focus-visible:ring-2 focus-visible:ring-ring data-[checked]:bg-primary">
											<RadioIndicator className="size-1.5 rounded-full bg-background" />
										</Radio>
										{MERGE_METHOD_LABELS[candidate]}
									</label>
								))}
							</RadioGroup>
						)}
						<div className="flex justify-end gap-2">
							<Button variant="ghost" size="compact" onClick={() => onOpenChange(false)}>
								Cancel
							</Button>
							<Button variant="primary" size="compact" leadingIcon={stack ? IconLayersTwo : IconMerged} disabled={method === null} loading={merging} onClick={confirm}>
								{method ? MERGE_METHOD_LABELS[method] : "Merge"}
								{later && " when ready"}
							</Button>
						</div>
					</>
				)}
			</PopoverContent>
		</Popover>
	);
}
