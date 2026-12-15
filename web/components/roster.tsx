/** The left sidebar's roster: the pinned conversations, the projects, then every workspace's conversations in one list under how long ago each was last active, with the search field Cmd+Shift+F opens. */
import { IconArchive, IconPencil, IconArrowsRepeat, IconCalendarClock, IconChevronDownSmall, IconFlag1, IconPin } from "central-icons";
import { Fragment, type ReactNode, useContext, useMemo, useState } from "react";
import { awaitsScheduled, type EndCause, type PastSession, type RosterHost, stopOf, type View } from "../../src/shared/sessions";
import { SidebarGroup, SidebarGroupLabel, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { Badge } from "@/components/ui/badge";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger, MenuItem, MenuLinkItem, MenuSeparator } from "@/components/ui/menu";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { groupAttention, needsYou, ROLLUP_LABELS, type Rollup } from "../attention";
import type { ProjectPilot } from "../../src/shared/projects";
import { type Workspace, workspaceName } from "../../src/shared/workspaces";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { age, sessionsWaiting } from "../labels";
import { dateSections, type MachineGroup, type ProjectGroup, projectRows, recentRows, rowPlacement, type SidebarSessions } from "../sessions";
import { useShortcuts } from "../shortcuts";
import { useStoredKeys } from "../stored-state";
import { CountPill } from "./count-pill";
import { machineIcon } from "./machine-icon";
import { UpdateMachineButton } from "./update-machine-button";
import { useDashboardActions, useDashboardStatus } from "./dashboard-context";
import { HostRow, PastRow, RemoteHostRow, ROW_TOOLTIP_DELAY } from "./session-row";
import { SharedTooltip } from "@/components/ui/tooltip";
import { useMinute } from "../use-minute";
import { StatusDot } from "./status-dot";
import { activityControl } from "../activity";
import { hashForProject } from "../routing";
import { useInlineDraft } from "./projects/detail";
import { isUnread, useSeenProjects } from "./projects/seen";
import { collapseSpaces } from "../../src/shared/collapse-spaces";
import { SidebarOpen } from "./sidebar-panel";
import { SidebarSearch } from "./sidebar-search";

const COLLAPSED_GROUPS_KEY = "omp-agents.sidebar-collapsed-groups";
/** The conversations Recents shows at first, and how many more each "Show more" adds; the rest stay out of the page until asked for. */
const RECENTS_PAGE = 50;

/** A group's most urgent status as a dot, with its words in a tooltip. */
function RollupDot({ rollup }: { rollup: Rollup }) {
	return (
		<Tooltip content={ROLLUP_LABELS[rollup]} side="right">
			<span className="flex shrink-0">
				<StatusDot status={rollup} label={ROLLUP_LABELS[rollup]} />
			</span>
		</Tooltip>
	);
}

/** A count after a label, with its words for a screen reader; nothing at zero. */
function WaitingPill({ count }: { count: number }) {
	if (count === 0) return null;
	return (
		<>
			<CountPill count={count} />
			<span className="sr-only">{`, ${sessionsWaiting(count)}`}</span>
		</>
	);
}

interface MachineFolderProps {
	group: MachineGroup;
	open: boolean;
	onOpenChange: () => void;
	/** The views the panes show, which mark the row whose session is open. */
	layout: View[];
}

/**
 * A paired machine in the roster: its name over its sessions, which open here through this computer.
 * Folded, its label shows the most urgent status of its sessions; offline, an amber badge and how long since they were last heard.
 */
