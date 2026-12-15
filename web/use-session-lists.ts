import { useCallback, useMemo, useRef, useState } from "react";
import type { Project } from "../src/shared/projects";
import type { ThreadLink } from "../src/shared/threads";
import { latestSession, listedViews, liveRows, type MachineGroup, machineGroups, type ProjectGroup, projectGroups, searchSessions, type SidebarSessions, sidebarSessions, waitingCount } from "./sessions";
import type { PinChange } from "../src/shared/pins";
import { useConversationHits } from "./reads";
import type { RosterHost, View } from "../src/shared/sessions";
import type { WorkspaceScope } from "./use-workspace-scope";
import { withoutThreads } from "./threads";

/** The roster's lists and the state that shapes them. */
export interface SessionLists {
	/** The ids of the pinned sessions. */
	pinned: ReadonlySet<string>;
	/** Pin the session, or unpin it when it is pinned. */
	togglePin: (sessionId: string) => void;
	/** What the search field holds. */
	query: string;
	setQuery: (query: string) => void;
	/** The selected workspace's sessions, every workspace's while none is, that match `query`, less those in a project, which `projects` holds. */
	lists: SidebarSessions;
	/** The open projects, each with its sessions the sidebar lists, as the roster groups them. */
	projects: ProjectGroup[];
	/** The live sessions of `lists` outside Pinned, from every workspace, newest started first. */
	live: RosterHost[];
	/** The views of `lists`, in the order the sidebar shows them. */
	listed: View[];
	/** Live sessions that wait on your move. */
	waiting: number;
	/** The session the Sessions tab opens when no pane shows one, from the rows before the search; `null` for none. */
	latest: View | null;
	/** The paired machines' sessions, each machine's under its name, apart from this computer's workspaces. */
	machines: MachineGroup[];
}

/**
 * The sidebar's session lists, the selected workspace's or every workspace's in one, its search, and the server's pins, which
 * `changePins` changes, with the sessions of the open `projects` in their project's group. An `archived` conversation
 * lists only while a search finds it. A thread lists under the
 * reply it started on rather than as a row, unless its parent session is not listed. `remoteHosts`, the paired
 * machines' sessions, list apart in one group per machine.
 */
export function useSessionLists(
	{ visible, workspace }: Pick<WorkspaceScope, "visible" | "workspace">,
	remoteHosts: readonly RosterHost[],
	pins: string[],
	changePins: (change: PinChange) => void,
	archived: ReadonlySet<string>,
	openProjects: readonly Project[],
	threads: readonly ThreadLink[],
): SessionLists {
	const pinned = useMemo<ReadonlySet<string>>(() => new Set(pins), [pins]);
	const pinnedRef = useRef(pinned);
	pinnedRef.current = pinned;
	const togglePin = useCallback(
		(sessionId: string) => changePins({ op: pinnedRef.current.has(sessionId) ? "unpin" : "pin", sessionIds: [sessionId] }),
		[changePins],
	);
	const [query, setQuery] = useState("");
	const rows = useMemo(() => withoutThreads(visible.hosts, visible.past, threads), [visible, threads]);
	const searching = query.trim() !== "";
	const allLists = useMemo(() => {
		const kept = (row: { sessionId: string }) => !archived.has(row.sessionId);
		return sidebarSessions(rows.hosts.filter(kept), rows.past.filter(kept), null, pinned);
	}, [rows, archived, pinned]);
	// The sidebar shows the selected workspace's; the waiting count and the latest session count every workspace's.
	const everyList = useMemo(() => {
		if (searching) return sidebarSessions(rows.hosts, rows.past, workspace, pinned);
		if (workspace === null) return allLists;
		const kept = (row: { sessionId: string }) => !archived.has(row.sessionId);
		return sidebarSessions(rows.hosts.filter(kept), rows.past.filter(kept), workspace, pinned);
	}, [searching, rows, workspace, archived, pinned, allLists]);
	const hits = useConversationHits(query.trim());
	const said = useMemo<ReadonlySet<string>>(() => new Set(hits.map(hit => hit.sessionId)), [hits]);
	const searched = useMemo(() => searchSessions(everyList, query, said), [everyList, query, said]);
	const { groups: projects, rest: lists } = useMemo(() => projectGroups(searched, openProjects), [searched, openProjects]);
	const live = useMemo(() => liveRows(lists), [lists]);
	const listed = useMemo(() => listedViews(lists, projects, live), [lists, projects, live]);
	const waiting = useMemo(() => waitingCount(allLists), [allLists]);
	const latest = useMemo(() => latestSession(allLists), [allLists]);
	const machines = useMemo(() => machineGroups(remoteHosts), [remoteHosts]);
	return useMemo(() => ({ pinned, togglePin, query, setQuery, lists, projects, live, listed, waiting, latest, machines }), [pinned, togglePin, query, lists, projects, live, listed, waiting, latest, machines]);
}
