/** What the roster and past-session lists say about where sessions ran, and what they work on. */
import { awaitsCi, awaitsScheduled, awaitsSubagents, type EndCause, newestPastFirst, type PastSession, type RosterHost, type RowMachine, stopOf, type View, type WorkItem, worksOn } from "../src/shared/sessions";
import { inAppData, inOrder, inTempDir, type Workspace, workspaceName } from "../src/shared/workspaces";
import type { MachineView } from "../src/shared/machines";
import { everyWord } from "../src/shared/every-word";
import { needsYou, rowStatusOf } from "./attention";

/** A working directory outside the temp directories, and not one Settings → Workspaces hid. */
export function discoverableCwd(cwd: string, hidden: ReadonlySet<string>): boolean {
	return !hidden.has(cwd) && !inTempDir(cwd);
}

/** The running sessions that work on `item`: their tool calls named it, or a quick action on it started them. */
export const sessionsOn = (item: WorkItem, hosts: RosterHost[]): RosterHost[] => hosts.filter(host => worksOn(host, item));

/** The workspace a session counts in: its repository's main checkout when it ran in a linked worktree, else the directory it ran in. */
export const workspaceOf = (row: { cwd: string; cwdDisplay: string; workspace: Workspace | null }): Workspace => row.workspace ?? { cwd: row.cwd, cwdDisplay: row.cwdDisplay };

/** The directory of the workspace a session counts in, {@link workspaceOf}'s `cwd`. */
export const workspaceCwd = (row: { cwd: string; workspace: Workspace | null }): string => row.workspace?.cwd ?? row.cwd;

/** What a window shows: the workspace selected in it. */
export interface WindowScope {
	/** The workspace `cwd` the sidebar and the Pull requests page show, `null` for all workspaces. */
	workspace: string | null;
}

/** Ending session `host` deletes it with everything it wrote, as for a private session this dashboard started. */
export const isPrivateHost = (host: RosterHost | null | undefined): boolean => host?.source === "dashboard" && host.private;

/**
 * The sessions the sidebar, the palette, and the pages list: none in a temporary directory and none counting in a hidden workspace.
 */
export function discoverableSessions(hosts: RosterHost[], past: PastSession[], hidden: ReadonlySet<string>): { hosts: RosterHost[]; past: PastSession[] } {
	const shown = (row: RosterHost | PastSession): boolean => discoverableCwd(row.cwd, hidden) && !hidden.has(workspaceCwd(row));
	return { hosts: hosts.filter(shown), past: past.filter(shown) };
}


/**
 * The workspace a started or picked session switches to, so it stays listed: `cwd`, the workspace it counts in. `null` keeps the current
 * workspace; a temporary or hidden directory is not a switch.
 */
export function workspaceSwitch(workspace: string | null, cwd: string, hidden: ReadonlySet<string>): string | null {
	if (workspace === null || cwd === workspace || !discoverableCwd(cwd, hidden)) return null;
	return cwd;
}

const newestFirst = (a: RosterHost, b: RosterHost): number => b.startedAt - a.startedAt;

/**
 * The session the focused pane follows a picked workspace into: its most recently started running one, unless `shownWorkspace`,
 * the workspace of the session the pane shows, is `cwd` already. `null` for All workspaces, or when no session runs there.
 */
export function workspaceSession(cwd: string | null, hosts: RosterHost[], shownWorkspace: string | undefined): View | null {
	if (cwd === null || shownWorkspace === cwd) return null;
	const newest = hosts.filter(host => workspaceCwd(host) === cwd).toSorted(newestFirst)[0];
	return newest ? { kind: "live", instanceId: newest.instanceId, agentId: null } : null;
}

/**
 * Where a new session starts unless the user picks another directory: `workspace` when one is selected, else the workspace of the
 * open session, of the newest live one, or of the newest past one.
 * With `workspace` selected, it is the directory of one of its sessions, so a linked worktree hands on its repository's main checkout.
 */