function MachineFolder({ group: { machine, hosts, needsUpdate }, open, layout, onOpenChange }: MachineFolderProps) {
	useMinute();
	const { waiting, rollup } = groupAttention(hosts);
	const lastSeenAt = machine.lastSeenAt === null ? null : Date.parse(machine.lastSeenAt);
	return (
		<SidebarGroup className="py-0" collapsible open={open} onOpenChange={onOpenChange}>
			<SidebarGroupLabel icon={machineIcon(machine.os)} className="h-7 text-[13px] text-foreground/85 hover:text-foreground">
				<span className="min-w-0 truncate">{machine.name}</span>
				{lastSeenAt !== null && (
					<Tooltip content={`Last seen ${age(lastSeenAt)} ago.`} side="right">
						<Badge size="compact" color="amber" className="shrink-0" aria-label={`Offline, last seen ${age(lastSeenAt)} ago`}>
							Offline {age(lastSeenAt, { compact: true })}
						</Badge>
					</Tooltip>
				)}
				{needsUpdate && (
					<Tooltip content={`${machine.name} runs another version of the dashboard, so its sessions do not show here.`} side="right">
						<Badge size="compact" color="amber" className="shrink-0">
							Needs update
						</Badge>
					</Tooltip>
				)}
				{!open && rollup && <RollupDot rollup={rollup} />}
				<WaitingPill count={waiting} />
			</SidebarGroupLabel>
			<SidebarMenu aria-label={`omp sessions on ${machine.name}`} className="ml-[15px] w-auto gap-px border-l border-border pl-1">
				{hosts.map(host => (
					<RemoteHostRow key={host.instanceId} host={host} placement={rowPlacement(layout, host.sessionId)} />
				))}
				{needsUpdate && (
					<li className="flex items-center gap-2 py-1 pl-2 text-xs text-muted-foreground">
						<span className="min-w-0 flex-1">Update it to see its sessions.</span>
						<UpdateMachineButton id={machine.id} name={machine.name} />
					</li>
				)}
			</SidebarMenu>
		</SidebarGroup>
	);
}

interface ProjectFolderProps {
	group: ProjectGroup;
	/** Its page is open, which highlights its name. */
	current: boolean;
	/** Its log has lines you have not seen on its page. */
	unread: boolean;
	/** The folder shows its rows; you fold it with the button before its name. */
	open: boolean;
	onOpenChange: () => void;
	/** The project's session rows, in order. */
	children: ReactNode;
}

/** A project name's right-click menu: open its page, rename it in place, or archive it, which its page can restore. */
function ProjectMenuItems({ projectId, onRename }: { projectId: string; onRename: () => void }) {
	const { changeModule } = useDashboardActions();
	const { connected } = useDashboardStatus();
	return (
		<>
			<MenuLinkItem href={hashForProject(projectId)}>
				<IconFlag1 />
				Open project
			</MenuLinkItem>
			<MenuItem disabled={!connected} onClick={onRename}>
				<IconPencil />
				Rename
			</MenuItem>
			<MenuSeparator />
			<MenuItem disabled={!connected} onClick={() => changeModule("projects", { op: "archive", projectId, at: new Date().toISOString() })}>
				<IconArchive />
				Archive project
			</MenuItem>
		</>
	);
}

/**
 * A project in the roster: its name, which opens its page, with a dot for new log lines, over its session rows; it sits in its workspace's folder.
 * Its flag turns into a chevron on hover and folds the rows, so the name keeps opening the page.
 */
