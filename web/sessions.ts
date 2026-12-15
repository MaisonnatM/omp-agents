/** What the roster and past-session lists say about where sessions ran, and what they work on. */
import type { Project } from "../src/shared/projects";
import { awaitsCi, awaitsScheduled, awaitsSubagents, conversationView, newestPastFirst, type PastSession, type RosterHost, type RowMachine, type View, type WorkItem, worksOn } from "../src/shared/sessions";
import { inAppData, inOrder, inTempDir, type Workspace } from "../src/shared/workspaces";
import type { MachineView } from "../src/shared/machines";
import { everyWord } from "../src/shared/every-word";
import { needsYou } from "./attention";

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
	return newest ? conversationView(newest.sessionId) : null;
}

/**
 * Where a new session starts unless the user picks another directory: `workspace` when one is selected, else the workspace of the
 * open session, of the newest live one, or of the newest past one.
 * With `workspace` selected, it is the directory of one of its sessions, so a linked worktree hands on its repository's main checkout.
 */
export function defaultCwd(view: View | null, hosts: RosterHost[], past: PastSession[], { workspace }: WindowScope): string {
	const open = view && (hosts.find(host => host.sessionId === view.sessionId) ?? past.find(session => session.sessionId === view.sessionId));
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
 * then, from Settings › Machines' list `views`, each machine on another build that lists none, as an empty group.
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
		if (outdated.has(view.id) && !machines.has(view.id)) machines.set(view.id, { machine: { id: view.id, name: view.name, lastSeenAt: null, os: view.facts?.os ?? null }, hosts: [], needsUpdate: true });
	}
	return [...machines.values()].map(group => ({ ...group, hosts: group.hosts.toSorted(newestFirst) }));
}

/** The sessions tab's lists, each only from `workspace` when one is selected. A pinned session leaves its own list for `pinned`. */
export interface SidebarSessions {
	/** Pinned conversations: those omp runs, then those it does not, last active first. */
	pinned: { hosts: RosterHost[]; past: PastSession[] };
	/** Live sessions whose turn runs, or that wait on a question. */
	running: RosterHost[];
	/** Live sessions that finished their turn: the blue dot. */
	idle: RosterHost[];
	/** Live sessions that wait on work under way: subagents that still run while the main agent's turn has ended or only waits on them, or a scheduled check; those waiting on CI come last. */
	awaitingWork: RosterHost[];
	/** Conversations no omp runs, last active first: a message wakes each, however its omp stopped. */
	past: PastSession[];
}

/** The sessions tab lists an unpinned live session can land in, in the order the sidebar shows them. */
const LIVE_LISTS = ["idle", "running", "awaitingWork"] as const satisfies readonly (keyof SidebarSessions)[];
type LiveList = (typeof LIVE_LISTS)[number];

/** Every live session `lists` holds outside pinned, in the sidebar's order. */
const liveHosts = (lists: Pick<SidebarSessions, LiveList>): RosterHost[] => LIVE_LISTS.flatMap(list => lists[list]);

/** Live session `instanceId`'s row: this computer's own, else a paired machine's, which a pane opens through this computer. */
export const liveHost = (hosts: readonly RosterHost[], remoteHosts: readonly RosterHost[], instanceId: string): RosterHost | undefined =>
	hosts.find(host => host.instanceId === instanceId) ?? remoteHosts.find(host => host.instanceId === instanceId);

/** The live host that runs conversation `sessionId`: this computer's own, else a paired machine's; `undefined` while the conversation sleeps. */
export const conversationHost = (hosts: readonly RosterHost[], remoteHosts: readonly RosterHost[], sessionId: string): RosterHost | undefined =>
	hosts.find(host => host.sessionId === sessionId) ?? remoteHosts.find(host => host.sessionId === sessionId);

/** Where a sidebar row's session shows: in no pane, alone, or in a split with other panes. */
export type RowPlacement = "hidden" | "alone" | "split";

/** Where conversation `sessionId`'s row shows among `panes`; a pane of one of its subagents shows the conversation too. */
export function rowPlacement(panes: readonly View[], sessionId: string): RowPlacement {
	const shown = panes.some(pane => pane.sessionId === sessionId);
	if (!shown) return "hidden";
	return panes.length > 1 ? "split" : "alone";
}