export function defaultCwd(view: View | null, hosts: RosterHost[], past: PastSession[], { workspace }: WindowScope): string {
	const open =
		view?.kind === "live"
			? hosts.find(host => host.instanceId === view.instanceId)
			: past.find(session => session.sessionId === view?.sessionId);
	const rows = [...(open ? [open] : []), ...hosts.toSorted(newestFirst), ...past];
	// Sessions from old omp versions recorded no directory.
	const chosen = rows.find(row => row.cwdDisplay && (workspace === null || workspaceCwd(row) === workspace));
	return chosen ? workspaceOf(chosen).cwdDisplay : "~";
}

/**
 * The workspaces sessions count in, live ones first, then past ones newest first, then the ones Settings → Workspaces added,
 * with the ones it put in `order` before all of them. A session in a gone directory, or in an app's own data, adds none. The
 * settings page reads a workspace from one.
 */
export function listWorkspaces(hosts: RosterHost[], past: PastSession[], added: readonly Workspace[], order: readonly string[]): Workspace[] {
	const byCwd = new Map<string, string>();
	const ran = [...hosts.toSorted(newestFirst), ...past].filter(row => !row.gone).map(workspaceOf).filter(({ cwd }) => !inAppData(cwd));
	for (const row of [...ran, ...added]) {
		// Sessions from old omp versions recorded no directory.
		if (row.cwd && !byCwd.has(row.cwd)) byCwd.set(row.cwd, row.cwdDisplay);
	}
	return inOrder(
		[...byCwd].map(([cwd, cwdDisplay]) => ({ cwd, cwdDisplay })),
		order,
	);
}

/** A paired machine in the roster: its sessions, newest started first, with its name and, while it is offline, when they were last heard. */
export interface MachineGroup {
	machine: RowMachine;
	hosts: RosterHost[];
	/** It runs another build of the dashboard, so it lists no sessions here until it is updated. */
	needsUpdate: boolean;
}

/**
 * The paired machines' sessions `remote`, one group per machine in the order its rows come, each newest started first,
 * then, from Settings › Machines' list `views`, each online machine or one on another build that lists none, as an empty
 * group, so its projects and its update still show.
 */
export function machineGroups(remote: readonly RosterHost[], views: readonly MachineView[]): MachineGroup[] {
	const outdated = new Set(views.filter(view => view.state.kind === "needs-update").map(view => view.id));
	const machines = new Map<string, MachineGroup>();
	for (const host of remote) {
		if (!host.machine) continue;
		const group = machines.get(host.machine.id);
		if (group) group.hosts.push(host);
		else machines.set(host.machine.id, { machine: host.machine, hosts: [host], needsUpdate: outdated.has(host.machine.id) });
	}
	for (const view of views) {
		const needsUpdate = outdated.has(view.id);
		if (machines.has(view.id) || (!needsUpdate && view.state.kind !== "online")) continue;
		machines.set(view.id, { machine: { id: view.id, name: view.name, lastSeenAt: null }, hosts: [], needsUpdate });
	}
	return [...machines.values()].map(group => ({ ...group, hosts: group.hosts.toSorted(newestFirst) }));
}

/** The sessions tab's lists, each only from `workspace` when one is selected. */
export interface SidebarSessions {
	/** Live sessions whose turn runs, or that wait on a question. */
	running: RosterHost[];
	/** Live sessions that finished their turn: the blue dot. */
	idle: RosterHost[];
	/** Live sessions that wait on work under way: subagents that still run while the main agent's turn has ended or only waits on them, or a scheduled check; those waiting on CI come last. */
	awaitingWork: RosterHost[];
	interrupted: PastSession[];
	/** Discarded sessions: idle ones whose omp stopped to free memory, which stay under Settled and resume once opened. */
	discarded: PastSession[];
	ended: PastSession[];
}

/** The sessions tab lists a live session can land in. */
const LIVE_LISTS = ["idle", "running", "awaitingWork"] as const satisfies readonly (keyof SidebarSessions)[];
type LiveList = (typeof LIVE_LISTS)[number];

/** Every live session `lists` holds. */
const liveHosts = (lists: Pick<SidebarSessions, LiveList>): RosterHost[] => LIVE_LISTS.flatMap(list => lists[list]);