function ProjectFolder({ group: { project, hosts, past }, current, unread, open, onOpenChange, children }: ProjectFolderProps) {
	const waiting = hosts.filter(needsYou).length;
	const rows = hosts.length + past.length;
	const { changeModule } = useDashboardActions();
	const [renaming, setRenaming] = useState(false);
	const draft = useInlineDraft(project.name, collapseSpaces, name => {
		if (name) changeModule("projects", { op: "rename", projectId: project.id, name });
	});
	return (
		<SidebarGroup className="p-0">
			<div className="group/project relative">
				{renaming ? (
					<input
						{...draft}
						onBlur={event => {
							draft.onBlur(event);
							setRenaming(false);
						}}
						ref={field => field?.focus()}
						aria-label={`Rename ${project.name}`}
						className="h-7 w-full rounded-md bg-background pr-2 pl-8 text-[13px] outline-none ring-1 ring-[color:var(--focus-ring)]"
					/>
				) : (
				<ContextMenu>
					<ContextMenuTrigger
						render={
							<SidebarGroupLabel
								render={<a href={hashForProject(project.id)} aria-current={current ? "page" : undefined} {...activityControl("projects.open")} />}
								className={cn("h-7 rounded-md pl-8 text-[13px] text-foreground/85 hover:bg-sidebar-accent hover:text-foreground", current && "bg-sidebar-accent font-medium text-foreground")}
							/>
						}
					>
						<Tooltip content={project.goal || project.name} side="right">
							<span className="min-w-0 truncate">{project.name}</span>
						</Tooltip>
						{unread && (
							<>
								<span className="size-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
								<span className="sr-only">, new activity</span>
							</>
						)}
						<WaitingPill count={waiting} />
					</ContextMenuTrigger>
					<ContextMenuContent>
						<ProjectMenuItems projectId={project.id} onRename={() => setRenaming(true)} />
					</ContextMenuContent>
				</ContextMenu>
				)}
				{rows > 0 ? (
					<button
						type="button"
						aria-label={`${open ? "Fold" : "Unfold"} ${project.name}`}
						aria-expanded={open}
						onClick={onOpenChange}
						className="absolute top-0.5 left-1 flex size-6 items-center justify-center rounded-md text-muted-foreground/70 outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-[color:var(--focus-ring)]"
					>
						{open && <IconFlag1 aria-hidden className="size-3.5 group-hover/project:hidden group-has-[button:focus-visible]/project:hidden" />}
						<IconChevronDownSmall aria-hidden className={cn("size-3.5", open ? "hidden group-hover/project:block group-has-[button:focus-visible]/project:block" : "-rotate-90")} />
					</button>
				) : (
					<IconFlag1 aria-hidden className="pointer-events-none absolute top-[7px] left-[9px] size-3.5 text-muted-foreground/70" />
				)}
			</div>
			{rows > 0 && open && (
				<SidebarMenu aria-label={`omp sessions in ${project.name}`} className="ml-[15px] w-auto gap-px border-l border-border pl-1">
					{children}
				</SidebarMenu>
			)}
		</SidebarGroup>
	);
}

interface RosterProps {
	/** Every workspace's sessions that match `query`, less those in an open project. */
	lists: SidebarSessions;
	/** The open projects with their sessions of the sidebar, each in its workspace's folder; empty while Projects is off. */
	projects: ProjectGroup[];
	/** The pinned sessions' ids, which a project folder's rows mark as pinned. */
	pinnedIds: ReadonlySet<string>;
	/** The live sessions of `lists` outside Pinned, newest started first. */
	live: RosterHost[];
	/** The paired machines' sessions, each machine's in its own folder after Recents. */
	machines: MachineGroup[];
	/** The archived conversations that match `query`, in the Archived section at the bottom, folded until you open it. */
	archived: (RosterHost | PastSession)[];
	/** What the search field holds; it narrows `lists`. */
	query: string;
	onQuery: (query: string) => void;
	/** Pin session `sessionId`, or unpin it when it is pinned; the same function on every render. */
	onTogglePin: (sessionId: string) => void;
	/** Views on screen; their sessions' rows are highlighted, and marked while they share the screen with another pane. */
	open: View[];
	/** The project whose page is open, highlighted among the projects; `null` for none. */
	projectOpen: string | null;
	/** The sessions routine runs started: the Routines section lists those that wait on your review, and Recents lists none. */
	routineSessionIds: ReadonlySet<string>;
	/** The workspaces the filter offers, and the one whose conversations `lists` holds, `null` for all of them. */
	workspaces: Workspace[];
	workspace: string | null;
	onWorkspace: (cwd: string | null) => void;
}

/** The filter's value for all workspaces; a workspace's value is its `cwd`, which never is empty. */
const ALL_WORKSPACES = "";

