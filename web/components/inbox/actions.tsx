/**
 * The actions an Inbox row shows while you point at it or tab into it: **Archive session** on a session, **Clear** on a
 * program, and on a pull request the quick action that hands its move to an agent, **Approve**, and **Merge**, as the
 * Pull requests page offers them.
 * The reader's bar adds the menu of every quick action that applies to the pull request.
 */
import { IconArchive, IconCheckmark1, IconMerged, IconPlay, IconTrashCan } from "central-icons";
import { useState } from "react";
import { pullRequestActions } from "../../../src/pull-request-actions";
import { type PullRequestSummary, pullRequestName } from "../../../src/shared/github";
import type { MoveId } from "../../../src/shared/moves";
import { canApprove } from "../../../src/shared/review-drafts";
import type { RosterHost } from "../../../src/shared/sessions";
import { Button } from "@/components/ui/button";
import { QUICK_TOOLTIP_DELAY, Tooltip } from "@/components/ui/tooltip";
import { activityControl } from "../../activity";
import type { InboxItem } from "../../inbox-model";
import { CONFIRM_PRIVATE_END } from "../../labels";
import { readPinnedSkill } from "../../pinned-skill";
import { listedPullRequest, moveAction } from "../../pull-requests-model";
import { pendingOf, pullRequestStart, QUICK_ACTIONS, type QuickActionId } from "../../quick-actions";
import { pullRequestsStore, writePullRequest } from "../../reads";
import { sharedChecksInList } from "../../shared-red-checks";
import { isPrivateHost } from "../../sessions";
import { useAction } from "../../use-action";
import { useInlineConfirm } from "../../use-inline-confirm";
import { useDashboardActions, useDashboardStatus } from "../dashboard-context";
import { MergePopover, useMergeTarget } from "../pull-requests/merge-popover";
import { QUICK_ACTION_ICON, QuickActionsMenu } from "../quick-actions";

/** **Archive session**, which ends it; a private session's, which deletes it, asks for a second click, as its header's does. */
function ArchiveButton({ host, onArchive }: { host: RosterHost; onArchive: () => void }) {
	const ending = useDashboardStatus().ending.has(host.instanceId);
	const isPrivate = isPrivateHost(host);
	const confirm = useInlineConfirm(`inbox-end:${host.instanceId}`);
	const confirming = confirm.isArmed("end");
	const label = isPrivate ? "Delete session" : "Archive session";
	return (
		<Tooltip content={label} disabled={confirming}>
			<Button
				{...activityControl("inbox.archive")}
				variant={confirming ? "destructive-outline" : "ghost"}
				size={confirming ? "compact" : "icon-compact"}
				loading={ending}
				aria-label={confirming ? CONFIRM_PRIVATE_END : label}
				{...(isPrivate ? confirm.props("end", onArchive) : { onClick: onArchive })}
			>
				<IconArchive />
				{confirming && CONFIRM_PRIVATE_END}
			</Button>
		</Tooltip>
	);
}