/** The list unpinned live session `host` lands in: `idle` and `running` hold the sessions that wait on no subagent or scheduled check, by its status. */
function liveList(host: RosterHost): LiveList {
	if (awaitsSubagents(host) || awaitsScheduled(host)) return "awaitingWork";
	return host.status === "idle" ? "idle" : "running";
}

export function sidebarSessions(hosts: RosterHost[], past: PastSession[], workspace: string | null, pinned: ReadonlySet<string>): SidebarSessions {
	const listed = (row: RosterHost | PastSession): boolean => workspace === null || workspaceCwd(row) === workspace;
	const isPinned = (row: { sessionId: string }): boolean => pinned.has(row.sessionId);
	const shownHosts = hosts.filter(listed);
	const shownPast = past.filter(listed);
	const live: Record<LiveList, RosterHost[]> = { running: [], idle: [], awaitingWork: [] };
	for (const host of shownHosts) if (!isPinned(host)) live[liveList(host)].push(host);
	return {
		pinned: {
			hosts: shownHosts.filter(isPinned),
			past: shownPast.filter(isPinned).toSorted(newestPastFirst),
		},
		...live,
		awaitingWork: live.awaitingWork.toSorted((a, b) => Number(awaitsCi(a)) - Number(awaitsCi(b))),
		past: shownPast.filter(session => !isPinned(session)).toSorted(newestPastFirst),
	};
}

/** `lists` with only the rows whose title or directory holds every word of `query`, ignoring case, or whose conversation does: the sessions `said` names. */
export function searchSessions(lists: SidebarSessions, query: string, said: ReadonlySet<string>): SidebarSessions {
	if (!query.trim()) return lists;
	const holds = everyWord(query);
	const matches = (sessionId: string, title: string | null, cwdDisplay: string): boolean => said.has(sessionId) || holds(`${title ?? ""}\n${cwdDisplay}`);
	const hosts = (rows: RosterHost[]): RosterHost[] => rows.filter(host => matches(host.sessionId, host.sessionName, host.cwdDisplay));
	const past = (rows: PastSession[]): PastSession[] => rows.filter(session => matches(session.sessionId, session.title, session.cwdDisplay));
	return {
		pinned: { hosts: hosts(lists.pinned.hosts), past: past(lists.pinned.past) },
		running: hosts(lists.running),
		idle: hosts(lists.idle),
		awaitingWork: hosts(lists.awaitingWork),
		past: past(lists.past),
	};
}

/** How many live sessions in `lists` need you: each that asks you something, or finished a turn you have not looked at since, as the Dock badge counts them. */
export const waitingCount = (lists: SidebarSessions): number => [...lists.pinned.hosts, ...liveHosts(lists)].filter(needsYou).length;

/** The conversation the Sessions tab opens when no pane shows one: of the rows `lists` holds, the one omp started last, else the one last active. */
export function latestSession(lists: SidebarSessions): View | null {
	const { pinned } = lists;
	const live = [...pinned.hosts, ...liveHosts(lists)].toSorted(newestFirst)[0];
	if (live) return conversationView(live.sessionId);
	const saved = [...pinned.past, ...lists.past].toSorted(newestPastFirst)[0];
	return saved ? conversationView(saved.sessionId) : null;
}

/** The live conversations `lists` holds outside Pinned, from every workspace, newest started first, never by status, so a turn that starts or ends leaves its row, and the ⌥1–9 and j/k targets, in place. */
export const liveRows = (lists: SidebarSessions): RosterHost[] => liveHosts(lists).toSorted(newestFirst);

/** The sidebar's Recents in its order: the conversations omp runs of `live`, then the others, last active first. Those waiting on a scheduled check list under Waiting instead. */
export const recentRows = (live: readonly RosterHost[], past: readonly PastSession[]): (RosterHost | PastSession)[] => [...live.filter(host => !awaitsScheduled(host)), ...past];

/** How long ago a conversation was last active, which heads its row in a workspace folder. */
export type DateSection = "Today" | "Yesterday" | "Previous 7 days" | "Older";

/** Midnight `days` calendar days before the day of `now`, in local time. */
function dayStart(now: number, days: number): number {
	const day = new Date(now);
	day.setHours(0, 0, 0, 0);
	day.setDate(day.getDate() - days);
	return day.getTime();
}