interface WorkspaceFilterProps {
	workspaces: Workspace[];
	workspace: string | null;
	onWorkspace: (cwd: string | null) => void;
}

/** The list's Workspace filter, as Codex's and Claude Code's: All workspaces, or one of them; nothing while there is only one. */
function WorkspaceFilter({ workspaces, workspace, onWorkspace }: WorkspaceFilterProps) {
	if (workspaces.length < 2) return null;
	const picked = workspaces.find(({ cwd }) => cwd === workspace);
	return (
		<div className="px-2 pt-2">
			<Select value={workspace ?? ALL_WORKSPACES} onValueChange={next => next !== null && onWorkspace(next === ALL_WORKSPACES ? null : next)}>
				<SelectTrigger aria-label="Show conversations from" className="h-6 max-w-full gap-1 border-transparent bg-transparent pl-[7px] text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground data-open:text-foreground">
					<span className="truncate">{picked ? workspaceName(picked.cwdDisplay) : "All workspaces"}</span>
				</SelectTrigger>
				<SelectContent alignItemWithTrigger={false}>
					<SelectItem value={ALL_WORKSPACES} className="text-[13px]">
						All workspaces
					</SelectItem>
					{workspaces.map(({ cwd, cwdDisplay }) => (
						<SelectItem key={cwd} value={cwd} className="text-[13px]">
							{workspaceName(cwdDisplay)}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</div>
	);
}

/** How a routine's session ends once nothing waits on your review: it found nothing and ended itself, you archived it, its work merged, or its project's Pilot ended it. */
const REVIEWED_ENDS: Record<EndCause, boolean> = { self: true, user: true, merge: true, pilot: true, idle: false, memory: false, discard: false };

interface PinnedGroupProps {
	pinned: SidebarSessions["pinned"];
	/** Views on screen, whose rows are highlighted. */
	open: View[];
	/** All workspaces are listed, so each row names its own. */
	showWorkspace: boolean;
	onTogglePin: (sessionId: string) => void;
}

/** The pinned sessions, a group that folds; nothing while none is pinned. */
function PinnedGroup({ pinned, open, showWorkspace, onTogglePin }: PinnedGroupProps) {
	const [collapsed, toggleGroup] = useStoredKeys(COLLAPSED_GROUPS_KEY);
	const count = pinned.hosts.length + pinned.past.length;
	if (count === 0) return null;
	return (
		<SidebarGroup collapsible open={!collapsed.has("pinned")} onOpenChange={() => toggleGroup("pinned")}>
			<SidebarGroupLabel icon={IconPin}>{`${count} pinned`}</SidebarGroupLabel>
			<SidebarMenu aria-label="Pinned omp sessions" className="gap-px">
				{pinned.hosts.map(host => (
					<HostRow key={host.instanceId} session={host} pinned placement={rowPlacement(open, host.sessionId)} showWorkspace={showWorkspace} onTogglePin={onTogglePin} />
				))}
				{pinned.past.map(session => (
					<PastRow key={session.sessionId} session={session} pinned placement={rowPlacement(open, session.sessionId)} showWorkspace={showWorkspace} onTogglePin={onTogglePin} />
				))}
			</SidebarMenu>
		</SidebarGroup>
	);
}

/**
 * The roster: the Workspace filter, the pinned conversations, the projects, then Recents, the filter's conversations in one
 * list under how long ago each was last active, those omp runs first, newest started first so a row stays put while its
 * status changes. With all workspaces shown, each row names its workspace.
 */
export function Roster({ lists, projects, pinnedIds, live, machines, archived, query, onQuery, onTogglePin, open, projectOpen, routineSessionIds, workspaces, workspace, onWorkspace }: RosterProps) {
	const showWorkspace = workspace === null;
	const [seen] = useSeenProjects();
	const now = useMinute();
	const [collapsed, toggleGroup] = useStoredKeys(COLLAPSED_GROUPS_KEY);
	/** How many conversations Recents shows, past the first page. */
	const [shown, setShown] = useState(RECENTS_PAGE);
	// The search field shows while you search: opened by its shortcut, it stays while it holds a query.
	// A hidden sidebar leaves the key its usual meaning.
	const sidebarOpen = useContext(SidebarOpen);
	const [searching, setSearching] = useState(false);
	const searchShown = searching || query !== "";
	useShortcuts(
		searchShown
			? {}
			: {
					sessionSearch: () => {
						if (!sidebarOpen) return false;
						setSearching(true);
						return true;
					},
				},
	);
	const { pinned } = lists;
	const routinePast = useMemo(() => lists.past.filter(session => routineSessionIds.has(session.sessionId) && !(session.ended && REVIEWED_ENDS[session.ended])), [lists, routineSessionIds]);
	const routineHosts = live.filter(host => routineSessionIds.has(host.sessionId) && stopOf(host) !== null);
	const waitingHosts = live.filter(awaitsScheduled);
	const recents = useMemo(
		() => recentRows(live.filter(host => !routineSessionIds.has(host.sessionId)), lists.past.filter(session => !routineSessionIds.has(session.sessionId))),
		[live, lists, routineSessionIds],
	);
	/** The search field narrows the lists, so a project left empty hides rather than showing no sessions. */
	const filtering = query.trim() !== "";
	const shownProjects = filtering ? projects.filter(group => group.hosts.length + group.past.length > 0) : projects;
	const hostRow = (host: RosterHost, isPinned: boolean, pilot?: ProjectPilot) => (
		<HostRow key={host.instanceId} session={host} pinned={isPinned} placement={rowPlacement(open, host.sessionId)} showWorkspace={showWorkspace} onTogglePin={onTogglePin} pilot={pilot} />
	);
	const pastRow = (session: PastSession, isPinned: boolean, pilot?: ProjectPilot) => (
		<PastRow key={session.sessionId} session={session} pinned={isPinned} placement={rowPlacement(open, session.sessionId)} showWorkspace={showWorkspace} onTogglePin={onTogglePin} pilot={pilot} />
	);
	const projectFolder = (group: ProjectGroup) => (
		<ProjectFolder
			key={group.project.id}
			group={group}
			current={group.project.id === projectOpen}
			unread={group.project.id !== projectOpen && isUnread(group.project, seen)}
			open={!collapsed.has(`project:${group.project.id}`)}
			onOpenChange={() => toggleGroup(`project:${group.project.id}`)}
		>
			{projectRows(group).map(session => {
				const isPinned = pinnedIds.has(session.sessionId);
				const pilot = group.project.pilot?.sessionId === session.sessionId ? group.project.pilot : undefined;
				return "instanceId" in session ? hostRow(session, isPinned, pilot) : pastRow(session, isPinned, pilot);
			})}
		</ProjectFolder>
	);
	const routineCount = routineHosts.length + routinePast.length;
	const nothing =
		pinned.hosts.length + pinned.past.length === 0 && shownProjects.length === 0 && recents.length === 0 && routineCount === 0 && waitingHosts.length === 0 && archived.length === 0;
	// Archived starts folded, so its key marks it open rather than collapsed; a search opens it.
	const archivedOpen = filtering || collapsed.has("archived:open");
	const hidden = recents.length - shown;
	return (
		<SharedTooltip side="right" delayDuration={ROW_TOOLTIP_DELAY}>
			<WorkspaceFilter workspaces={workspaces} workspace={workspace} onWorkspace={onWorkspace} />
			<PinnedGroup pinned={pinned} open={open} showWorkspace={showWorkspace} onTogglePin={onTogglePin} />
			{shownProjects.length > 0 && <SidebarGroup className="gap-1 py-0">{shownProjects.map(projectFolder)}</SidebarGroup>}
			<SidebarGroup className="gap-1 pt-2">
				{searchShown && (
					<SidebarSearch
						label="Filter the sidebar's conversations"
						placeholder="Search conversations"
						query={query}
						onQuery={onQuery}
						shortcut="sessionSearch"
						autoFocus={searching}
						onLeave={() => setSearching(false)}
					/>
				)}
				{filtering && nothing && <p className="px-2 py-2 text-xs text-muted-foreground">{`No conversations match “${query.trim()}”`}</p>}
				{recents.length > 0 && (
					<SidebarMenu aria-label="Recent conversations" className="gap-px">
						{dateSections(recents.slice(0, shown), now).map(({ section, rows }) => {
							const key = `date:${section}`;
							const sectionOpen = !collapsed.has(key);
							return (
								<Fragment key={section}>
									<li className="px-2 pt-4 pb-1 first-of-type:pt-1">
										<button
											type="button"
											aria-expanded={sectionOpen}
											onClick={() => toggleGroup(key)}
											className="group/date flex items-center gap-1 rounded-sm text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
										>
											{section}
											<IconChevronDownSmall aria-hidden className={cn("size-3.5", sectionOpen ? "invisible group-hover/date:visible group-focus-visible/date:visible" : "-rotate-90")} />
										</button>
									</li>
									{sectionOpen && rows.map(row => ("instanceId" in row ? hostRow(row, false) : pastRow(row, false)))}
								</Fragment>
							);
						})}
						{hidden > 0 && (
							<SidebarMenuItem>
								<SidebarMenuButton className="text-muted-foreground" onClick={() => setShown(count => count + RECENTS_PAGE)}>
									{`Show ${Math.min(hidden, RECENTS_PAGE)} more`}
								</SidebarMenuButton>
							</SidebarMenuItem>
						)}
					</SidebarMenu>
				)}
			</SidebarGroup>
			{!filtering &&
				machines.map(group => {
					const key = `machine:${group.machine.id}`;
					return <MachineFolder key={key} group={group} open={!collapsed.has(key)} layout={open} onOpenChange={() => toggleGroup(key)} />;
				})}
			{routineCount > 0 && (
				<SidebarGroup collapsible open={!collapsed.has("routines")} onOpenChange={() => toggleGroup("routines")}>
					<SidebarGroupLabel icon={IconArrowsRepeat}>
						Routines
						<span className="tabular-nums text-muted-foreground/70">{routineCount}</span>
					</SidebarGroupLabel>
					<SidebarMenu aria-label="Routine omp sessions" className="gap-px">
						{routineHosts.map(host => hostRow(host, false))}
						{routinePast.map(session => pastRow(session, false))}
					</SidebarMenu>
				</SidebarGroup>
			)}
			{waitingHosts.length > 0 && (
				<SidebarGroup collapsible open={!collapsed.has("waiting")} onOpenChange={() => toggleGroup("waiting")}>
					<SidebarGroupLabel icon={IconCalendarClock}>
						Waiting
						<span className="tabular-nums text-muted-foreground/70">{waitingHosts.length}</span>
					</SidebarGroupLabel>
					<SidebarMenu aria-label="Waiting omp sessions" className="gap-px">
						{waitingHosts.map(host => hostRow(host, false))}
					</SidebarMenu>
				</SidebarGroup>
			)}
			{archived.length > 0 && (
				<SidebarGroup collapsible open={archivedOpen} onOpenChange={() => toggleGroup("archived:open")}>
					<SidebarGroupLabel icon={IconArchive}>
						Archived
						<span className="tabular-nums text-muted-foreground/70">{archived.length}</span>
					</SidebarGroupLabel>
					<SidebarMenu aria-label="Archived omp sessions" className="gap-px">
						{archived.map(row => ("instanceId" in row ? hostRow(row, false) : pastRow(row, false)))}
					</SidebarMenu>
				</SidebarGroup>
			)}
		</SharedTooltip>
	);
}
