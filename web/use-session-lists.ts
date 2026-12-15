import { useCallback, useMemo, useRef, useState } from "react";
import type { Project } from "../src/shared/projects";
import type { ThreadLink } from "../src/shared/threads";
import { latestSession, listedViews, type MachineGroup, machineGroups, type ProjectGroup, projectGroups, searchSessions, type SidebarSessions, sidebarSessions, waitingCount, type WorkspaceGroup, workspaceGroups } from "./sessions";
import type { PinChange } from "../src/shared/pins";
import { machinesStore, useConversationHits } from "./reads";
import { isPhonePage } from "./api";
import type { MachineView } from "../src/shared/machines";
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
	/** The selected workspace's sessions that match `query`, less those in a project, which `projects` holds. */
	lists: SidebarSessions;
	/** The open projects, each with its sessions the sidebar lists, as the roster groups them. */
	projects: ProjectGroup[];
	/** The live sessions of `lists` by workspace, as the roster groups them. */
	groups: WorkspaceGroup[];
	/** The views of `lists`, in the order the sidebar shows them. */
	listed: View[];
	/** Live sessions in the selected workspace that wait on your move. */
	waiting: number;
	/** The session the Sessions tab opens when no pane shows one, from the selected workspace's rows before the search; `null` for none. */
	latest: View | null;
	/** The paired machines' sessions, each machine's under its name, apart from this computer's workspaces. */
	machines: MachineGroup[];
}

const NO_MACHINES: readonly MachineView[] = [];

/**
 * The sidebar's session lists for the selected workspace, or every workspace, its search, and the server's pins, which
 * `changePins` changes, with the sessions of the open `projects` in their project's group. A thread lists under the
 * reply it started on rather than as a row, unless its parent session is not listed. `remoteHosts`, the paired
 * machines' sessions, list apart in one group per machine.
 */
export function useSessionLists(
	{ visible, workspace, workspaces }: Pick<WorkspaceScope, "visible" | "workspace" | "workspaces">,
	remoteHosts: readonly RosterHost[],
	pins: string[],
	changePins: (change: PinChange) => void,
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
	const workspaceLists = useMemo(() => sidebarSessions(rows.hosts, rows.past, workspace, pinned), [rows, workspace, pinned]);
	const hits = useConversationHits(query.trim());
	const said = useMemo<ReadonlySet<string>>(() => new Set(hits.map(hit => hit.sessionId)), [hits]);
	const searched = useMemo(() => searchSessions(workspaceLists, query, said), [workspaceLists, query, said]);
	const { groups: projects, rest: lists } = useMemo(() => projectGroups(searched, openProjects), [searched, openProjects]);
	const shownWorkspaces = useMemo(() => (workspace === null ? workspaces : workspaces.filter(({ cwd }) => cwd === workspace)), [workspace, workspaces]);
	const groups = useMemo(() => workspaceGroups(lists, shownWorkspaces), [lists, shownWorkspaces]);
	const listed = useMemo(() => listedViews(lists, projects, groups), [lists, projects, groups]);
	const waiting = useMemo(() => waitingCount(workspaceLists), [workspaceLists]);
	const latest = useMemo(() => latestSession(workspaceLists), [workspaceLists]);
	// Settings › Machines' list, which only the main token reads, adds each machine on another build that lists no sessions.
	const machineViews = machinesStore.usePolling(null, !isPhonePage()).read?.data ?? NO_MACHINES;
	const machines = useMemo(() => machineGroups(remoteHosts, machineViews), [remoteHosts, machineViews]);
	return useMemo(() => ({ pinned, togglePin, query, setQuery, lists, projects, groups, listed, waiting, latest, machines }), [pinned, togglePin, query, lists, projects, groups, listed, waiting, latest, machines]);
}
