/** Settings › Archived conversations, as ChatGPT's Settings › Archived chats: each archived conversation to open, unarchive, or delete, and Archive all and Delete all archived. */
import { errorText } from "../../../src/json";
import { conversationView, type PastSession, type RosterHost } from "../../../src/shared/sessions";
import { Button } from "@/components/ui/button";
import { age, hostLabel, pastLabel } from "../../labels";
import { CONFIRM_DELETE } from "../../session-actions";
import { archiveAll, type ArchivedConversations, type ConversationRow, deletable, useArchivedConversations } from "../../use-archived-conversations";
import { useInlineConfirm } from "../../use-inline-confirm";
import { useMinute } from "../../use-minute";
import { useDashboardActions } from "../dashboard-context";
import { toasts } from "../toaster";

/** What the section's buttons do, each by session id but the two that act on every listed conversation. */
export interface ArchivedActions {
	open: (sessionId: string) => void;
	unarchive: (sessionId: string) => void;
	delete: (sessionId: string) => void;
	archiveAll: () => void;
	deleteAll: () => void;
}

const lastActiveAt = (row: ConversationRow): number => ("instanceId" in row ? row.lastActivityAt : row.modifiedAt);

/** The section's content for `conversations`, whose buttons run `actions`; Delete, Archive all, and Delete all archived run on a second click. */
export function ArchivedList({ conversations: { archived, unarchived }, actions }: { conversations: ArchivedConversations; actions: ArchivedActions }) {
	const confirm = useInlineConfirm("settings-archived");
	const now = useMinute();
	const deletableCount = archived.filter(deletable).length;
	return (
		<div className="space-y-6">
			<div className="flex flex-wrap items-center gap-2">
				<Button variant="outline" size="compact" disabled={unarchived.length === 0} {...confirm.props("archive-all", actions.archiveAll)}>
					{confirm.isArmed("archive-all") ? `Archive ${unarchived.length} ${unarchived.length === 1 ? "conversation" : "conversations"}?` : "Archive all"}
				</Button>
				<Button variant="destructive-outline" size="compact" disabled={deletableCount === 0} {...confirm.props("delete-all", actions.deleteAll)}>
					{confirm.isArmed("delete-all") ? `Delete ${deletableCount} for good?` : "Delete all archived"}
				</Button>
			</div>
			{archived.length === 0 ? (
				<p className="text-sm text-muted-foreground">No archived conversations.</p>
			) : (
				<ul aria-label="Archived conversations" className="divide-y divide-border border-y border-border">
					{archived.map(row => {
						const title = "instanceId" in row ? hostLabel(row) : pastLabel(row);
						const deleteId = `delete:${row.sessionId}`;
						return (
							<li key={row.sessionId} className="flex items-center gap-3 py-2">
								<div className="min-w-0 flex-1">
									<p className="truncate text-sm font-medium">{title}</p>
									<p className="truncate text-xs text-muted-foreground">
										{row.cwdDisplay} · {age(lastActiveAt(row), { now })} ago
									</p>
								</div>
								<Button variant="ghost" size="xs" aria-label={`Open ${title}`} onClick={() => actions.open(row.sessionId)}>
									Open
								</Button>
								<Button variant="ghost" size="xs" aria-label={`Unarchive ${title}`} onClick={() => actions.unarchive(row.sessionId)}>
									Unarchive
								</Button>
								{deletable(row) && (
									<Button variant="destructive-outline" size="xs" aria-label={`Delete ${title}`} {...confirm.props(deleteId, () => actions.delete(row.sessionId))}>
										{confirm.isArmed(deleteId) ? CONFIRM_DELETE : "Delete"}
									</Button>
								)}
							</li>
						);
					})}
				</ul>
			)}
		</div>
	);
}

/** The visible `sessions`' archived conversations, with the dashboard's actions on them. */
export function ArchivedTab({ sessions }: { sessions: { hosts: RosterHost[]; past: PastSession[] } }) {
	const { open, request, changeArchived, end } = useDashboardActions();
	const conversations = useArchivedConversations(sessions);
	const deleteSession = (sessionId: string): void =>
		void request({ t: "delete-session", sessionId }).catch((error: unknown) => toasts({ title: "Could not delete the conversation", description: errorText(error) }));
	const actions: ArchivedActions = {
		open: sessionId => open(conversationView(sessionId), "replace"),
		unarchive: sessionId => changeArchived({ op: "unarchive", sessionIds: [sessionId] }),
		delete: deleteSession,
		archiveAll: () => {
			const { change, end: ending } = archiveAll(conversations.unarchived);
			changeArchived(change);
			for (const instanceId of ending) void end(instanceId);
		},
		deleteAll: () => {
			for (const row of conversations.archived) if (deletable(row)) deleteSession(row.sessionId);
		},
	};
	return <ArchivedList conversations={conversations} actions={actions} />;
}