/** Live session `instanceId`'s row: this computer's own, else a paired machine's, which a pane opens through this computer. */
export const liveHost = (hosts: readonly RosterHost[], remoteHosts: readonly RosterHost[], instanceId: string): RosterHost | undefined =>
	hosts.find(host => host.instanceId === instanceId) ?? remoteHosts.find(host => host.instanceId === instanceId);

/** Where a sidebar row's session shows: in no pane, alone, or in a split with other panes. */
export type RowPlacement = "hidden" | "alone" | "split";

/** Where `row`, a session's own view, shows among `panes`; a pane of one of its subagents shows the session too. */
export function rowPlacement(panes: readonly View[], row: View): RowPlacement {
	const shown = panes.some(pane => (row.kind === "live" ? pane.kind === "live" && pane.instanceId === row.instanceId : pane.kind === "past" && pane.sessionId === row.sessionId));
	if (!shown) return "hidden";
	return panes.length > 1 ? "split" : "alone";
}

/** The list live session `host` lands in: `idle` and `running` hold the sessions that wait on no subagent or scheduled check, by its status. */
function liveList(host: RosterHost): LiveList {
	if (awaitsSubagents(host) || awaitsScheduled(host)) return "awaitingWork";
	return host.status === "idle" ? "idle" : "running";
}

export function sidebarSessions(hosts: RosterHost[], past: PastSession[], workspace: string | null): SidebarSessions {
	const listed = (row: RosterHost | PastSession): boolean => workspace === null || workspaceCwd(row) === workspace;
	const shownPast = past.filter(listed);
	const live: Record<LiveList, RosterHost[]> = { running: [], idle: [], awaitingWork: [] };
	for (const host of hosts) if (listed(host)) live[liveList(host)].push(host);
	return {
		...live,
		awaitingWork: live.awaitingWork.toSorted((a, b) => Number(awaitsCi(a)) - Number(awaitsCi(b))),
		interrupted: shownPast.filter(session => session.interrupted),
		discarded: shownPast.filter(session => session.ended === "discard"),
		ended: shownPast.filter(session => !session.interrupted && session.ended !== "discard"),
	};
}

/** The live sessions of `hosts` whose title or directory holds every word of `query`, ignoring case, or whose conversation does: the ones `said` names. */
export function searchHosts(hosts: RosterHost[], query: string, said: ReadonlySet<string>): RosterHost[] {
	const holds = everyWord(query);
	return hosts.filter(host => said.has(host.sessionId) || holds(`${host.sessionName ?? ""}\n${host.cwdDisplay}`));
}

/** `lists` with only the rows a search for `query` keeps, as {@link searchHosts} does for live ones. */
export function searchSessions(lists: SidebarSessions, query: string, said: ReadonlySet<string>): SidebarSessions {
	if (!query.trim()) return lists;
	const holds = everyWord(query);
	const hosts = (rows: RosterHost[]): RosterHost[] => searchHosts(rows, query, said);
	const past = (rows: PastSession[]): PastSession[] => rows.filter(session => said.has(session.sessionId) || holds(`${session.title ?? ""}\n${session.cwdDisplay}`));
	return {
		running: hosts(lists.running),
		idle: hosts(lists.idle),
		awaitingWork: hosts(lists.awaitingWork),
		interrupted: past(lists.interrupted),
		discarded: past(lists.discarded),
		ended: past(lists.ended),
	};
}

/** How many live sessions in `lists` need you: each that asks you something, or finished a turn you have not looked at since, as the Dock badge counts them. */
export const waitingCount = (lists: SidebarSessions): number => liveHosts(lists).filter(needsYou).length;

/** The session the Sessions tab opens when no pane shows one: of the rows `lists` holds, the live one started last, else the past one saved last. */
export function latestSession(lists: SidebarSessions): View | null {
	const { interrupted, discarded, ended } = lists;
	const live = liveHosts(lists).toSorted(newestFirst)[0];
	if (live) return { kind: "live", instanceId: live.instanceId, agentId: null };
	const saved = [...discarded, ...interrupted, ...ended].toSorted(newestPastFirst)[0];
	return saved ? { kind: "past", sessionId: saved.sessionId } : null;
}

