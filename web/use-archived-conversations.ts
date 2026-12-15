/** What Settings › Archived conversations lists and changes: the archived conversations, and those Archive all archives. */
import { useContext, useMemo } from "react";
import type { ArchiveChange } from "../src/shared/archived";
import type { PastSession, RosterHost } from "../src/shared/sessions";
import { SessionListsContext, useDashboardStatus } from "./components/dashboard-context";
import { liveRows, recentRows, sidebarSessions } from "./sessions";

/** A conversation as Settings › Archived conversations lists it: one omp runs, or one it does not. */
export type ConversationRow = RosterHost | PastSession;

export interface ArchivedConversations {
	/** The archived conversations, last active first. */
	archived: ConversationRow[];
	/** The conversations the sidebar lists outside Pinned, in every visible workspace, last active first, but the running ones the server cannot stop: those Archive all archives. */
	unarchived: ConversationRow[];
}

const NONE: ReadonlySet<string> = new Set();

/** `sessions` split as {@link ArchivedConversations} lists them, by the `archived` and `pinned` session ids. */
export function archivedConversations(sessions: { hosts: RosterHost[]; past: PastSession[] }, archived: ReadonlySet<string>, pinned: ReadonlySet<string>): ArchivedConversations {
	const isArchived = (row: ConversationRow): boolean => archived.has(row.sessionId);
	const kept = (row: ConversationRow): boolean => !archived.has(row.sessionId);
	const out = sidebarSessions(sessions.hosts.filter(isArchived), sessions.past.filter(isArchived), null, NONE);
	const listed = sidebarSessions(sessions.hosts.filter(kept), sessions.past.filter(kept), null, pinned);
	return { archived: recentRows(liveRows(out), out.past), unarchived: recentRows(liveRows(listed), listed.past).filter(archivable) };
}

/** The live session of `row` the server controls, which archiving ends as a row's Archive does: a dashboard session or a terminal room shared writable; `null` for any other. */
export const endableHost = (row: ConversationRow): RosterHost | null => ("instanceId" in row && row.control.phase === "live" && !row.control.readOnly ? row : null);

/** Whether archiving `row` leaves it out of work: no omp runs it, or the server can end the one that does. */
export const archivable = (row: ConversationRow): boolean => !("instanceId" in row) || endableHost(row) !== null;

/** Whether Delete removes `row` for good: omp's own conversation, and a live one only where the server controls it. */
export const deletable = (row: ConversationRow): boolean => ("instanceId" in row ? endableHost(row) !== null : row.source === "omp");

/** What Archive all does to `rows`: archives every one, and ends the omp of each the server controls. */
export function archiveAll(rows: readonly ConversationRow[]): { change: ArchiveChange; end: string[] } {
	return {
		change: { op: "archive", sessionIds: rows.map(row => row.sessionId) },
		end: rows.flatMap(row => endableHost(row)?.instanceId ?? []),
	};
}

/** The visible `sessions` as Settings › Archived conversations lists them, by the server's archive and pins. */
export function useArchivedConversations(sessions: { hosts: RosterHost[]; past: PastSession[] }): ArchivedConversations {
	const { archived } = useDashboardStatus();
	const pinned = useContext(SessionListsContext)?.pinned ?? NONE;
	return useMemo(() => archivedConversations(sessions, archived, pinned), [sessions, archived, pinned]);
}
