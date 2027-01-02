import { useMemo, useState } from "react";
import type { ThreadLink } from "../src/shared/threads";
import { latestSession, listedViews, type MachineGroup, machineGroups, remoteInWorkspace, type RosterSections, rosterSections, searchHosts, searchSessions, sidebarSessions, waitingCount } from "./sessions";
import { machinesStore, useConversationHits } from "./reads";
import { isPhonePage } from "./api";
import type { MachineView } from "../src/shared/machines";
import type { RosterHost, View } from "../src/shared/sessions";
import type { WorkspaceScope } from "./use-workspace-scope";
import { withoutThreads } from "./threads";

/** The roster's lists and the state that shapes them. */
export interface SessionLists {
	/** What the search field holds. */
	query: string;
	setQuery: (query: string) => void;
	/** The selected workspace's sessions that match `query`, paired machines' included, by what they need. */
	sections: RosterSections;
	/** The views of `sections`, in the order the sidebar shows them. */
	listed: View[];
	/** Live sessions in the selected workspace that wait on your move. */
	waiting: number;
	/** The session the Sessions tab opens when no pane shows one, from the selected workspace's rows before the search; `null` for none. */
	latest: View | null;
	/** The paired machines, each with its live sessions. */
	machines: MachineGroup[];
}

const NO_MACHINES: readonly MachineView[] = [];

/**
 * The sidebar's sessions for the selected workspace, or every workspace, and its search, sorted by what they need with
 * `remoteHosts`, the paired machines' sessions. A thread lists under the reply it started on rather than as a row,
 * unless its parent session is not listed. The sessions `inInbox` names, stopped ones whose request waits in the Inbox,
 * list there alone, but a search still finds them. `routineIds` and `repairIds` name the sessions routine runs and
 * repair actions started.
 */
export function useSessionLists(
	{ visible, workspace, workspaces }: Pick<WorkspaceScope, "visible" | "workspace" | "workspaces">,
	remoteHosts: readonly RosterHost[],
	threads: readonly ThreadLink[],
	inInbox: ReadonlySet<string>,
	routineIds: ReadonlySet<string>,
	repairIds: ReadonlySet<string>,
): SessionLists {
	const [query, setQuery] = useState("");
	const rows = useMemo(() => withoutThreads(visible.hosts, visible.past, threads), [visible, threads]);
	const searching = query.trim() !== "";
	const past = useMemo(() => (searching ? rows.past : rows.past.filter(({ sessionId }) => !inInbox.has(sessionId))), [rows, searching, inInbox]);
	const workspaceLists = useMemo(() => sidebarSessions(rows.hosts, past, workspace), [rows, past, workspace]);
	const hits = useConversationHits(query.trim());
	const said = useMemo<ReadonlySet<string>>(() => new Set(hits.map(hit => hit.sessionId)), [hits]);
	const searched = useMemo(() => searchSessions(workspaceLists, query, said), [workspaceLists, query, said]);
	const remote = useMemo(() => {
		const inWorkspace = remoteInWorkspace(remoteHosts, workspaces.find(({ cwd }) => cwd === workspace) ?? null);
		return searching ? searchHosts(inWorkspace, query, said) : inWorkspace;
	}, [remoteHosts, workspaces, workspace, searching, query, said]);
	const sections = useMemo(() => rosterSections(searched, remote, routineIds, repairIds), [searched, remote, routineIds, repairIds]);
	const listed = useMemo(() => listedViews(sections), [sections]);
	const waiting = useMemo(() => waitingCount(workspaceLists), [workspaceLists]);
	const latest = useMemo(() => latestSession(workspaceLists), [workspaceLists]);
	// Settings › Machines' list, which only the main token reads, adds each machine on another build that lists no sessions.
	const machineViews = machinesStore.usePolling(null, !isPhonePage()).read?.data ?? NO_MACHINES;
	const machines = useMemo(() => machineGroups(remoteHosts, machineViews), [remoteHosts, machineViews]);
	return useMemo(() => ({ query, setQuery, sections, listed, waiting, latest, machines }), [query, sections, listed, waiting, latest, machines]);
}
