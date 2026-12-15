import { useCallback, useMemo, useRef, useState } from "react";
import type { Project } from "../src/shared/projects";
import type { ThreadLink } from "../src/shared/threads";
import { latestSession, listedViews, liveRows, type MachineGroup, machineGroups, type ProjectGroup, projectGroups, recentRows, searchSessions, type SidebarSessions, sidebarSessions, waitingCount } from "./sessions";
import type { PinChange } from "../src/shared/pins";
import { machinesStore, useConversationHits } from "./reads";
import { isPhonePage } from "./api";
import type { MachineView } from "../src/shared/machines";
import { conversationView, type PastSession, type RosterHost, type View } from "../src/shared/sessions";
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
	/** The selected workspace's archived conversations that match `query`, which no other list holds: those omp runs, then the others, last active first. */
	archived: (RosterHost | PastSession)[];
}

const NONE: ReadonlySet<string> = new Set();
const NO_MACHINES: readonly MachineView[] = [];

/**
 * The sidebar's session lists, the selected workspace's or every workspace's in one, its search, and the server's pins, which
 * `changePins` changes, with the sessions of the open `projects` in their project's group. An `archived` conversation
 * lists only in `archived`, never pinned nor in a project. A thread lists under the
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
	const split = useMemo(() => {
		const isArchived = (row: { sessionId: string }) => archived.has(row.sessionId);
		const kept = (row: { sessionId: string }) => !archived.has(row.sessionId);
		return {
			kept: { hosts: rows.hosts.filter(kept), past: rows.past.filter(kept) },
			archived: { hosts: rows.hosts.filter(isArchived), past: rows.past.filter(isArchived) },
		};
	}, [rows, archived]);
	const allLists = useMemo(() => sidebarSessions(split.kept.hosts, split.kept.past, null, pinned), [split, pinned]);
	// The sidebar shows the selected workspace's; the waiting count and the latest session count every workspace's.
	const everyList = useMemo(
		() => (workspace === null ? allLists : sidebarSessions(split.kept.hosts, split.kept.past, workspace, pinned)),
		[split, workspace, pinned, allLists],
	);
	const hits = useConversationHits(query.trim());
	const said = useMemo<ReadonlySet<string>>(() => new Set(hits.map(hit => hit.sessionId)), [hits]);
	const searched = useMemo(() => searchSessions(everyList, query, said), [everyList, query, said]);
	const archivedRows = useMemo(() => {
		const found = searchSessions(sidebarSessions(split.archived.hosts, split.archived.past, workspace, NONE), query, said);
		return recentRows(liveRows(found), found.past);
	}, [split, workspace, query, said]);
	const { groups: projects, rest: lists } = useMemo(() => projectGroups(searched, openProjects), [searched, openProjects]);
	const live = useMemo(() => liveRows(lists), [lists]);
	const listed = useMemo(() => [...listedViews(lists, projects, live), ...archivedRows.map(row => conversationView(row.sessionId))], [lists, projects, live, archivedRows]);
	const waiting = useMemo(() => waitingCount(allLists), [allLists]);
	const latest = useMemo(() => latestSession(allLists), [allLists]);
	// Settings › Machines' list, which only the main token reads, adds each machine on another build that lists no sessions.
	const machineViews = machinesStore.usePolling(null, !isPhonePage()).read?.data ?? NO_MACHINES;
	const machines = useMemo(() => machineGroups(remoteHosts, machineViews), [remoteHosts, machineViews]);
	return useMemo(
		() => ({ pinned, togglePin, query, setQuery, lists, projects, live, listed, waiting, latest, machines, archived: archivedRows }),
		[pinned, togglePin, query, lists, projects, live, listed, waiting, latest, machines, archivedRows],
	);
}