/** `rows` cut into runs under their {@link DateSection}, in their order: a conversation omp runs is active today, any other is as old as its last activity. */
export function dateSections<Row extends RosterHost | PastSession>(rows: readonly Row[], now: number): { section: DateSection; rows: Row[] }[] {
	const sectionOf = (row: Row): DateSection => {
		if ("instanceId" in row) return "Today";
		if (row.modifiedAt >= dayStart(now, 0)) return "Today";
		if (row.modifiedAt >= dayStart(now, 1)) return "Yesterday";
		return row.modifiedAt >= dayStart(now, 7) ? "Previous 7 days" : "Older";
	};
	const sections: { section: DateSection; rows: Row[] }[] = [];
	for (const row of rows) {
		const section = sectionOf(row);
		const last = sections.at(-1);
		if (last?.section === section) last.rows.push(row);
		else sections.push({ section, rows: [row] });
	}
	return sections;
}

/** One project of the roster: its conversations the sidebar lists, wherever they ran. */
export interface ProjectGroup {
	project: Project;
	/** Its pinned conversations omp runs, then its others omp runs, newest started first. */
	hosts: RosterHost[];
	/** Its pinned conversations no omp runs, then its others. */
	past: PastSession[];
}

/**
 * The roster's projects, one per project of `projects` in its order, each with the conversations of `lists` in it, its
 * Pilot's included, and `lists` without them, so a conversation in a project leaves Pinned and its workspace's folder.
 */
export function projectGroups(lists: SidebarSessions, projects: readonly Project[]): { groups: ProjectGroup[]; rest: SidebarSessions } {
	const groups = projects.map((project): ProjectGroup => ({ project, hosts: [], past: [] }));
	const bySession = new Map(groups.flatMap(group => group.project.sessionIds.map(id => [id, group] as const)));
	if (bySession.size === 0) return { groups, rest: lists };
	const byPilot = new Map(groups.flatMap(group => (group.project.pilot ? [[group.project.pilot.sessionId, group] as const] : [])));
	const take = <Row extends RosterHost | PastSession>(rows: Row[], into: (group: ProjectGroup) => Row[]): Row[] =>
		rows.filter(row => {
			const group = bySession.get(row.sessionId);
			if (group) into(group).push(row);
			return !group;
		});
	const hosts = (group: ProjectGroup) => group.hosts;
	const past = (group: ProjectGroup) => group.past;
	const rest = {
		pinned: { hosts: take(lists.pinned.hosts, hosts), past: take(lists.pinned.past, past) },
		idle: take(lists.idle, hosts),
		running: take(lists.running, hosts),
		awaitingWork: take(lists.awaitingWork, hosts),
		// A Pilot the dashboard stopped while it idled stays in charge, so its row stays in its project.
		past: lists.past.filter(row => {
			const group = bySession.get(row.sessionId) ?? byPilot.get(row.sessionId);
			group?.past.push(row);
			return !group;
		}),
	};
	// A project's rows go by start time, as a workspace's do, so a status change leaves them in place.
	for (const group of groups) group.hosts.sort(newestFirst);
	return { groups, rest };
}

/** A project's rows in the sidebar's order: its Pilot's first, live or past, then its live rows, then its past ones. */
export function projectRows({ project, hosts, past }: ProjectGroup): (RosterHost | PastSession)[] {
	const rows = [...hosts, ...past];
	const pilot = rows.findIndex(row => row.sessionId === project.pilot?.sessionId);
	return pilot <= 0 ? rows : [rows[pilot]!, ...rows.slice(0, pilot), ...rows.slice(pilot + 1)];
}

/** Every row of the sessions tab in its order, which the previous and next session keys walk: each project's, pinned, then Recents, then the root Waiting section's. `live` is {@link liveRows} of `lists`. */
export function listedViews(lists: SidebarSessions, projects: readonly ProjectGroup[], live: readonly RosterHost[]): View[] {
	const { pinned } = lists;
	const view = (row: RosterHost | PastSession): View => conversationView(row.sessionId);
	return [...projects.flatMap(group => projectRows(group)), ...pinned.hosts, ...pinned.past, ...recentRows(live, lists.past), ...live.filter(awaitsScheduled)].map(view);
}