/** The quick action that hands `move` to an agent, **Approve** while you may approve, **Merge** when the move is to merge, and with `menu` the menu of every quick action that applies. */
function PullRequestActions({ pr, move, menu }: { pr: PullRequestSummary; move: MoveId; menu: boolean }) {
	const { start } = useDashboardActions();
	const { starts: { quick }, pullRequestsScope } = useDashboardStatus();
	const { read } = pullRequestsStore.use(pullRequestsScope);
	const cwd = read ? (listedPullRequest(read.data, pr)?.cwd ?? null) : null;
	const pending = pendingOf(quick, { kind: "pull-request", pr });
	const action = move === "merge" ? null : moveAction(pr, move);
	const approve = useAction(async () => {
		await writePullRequest(pullRequestsScope, pr, { field: "review", verdict: "approve", body: "" });
	}, "GitHub did not take the approval");
	const [merging, setMerging] = useState(false);
	const target = useMergeTarget(pr, merging);
	const run = (id: QuickActionId) => read && cwd !== null && start(pullRequestStart(pr, id, cwd, readPinnedSkill(), sharedChecksInList(read.data, pr)));
	const ActionIcon = action && QUICK_ACTION_ICON[action];
	const actionLabel = action && QUICK_ACTIONS[action].label;
	return (
		<>
			{action && ActionIcon && (
				<Tooltip content={`${actionLabel}. ${QUICK_ACTIONS[action].description}`} delayDuration={QUICK_TOOLTIP_DELAY}>
					<Button
						{...activityControl("inbox.move")}
						variant="ghost"
						size="icon-compact"
						aria-label={actionLabel ?? undefined}
						loading={pending === action}
						disabled={cwd === null || pending !== null}
						onClick={() => run(action)}
					>
						<ActionIcon />
					</Button>
				</Tooltip>
			)}
			{canApprove({ state: pr.state, byViewer: pr.role === "author" }) && !pr.viewerApproved && (
				<Tooltip content="Approve">
					<Button {...activityControl("inbox.approve")} variant="ghost" size="icon-compact" aria-label="Approve" loading={approve.pending} onClick={() => approve.run()}>
						<IconCheckmark1 />
					</Button>
				</Tooltip>
			)}
			{move === "merge" && (
				<MergePopover pr={pr} target={target.data} error={target.error} open={merging} onOpenChange={setMerging} tooltip={`Merge ${pullRequestName(pr)} on GitHub`}>
					{({ queued, pending: mergePending }) => (
						<Button {...activityControl("inbox.merge")} variant="ghost" size="icon-compact" aria-label={queued ? "Merge queued" : "Merge"} loading={mergePending} disabled={mergePending}>
							<IconMerged />
						</Button>
					)}
				</MergePopover>
			)}
			{menu && <QuickActionsMenu label="Quick actions" actions={cwd === null ? [] : pullRequestActions(pr)} pending={pending} onRun={run} />}
		</>
	);
}

/** **Clear status**, which removes a program's status from the dashboard, so it leaves the Inbox on every page; it asks for a second click, as a private session's **Delete session** does. */
function ClearButton({ id, onClear }: { id: string; onClear: () => void }) {
	const confirm = useInlineConfirm(`inbox-clear:${id}`);
	const confirming = confirm.isArmed("clear");
	return (
		<Tooltip content="Clear status" disabled={confirming}>
			<Button
				{...activityControl("inbox.clear-program")}
				variant={confirming ? "destructive-outline" : "ghost"}
				size={confirming ? "compact" : "icon-compact"}
				aria-label={confirming ? CONFIRM_CLEAR : "Clear status"}
				{...confirm.props("clear", onClear)}
			>
				<IconTrashCan />
				{confirming && CONFIRM_CLEAR}
			</Button>
		</Tooltip>
	);
}

const CONFIRM_CLEAR = "Clear status?";

/** **Resume**, which starts a stopped session again, so the reader takes your answer. */
function ResumeButton({ sessionId }: { sessionId: string }) {
	const { start } = useDashboardActions();
	const { starts: { resume } } = useDashboardStatus();
	const starting = resume?.phase === "starting";
	const resuming = starting && resume.op.sessionId === sessionId;
	return (
		<Button {...activityControl("inbox.resume")} size="compact" leadingIcon={IconPlay} loading={resuming} disabled={starting} className="mx-1 shrink-0" onClick={() => start({ kind: "resume", sessionId })}>
			Resume to answer
		</Button>
	);
}

interface InboxActionsProps {
	item: InboxItem;
	/** Ends a session's item. */
	onArchive: () => void;
	/** Removes a program's item. */
	onClear: () => void;
	menu?: boolean;
}

/** `item`'s actions: **Archive session** on a session, a paired machine's included unless it is offline; with `menu`, **Resume to answer** on a stopped one; **Clear** on a program; on a pull request, its move's quick action, **Approve**, **Merge**, and with `menu` every quick action that applies. */
export function InboxActions({ item, onArchive, onClear, menu = false }: InboxActionsProps) {
	switch (item.kind) {
		case "session":
			return item.host.machine?.lastSeenAt ? null : <ArchiveButton host={item.host} onArchive={onArchive} />;
		case "past":
			return menu ? <ResumeButton sessionId={item.session.sessionId} /> : null;
		case "program":
			return <ClearButton id={item.record.id} onClear={onClear} />;
		case "pull-request":
			return <PullRequestActions pr={item.pr} move={item.move} menu={menu} />;
		default: {
			const unhandled: never = item;
			return unhandled;
		}
	}
}