/** The paired machines' sessions `remote` that show under the picked `workspace`: those in a workspace of the same name, since each computer keeps its own directories. */
export function remoteInWorkspace(remote: readonly RosterHost[], workspace: Workspace | null): RosterHost[] {
	if (workspace === null) return [...remote];
	const name = workspaceName(workspace.cwdDisplay);
	return remote.filter(host => workspaceName(workspaceOf(host).cwdDisplay) === name);
}

/** The roster's sections, in the sidebar's order. Live sessions go newest started first in each, past ones newest saved first. */
export interface RosterSections {
	/** Live sessions that ask you something or finished a turn you have not read. */
	needsYou: RosterHost[];
	/** Live sessions whose turn runs, or that wait on their subagents, a scheduled send, or checks. */
	working: RosterHost[];
	/** Live sessions you have read and nothing runs in. */
	settled: RosterHost[];
	/** Discarded sessions, which show under the settled ones. */
	discarded: PastSession[];
	/** Repair actions' live sessions that need nothing from you. */
	repairs: RosterHost[];
	/** Repair actions' stopped sessions that still wait on your review. */
	repairsPast: PastSession[];
	/** Routine runs' stopped sessions that still wait on your review. */
	routines: PastSession[];
	/** The other interrupted and ended sessions. */
	past: PastSession[];
}

/** Whether a routine's or repair's session ended with nothing left to review: it found nothing and ended itself, you archived it, its work merged, or its project's Pilot ended it. */
const REVIEWED_ENDS: Record<EndCause, boolean> = { self: true, user: true, merge: true, pilot: true, idle: false, memory: false, discard: false };

/**
 * The sessions of `lists` and the paired machines' `remote` ones by what they need. A routine's live session shows once
 * it stops for you or waits on a scheduled check, and a repair's sits under `repairs` until it stops for you.
 */
export function rosterSections(lists: SidebarSessions, remote: readonly RosterHost[], routineIds: ReadonlySet<string>, repairIds: ReadonlySet<string>): RosterSections {
	const sections: RosterSections = { needsYou: [], working: [], settled: [], discarded: lists.discarded.toSorted(newestPastFirst), repairs: [], repairsPast: [], routines: [], past: [] };
	for (const host of [...liveHosts(lists), ...remote].toSorted(newestFirst)) {
		const stopped = stopOf(host) !== null;
		if (repairIds.has(host.sessionId) && !stopped) sections.repairs.push(host);
		else if (!routineIds.has(host.sessionId) || stopped || awaitsScheduled(host)) sections[liveSection(host)].push(host);
	}
	for (const session of [...lists.interrupted, ...lists.ended].toSorted(newestPastFirst)) {
		const own = routineIds.has(session.sessionId) ? sections.routines : repairIds.has(session.sessionId) ? sections.repairsPast : null;
		if (!own) sections.past.push(session);
		else if (!(session.ended && REVIEWED_ENDS[session.ended])) own.push(session);
	}
	return sections;
}

function liveSection(host: RosterHost): "needsYou" | "working" | "settled" {
	const status = rowStatusOf(host);
	switch (status) {
		case "needs-input":
		case "unread":
			return "needsYou";
		case "working":
		case "awaiting-subagents":
		case "awaiting-scheduled":
			return "working";
		case "read":
		case "unknown":
			return "settled";
		default: {
			const unhandled: never = status;
			return unhandled;
		}
	}
}

/** A session the roster or the Inbox lists until **Move to past**, or **Done** in the Inbox, sends it to Past: interrupted, discarded, or stopped while idle with a request. */
export const movableToPast = (session: PastSession): boolean => session.interrupted || session.ended === "discard" || Boolean(session.request);

/** Every row of the roster in its order, which ⌥1–9 and the previous and next session keys walk. */
export function listedViews({ needsYou, working, settled, discarded, repairs, repairsPast, routines, past }: RosterSections): View[] {
	return [...needsYou, ...working, ...settled, ...discarded, ...repairs, ...repairsPast, ...routines, ...past].map(
		(row): View => ("instanceId" in row ? { kind: "live", instanceId: row.instanceId, agentId: null } : { kind: "past", sessionId: row.sessionId }),
	);
}
