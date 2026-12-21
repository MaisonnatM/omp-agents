/** The left sidebar's roster: the Workspaces section, whose label picks the workspace, and its search, then the pinned sessions, each workspace's projects and sessions, and the past ones. */
import { IconArchive, IconArrowLoopDownLeft, IconBandage, IconPencil, IconArrowsRepeat, IconCalendarClock, IconChevronDownSmall, IconDotGrid1x3Horizontal, IconFilter1, IconFlag1, IconFolder1, IconFolderOpen, IconImac, IconLoader, IconMagnifyingGlass, IconPin, IconPlusSmall, IconSettingsGear1 } from "central-icons";
import { type ReactNode, useContext, useMemo, useState } from "react";
import { awaitsScheduled, type EndCause, type PastSession, type RosterHost, stopOf, type View } from "../../src/shared/sessions";
import type { Workspace } from "../../src/shared/workspaces";
import { SidebarGroup, SidebarGroupAction, SidebarGroupActions, SidebarGroupLabel, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { Badge } from "@/components/ui/badge";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger, MenuItem, MenuLinkItem, MenuSeparator } from "@/components/ui/menu";
import { QUICK_TOOLTIP_DELAY, Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { groupAttention, type GroupAttention, needsYou, ROLLUP_LABELS, type Rollup } from "../attention";
import { planProgress, type ProjectPilot } from "../../src/shared/projects";
import { workspaceName } from "../../src/shared/workspaces";
import { ALL_WORKSPACES, age, sessionsWaiting } from "../labels";
import { type MachineGroup, type MachineProject, machineProjects, pastRows, type ProjectGroup, projectRows, type RosterFolder, rosterFolders, rowPlacement, type SidebarSessions, type WorkspaceGroup, workspaceOf } from "../sessions";
import { shortcutLabels, useShortcuts } from "../shortcuts";
import { useStoredKeys, useStoredState } from "../stored-state";
import { CommandPicker } from "./command-picker";
import { CountPill } from "./count-pill";
import { UpdateMachineButton } from "./update-machine-button";
import { useDashboardActions, useDashboardStatus } from "./dashboard-context";
import { HostRow, PastRow, RemoteHostRow } from "./session-row";
import { useMinute } from "../use-minute";
import { machineProjectsStore } from "../reads";
import { StatusDot } from "./status-dot";
import { activityControl } from "../activity";
import { hashForMachineProject, hashForProject } from "../routing";
import { useInlineDraft } from "./projects/detail";
import type { ProjectsRoute } from "./projects/module";
import { createProject } from "./projects/new-project";
import { useModulesOff } from "../modules-off";
import { isUnread, useSeenProjects } from "./projects/seen";
import { collapseSpaces } from "../../src/shared/collapse-spaces";
import { SidebarOpen } from "./sidebar-panel";
import { SidebarSearch } from "./sidebar-search";
import { toasts } from "./toaster";
import { workspaceItems } from "./workspace-picker";

const COLLAPSED_GROUPS_KEY = "omp-agents.sidebar-collapsed-groups";
/** Past stays folded under the workspaces until you unfold it, which this browser keeps. */
const PAST_OPEN_KEY = "omp-agents.sidebar-past-open";
/** Past sessions the list shows at first, and how many more each "Show more" adds; the rest stay out of the page until asked for. */
const PAST_PAGE = 100;
/** Workspaces the roster shows before "N more", unless more of them hold sessions. */
const GROUPS_SHOWN = 8;

interface SidebarWorkspacePickerProps {
	/** The workspaces, as {@link listWorkspaces} lists them. */
	workspaces: Workspace[];
	/** Every visible live session, whatever the picked workspace: the picker counts the ones waiting on you in each workspace. */
	hosts: RosterHost[];
	onPick: (cwd: string | null) => void;
}

/** What each workspace's label shows of its live sessions, by its directory. */
function workspaceAttention(hosts: RosterHost[]): Map<string, GroupAttention> {
	return new Map([...Map.groupBy(hosts, host => workspaceOf(host).cwd)].map(([cwd, group]) => [cwd, groupAttention(group)]));
}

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

/**
 * The Workspaces section's label: scopes the roster to one directory's running and past sessions, or to all of them. Its
 * trigger counts the sessions waiting on you in the other workspaces, which the scoped roster hides, and each item its own.
 */
function SidebarWorkspacePicker({ workspaces, hosts, onPick }: SidebarWorkspacePickerProps) {
	const [open, setOpen] = useState(false);
	const current = useDashboardStatus().scope.workspace;
	useShortcuts({ workspace: () => setOpen(shown => !shown) });
	const selected = workspaces.find(workspace => workspace.cwd === current);
	const label = selected ? workspaceName(selected.cwdDisplay) : ALL_WORKSPACES;
	const attention = useMemo(() => workspaceAttention(hosts), [hosts]);
	const elsewhere = current === null ? 0 : [...attention].reduce((sum, [cwd, { waiting }]) => (cwd === current ? sum : sum + waiting), 0);
	const pick = (cwd: string | null) => (): void => {
		if (cwd !== current) onPick(cwd);
	};

	return (
		<CommandPicker
			trigger={
				<>
					{selected ? label : "Workspaces"}
					<WaitingPill count={elsewhere} />
				</>
			}
			control="sidebar.workspace"
			tooltip={elsewhere > 0 ? `${selected?.cwdDisplay ?? ALL_WORKSPACES}. ${sessionsWaiting(elsewhere)} in other workspaces` : (selected?.cwdDisplay ?? ALL_WORKSPACES)}
			shortcut="workspace"
			ariaLabel={`Show sessions from: ${label}${elsewhere > 0 ? `, ${sessionsWaiting(elsewhere)} in other workspaces` : ""}`}
			className="h-6 min-w-0 gap-1 px-2 text-xs font-normal text-muted-foreground"
			search={{ label: "Search workspaces" }}
			width="md"
			open={open}
			onOpenChange={setOpen}
			list={{
				kind: "ready",
				groups: [
					{ key: "all", items: [{ value: ALL_WORKSPACES, label: ALL_WORKSPACES, selected: current === null, onSelect: pick(null) }] },
					{
						key: "workspaces",
						heading: "Workspaces",
						items: workspaceItems(workspaces, current, workspace => pick(workspace.cwd)()).map(item => {
							const shown = attention.get(item.value);
							return {
								...item,
								label: (
									<span className="flex min-w-0 flex-1 items-center gap-2">
										{item.label}
										{shown?.rollup && <RollupDot rollup={shown.rollup} />}
										<WaitingPill count={shown?.waiting ?? 0} />
									</span>
								),
							};
						}),
					},
				],
			}}
			empty="No workspace matches."
		/>
	);
}

interface WorkspaceFolderProps {
	folder: RosterFolder;
	/** The workspace's name, yours if you gave it one, else its path. */
	name: string;
	/** The folder shows its rows; you fold it with its label. */
	open: boolean;
	onOpenChange: () => void;
	/** Its projects' folders, above its session rows. */
	projects: ReactNode;
	/** How many projects it holds. */
	projectCount: number;
	/** Scopes the roster to a workspace, which the label's right-click menu calls. */
	onPickWorkspace: (cwd: string | null) => void;
	/** The folder's session rows, in order. */
	children: ReactNode;
}

/** A workspace label's right-click menu: a new session there, scoping the roster to it, its settings, and copying its path. */
function WorkspaceMenuItems({ cwd, onPickWorkspace }: { cwd: string; onPickWorkspace: (cwd: string | null) => void }) {
	const { openNewSession, workspaceSettings, changeModule } = useDashboardActions();
	const { scope, connected } = useDashboardStatus();
	const [modulesOff] = useModulesOff();
	const settings = workspaceSettings(cwd);
	return (
		<>
			<MenuItem onClick={() => openNewSession({ cwd })}>
				<IconPlusSmall />
				New session
			</MenuItem>
			{!modulesOff.has("projects") && (
				<MenuItem {...activityControl("projects.new")} disabled={!connected} onClick={() => createProject(changeModule, cwd)}>
					<IconFlag1 />
					New project
				</MenuItem>
			)}
			{scope.workspace !== cwd && (
				<MenuItem onClick={() => onPickWorkspace(cwd)}>
					<IconFilter1 />
					Show only this workspace
				</MenuItem>
			)}
			{settings && (
				<MenuItem onClick={settings}>
					<IconSettingsGear1 />
					Workspace settings
				</MenuItem>
			)}
			<MenuSeparator />
			<MenuItem onClick={() => void navigator.clipboard.writeText(cwd).then(() => toasts({ title: "Copied the path", description: cwd }))}>
				<IconFolder1 />
				Copy path
			</MenuItem>
		</>
	);
}

/** A workspace in the roster: a folder of its projects and session rows, or with none its name alone. Folded, its label shows the most urgent status of its sessions. */
function WorkspaceFolder({ folder: { group, rows }, name, open, onOpenChange, projects, projectCount, onPickWorkspace, children }: WorkspaceFolderProps) {
	const { openNewSession } = useDashboardActions();
	const { waiting, rollup } = groupAttention(group.hosts);
	const filled = rows + projectCount > 0;
	const newSession = (
		<SidebarGroupActions className="top-0 flex h-7 items-center opacity-0 group-hover/workspace:opacity-100 focus-within:opacity-100">
			<SidebarGroupAction aria-label={`New session in ${name}`} onClick={() => openNewSession({ cwd: group.workspace.cwd })}>
				<IconPlusSmall />
			</SidebarGroupAction>
		</SidebarGroupActions>
	);
	const label = (
		<ContextMenu>
			<ContextMenuTrigger render={<SidebarGroupLabel icon={filled && open ? IconFolderOpen : IconFolder1} className="h-7 text-[13px] text-foreground/85 hover:text-foreground" />}>
				<Tooltip content={group.workspace.cwdDisplay} side="right">
					<span className="min-w-0 truncate">{name}</span>
				</Tooltip>
				{!open && rollup && <RollupDot rollup={rollup} />}
				<WaitingPill count={waiting} />
			</ContextMenuTrigger>
			<ContextMenuContent>
				<WorkspaceMenuItems cwd={group.workspace.cwd} onPickWorkspace={onPickWorkspace} />
			</ContextMenuContent>
		</ContextMenu>
	);
	return (
		<SidebarGroup className="group/workspace py-0" collapsible={filled} open={open} onOpenChange={onOpenChange} headerActions={newSession} label={label}>
			{filled && (
				<div className="ml-[15px] flex flex-col gap-px border-l border-border pl-1">
					{projects}
					{rows > 0 && (
						<SidebarMenu aria-label={`omp sessions in ${name}`} className="gap-px">
							{children}
						</SidebarMenu>
					)}
				</div>
			)}
		</SidebarGroup>
	);
}

interface MachineFolderProps {
	group: MachineGroup;
	open: boolean;
	onOpenChange: () => void;
	/** The views the panes show, which mark the row whose session is open. */
	layout: View[];
	projectOpen: ProjectsRoute | null;
	/** The roster's folded folders by key, and what folds or unfolds one, which the machine's projects share. */
	collapsed: ReadonlySet<string>;
	toggleGroup: (key: string) => void;
}

/** The flag before a project's name, which turns into a chevron on hover and folds the project's rows; a project with no `rows` keeps the flag alone. Sits in a `group/project` box. */
function ProjectFold({ name, rows, open, onOpenChange }: { name: string; rows: number; open: boolean; onOpenChange: () => void }) {
	if (rows === 0) return <IconFlag1 aria-hidden className="pointer-events-none absolute top-[7px] left-[9px] size-3.5 text-muted-foreground/70" />;
	return (
		<button
			type="button"
			aria-label={`${open ? "Fold" : "Unfold"} ${name}`}
			aria-expanded={open}
			onClick={onOpenChange}
			className="absolute top-0.5 left-1 flex size-6 items-center justify-center rounded-md text-muted-foreground/70 outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-[color:var(--focus-ring)]"
		>
			{open && <IconFlag1 aria-hidden className="size-3.5 group-hover/project:hidden group-has-[button:focus-visible]/project:hidden" />}
			<IconChevronDownSmall aria-hidden className={cn("size-3.5", open ? "hidden group-hover/project:block group-has-[button:focus-visible]/project:block" : "-rotate-90")} />
		</button>
	);
}

interface MachineProjectFolderProps {
	machineId: string;
	group: MachineProject;
	/** Its page is open, which highlights its name. */
	current: boolean;
	open: boolean;
	onOpenChange: () => void;
	layout: View[];
}

/**
 * A paired machine's project: its name, which opens its page here, with its goal in a tooltip and how much of its plan
 * is done, over its live sessions there.
 */
function MachineProjectFolder({ machineId, group: { project, hosts }, current, open, onOpenChange, layout }: MachineProjectFolderProps) {
	const { done, total } = planProgress(project.steps);
	return (
		<li className="list-none">
			<div className="group/project relative">
				<a
					{...activityControl("projects.open")}
					href={hashForMachineProject(machineId, project.id)}
					aria-current={current ? "page" : undefined}
					className={cn(
						"flex h-7 w-full min-w-0 items-center gap-2 rounded-md pr-2 pl-8 text-[13px] text-foreground/85 outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-1 focus-visible:ring-[color:var(--focus-ring)]",
						current && "bg-sidebar-accent font-medium text-foreground",
					)}
				>
					<Tooltip content={project.goal || project.name} side="right">
						<span className="min-w-0 flex-1 truncate">{project.name}</span>
					</Tooltip>
					{total > 0 && <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground/70" aria-label={`${done} of ${total} steps done`}>{`${done}/${total}`}</span>}
					<WaitingPill count={hosts.filter(needsYou).length} />
				</a>
				<ProjectFold name={project.name} rows={hosts.length} open={open} onOpenChange={onOpenChange} />
			</div>
			{open && hosts.length > 0 && (
				<SidebarMenu aria-label={`omp sessions in ${project.name}`} className="ml-[15px] w-auto gap-px border-l border-border pl-1">
					{hosts.map(host => (
						<RemoteHostRow key={host.instanceId} host={host} placement={rowPlacement(layout, { kind: "live", instanceId: host.instanceId, agentId: null })} />
					))}
				</SidebarMenu>
			)}
		</li>
	);
}

/**
 * A paired machine in the roster: its open projects, read from it while the folder is open, each over its sessions, then
 * its other sessions, which open here through this computer, and on hover New session, which starts one there.
 * Folded, its label shows the most urgent status of its sessions; offline, an amber badge and how long since they were last heard.
 */
function MachineFolder({ group: { machine, hosts, needsUpdate }, open, layout, projectOpen, onOpenChange, collapsed, toggleGroup }: MachineFolderProps) {
	useMinute();
	const { openNewSession } = useDashboardActions();
	const { waiting, rollup } = groupAttention(hosts);
	const lastSeenAt = machine.lastSeenAt === null ? null : Date.parse(machine.lastSeenAt);
	const online = lastSeenAt === null && !needsUpdate;
	const read = machineProjectsStore.usePolling(machine.id, online && open).read?.data.projects;
	const placed = useMemo(() => machineProjects(hosts, online ? (read ?? []) : []), [hosts, online, read]);
	// A session starts there only while the machine answers on this build.
	const newSession = online && (
		<SidebarGroupActions className="top-0 flex h-7 items-center opacity-0 group-hover/machine:opacity-100 focus-within:opacity-100">
			<SidebarGroupAction aria-label={`New session on ${machine.name}`} onClick={() => openNewSession({ machine: machine.id })}>
				<IconPlusSmall />
			</SidebarGroupAction>
		</SidebarGroupActions>
	);
	return (
		<SidebarGroup className="group/machine py-0" collapsible open={open} onOpenChange={onOpenChange} headerActions={newSession || undefined}>
			<SidebarGroupLabel icon={IconImac} className="h-7 text-[13px] text-foreground/85 hover:text-foreground">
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
				{placed.projects.map(group => {
					const key = `machine-project:${machine.id}:${group.project.id}`;
					const current = projectOpen?.machine === machine.id && projectOpen.open === group.project.id;
					return <MachineProjectFolder key={key} machineId={machine.id} group={group} current={current} open={!collapsed.has(key)} onOpenChange={() => toggleGroup(key)} layout={layout} />;
				})}
				{placed.rest.map(host => (
					<RemoteHostRow key={host.instanceId} host={host} placement={rowPlacement(layout, { kind: "live", instanceId: host.instanceId, agentId: null })} />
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
				<ProjectFold name={project.name} rows={rows} open={open} onOpenChange={onOpenChange} />
			</div>
			{rows > 0 && open && (
				<SidebarMenu aria-label={`omp sessions in ${project.name}`} className="ml-[15px] w-auto gap-px border-l border-border pl-1">
					{children}
				</SidebarMenu>
			)}
		</SidebarGroup>
	);
}

/** The workspace a project's folder sits in: the one it belongs to, else the one its first session runs in; `null` with neither. */
function projectHome({ project, hosts, past }: ProjectGroup): string | null {
	if (project.workspace) return project.workspace;
	const first = hosts[0] ?? past[0];
	return first ? workspaceOf(first).cwd : null;
}

interface RosterProps {
	/** Picks the sidebar's workspace, which the workspace picker calls. */
	onPickWorkspace: (cwd: string | null) => void;
	/** The workspaces, as {@link listWorkspaces} lists them, which the picker offers. */
	workspaces: Workspace[];
	/** Every visible live session, in every workspace, which the picker counts the waiting ones of. */
	hosts: RosterHost[];
	/** The sessions under the selected workspace that match `query`, less those in an open project. */
	lists: SidebarSessions;
	/** The open projects with their sessions of the sidebar, each in its workspace's folder; empty while Projects is off. */
	projects: ProjectGroup[];
	/** The pinned sessions' ids, which a project folder's rows mark as pinned. */
	pinnedIds: ReadonlySet<string>;
	/** The live sessions of `lists` by workspace. */
	groups: WorkspaceGroup[];
	/** The paired machines' sessions, each machine's in its own folder after the workspaces. */
	machines: MachineGroup[];
	/** What the search field holds; it narrows `lists`. */
	query: string;
	onQuery: (query: string) => void;
	/** Pin session `sessionId`, or unpin it when it is pinned; the same function on every render. */
	onTogglePin: (sessionId: string) => void;
	/** Views on screen; their sessions' rows are highlighted, and marked while they share the screen with another pane. */
	open: View[];
	/** The Projects page's route while it is open, whose project is highlighted in its workspace's or its machine's folder; `null` on any other page. */
	projectOpen: ProjectsRoute | null;
	/** The sessions routine runs started: the Routines section lists those that wait on your review, and neither their workspace nor Past lists any. */
	routineSessionIds: ReadonlySet<string>;
	/** The sessions repair actions started: listed under **Repairs** while they need nothing from you, and in their workspace while they do. */
	repairSessionIds: ReadonlySet<string>;
}

/** How a routine's session ends once nothing waits on your review: it found nothing and ended itself, you archived it, its work merged, or its project's Pilot ended it. */
const REVIEWED_ENDS: Record<EndCause, boolean> = { self: true, user: true, merge: true, pilot: true, idle: false, memory: false, discard: false };

interface PinnedGroupProps {
	pinned: SidebarSessions["pinned"];
	/** Views on screen, whose rows are highlighted. */
	open: View[];
	/** Each row names its workspace, as with all workspaces shown. */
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
					<HostRow key={host.instanceId} session={host} pinned placement={rowPlacement(open, { kind: "live", instanceId: host.instanceId, agentId: null })} showWorkspace={showWorkspace} onTogglePin={onTogglePin} />
				))}
				{pinned.past.map(session => (
					<PastRow key={session.sessionId} session={session} pinned placement={rowPlacement(open, { kind: "past", sessionId: session.sessionId })} showWorkspace={showWorkspace} onTogglePin={onTogglePin} />
				))}
			</SidebarMenu>
		</SidebarGroup>
	);
}

/**
 * The roster: each workspace holds its live sessions, newest started first so a row stays put while its status changes,
 * and Past lists the interrupted and ended ones, even one on screen that Past does not show.
 */
export function Roster({ workspaces, hosts, lists, projects, pinnedIds, groups, machines, query, onQuery, onTogglePin, open, projectOpen, onPickWorkspace, routineSessionIds, repairSessionIds }: RosterProps) {
	const [seen] = useSeenProjects();
	const ownProjectOpen = projectOpen?.machine === undefined ? projectOpen?.open : undefined;
	const { start, dismissStart, changeModule } = useDashboardActions();
	const { connected, starts: { resumeAll }, scope: { workspace } } = useDashboardStatus();
	useShortcuts({ projectsNew: () => (connected ? createProject(changeModule, workspace) : false) });
	const [collapsed, toggleGroup] = useStoredKeys(COLLAPSED_GROUPS_KEY);
	const [pastOpen, setPastOpen] = useStoredState(PAST_OPEN_KEY, raw => raw === "true");
	const [pastShown, setPastShown] = useState(PAST_PAGE);
	const [allGroups, setAllGroups] = useState(false);
	// The search field shows while you search: opened by its button or shortcut, it stays while it holds a query.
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
	const { pinned, interrupted } = lists;
	const allPast = useMemo(() => pastRows(lists), [lists]);
	const pastSessions = useMemo(() => allPast.filter(session => !routineSessionIds.has(session.sessionId) && !repairSessionIds.has(session.sessionId)), [allPast, routineSessionIds, repairSessionIds]);
	const routinePast = useMemo(() => allPast.filter(session => routineSessionIds.has(session.sessionId) && !(session.ended && REVIEWED_ENDS[session.ended])), [allPast, routineSessionIds]);
	const routineHosts = groups.flatMap(group => group.hosts.filter(host => routineSessionIds.has(host.sessionId) && stopOf(host) !== null));
	// A repair stays under Repairs while it works or waits on GitHub, moves to its workspace once it stops for you, and leaves once it ends as a routine's session does.
	const repairPast = useMemo(() => allPast.filter(session => repairSessionIds.has(session.sessionId) && !(session.ended && REVIEWED_ENDS[session.ended])), [allPast, repairSessionIds]);
	const repairHosts = groups.flatMap(group => group.hosts.filter(host => repairSessionIds.has(host.sessionId) && stopOf(host) === null));
	const workspaceGroups = useMemo(
		() => groups.map(group => ({ ...group, hosts: group.hosts.filter(host => (!routineSessionIds.has(host.sessionId) || awaitsScheduled(host)) && (!repairSessionIds.has(host.sessionId) || stopOf(host) !== null)) })),
		[groups, routineSessionIds, repairSessionIds],
	);
	const waitingHosts = groups.flatMap(group => group.hosts.filter(host => awaitsScheduled(host) && !repairSessionIds.has(host.sessionId)));
	const resumingAll = resumeAll?.phase === "starting";
	/** The search field narrows the lists, so a workspace left empty hides rather than showing no sessions. */
	const filtering = query.trim() !== "";
	const showWorkspace = workspace === null;
	const folders = rosterFolders(workspaceGroups, { limit: GROUPS_SHOWN, all: allGroups, filtering });
	const shownCwds = new Set(folders.shown.map(folder => folder.group.workspace.cwd));
	const projectsByCwd = Map.groupBy(
		projects.filter(group => !filtering || group.hosts.length + group.past.length > 0),
		group => {
			const home = projectHome(group);
			return home !== null && shownCwds.has(home) ? home : null;
		},
	);
	/** A project's folder; inside workspace `home`, its rows name their workspace only when it differs. */
	const projectFolder = (group: ProjectGroup, home: string | null) => {
		const row = (session: RosterHost | PastSession) => {
			const isPinned = pinnedIds.has(session.sessionId);
			const badged = home === null ? showWorkspace : workspaceOf(session).cwd !== home;
			const pilot = group.project.pilot?.sessionId === session.sessionId ? group.project.pilot : undefined;
			return "instanceId" in session ? hostRow(session, isPinned, badged, pilot) : pastRow(session, isPinned, badged, pilot);
		};
		return (
			<ProjectFolder
				key={group.project.id}
				group={group}
				current={group.project.id === ownProjectOpen}
				unread={group.project.id !== ownProjectOpen && isUnread(group.project, seen)}
				open={!collapsed.has(`project:${group.project.id}`)}
				onOpenChange={() => toggleGroup(`project:${group.project.id}`)}
			>
				{projectRows(group).map(row)}
			</ProjectFolder>
		);
	};
	const looseProjects = projectsByCwd.get(null) ?? [];
	const hostRow = (host: SidebarSessions["running"][number], isPinned: boolean, badged: boolean, pilot?: ProjectPilot) => (
		<HostRow key={host.instanceId} session={host} pinned={isPinned} placement={rowPlacement(open, { kind: "live", instanceId: host.instanceId, agentId: null })} showWorkspace={badged} onTogglePin={onTogglePin} pilot={pilot} />
	);
	const pastRow = (session: PastSession, isPinned: boolean, badged: boolean, pilot?: ProjectPilot) => (
		<PastRow key={session.sessionId} session={session} pinned={isPinned} placement={rowPlacement(open, { kind: "past", sessionId: session.sessionId })} showWorkspace={badged} onTogglePin={onTogglePin} pilot={pilot} />
	);
	const hiddenPast = pastSessions.length - pastShown;
	const nothing = pinned.hosts.length + pinned.past.length === 0 && projects.every(group => group.hosts.length + group.past.length === 0) && folders.shown.every(folder => folder.rows === 0) && allPast.length === 0;
	const routineCount = routineHosts.length + routinePast.length;
	const repairCount = repairHosts.length + repairPast.length;
	return (
		<>
			<SidebarGroup className="gap-1 pt-4 pb-1">
				<div className="flex h-6 min-w-0 items-center gap-0.5">
					<SidebarWorkspacePicker workspaces={workspaces} hosts={hosts} onPick={onPickWorkspace} />
					<SidebarGroupActions className="relative top-auto right-auto ml-auto h-6 shrink-0 pr-1.5">
						{!searchShown && (
							<Tooltip content="Search sessions" shortcut={shortcutLabels("sessionSearch")} delayDuration={QUICK_TOOLTIP_DELAY}>
								<SidebarGroupAction asChild>
									<button type="button" aria-label="Search sessions" onClick={() => setSearching(true)}>
										<IconMagnifyingGlass />
									</button>
								</SidebarGroupAction>
							</Tooltip>
						)}
						{interrupted.length > 0 && (
							<Tooltip content={resumingAll ? "Resuming…" : `Resume all ${interrupted.length} interrupted`} disabled={resumingAll || !connected}>
								<SidebarGroupAction asChild className="disabled:pointer-events-none disabled:opacity-50">
									<button
										type="button"
										aria-label={resumingAll ? "Resuming interrupted sessions" : "Resume all interrupted sessions"}
										disabled={resumingAll || !connected}
										onClick={() => start({ kind: "resume-all", sessionIds: interrupted.map(session => session.sessionId) })}
									>
										{resumingAll ? <IconLoader className="animate-spin" /> : <IconArrowLoopDownLeft />}
									</button>
								</SidebarGroupAction>
							</Tooltip>
						)}
					</SidebarGroupActions>
				</div>
				{resumeAll?.phase === "failed" && (
					<p role="alert" className="flex items-start gap-2 rounded-md bg-destructive/10 px-2 py-1.5 text-xs text-destructive-foreground">
						<span className="min-w-0 flex-1">{resumeAll.error}</span>
						<button type="button" className="shrink-0 underline-offset-2 hover:underline" onClick={() => dismissStart("resume-all")}>
							Dismiss
						</button>
					</p>
				)}
				{searchShown && (
					<SidebarSearch
						label="Filter the sidebar's sessions"
						placeholder="Search sessions"
						query={query}
						onQuery={onQuery}
						shortcut="sessionSearch"
						autoFocus={searching}
						onLeave={() => setSearching(false)}
					/>
				)}
			</SidebarGroup>
			{filtering && nothing && <p className="px-4 py-2 text-xs text-muted-foreground">{`No sessions match “${query.trim()}”`}</p>}
			<PinnedGroup pinned={pinned} open={open} showWorkspace={showWorkspace} onTogglePin={onTogglePin} />
			{looseProjects.length > 0 && <SidebarGroup className="gap-1 py-0">{looseProjects.map(group => projectFolder(group, null))}</SidebarGroup>}
			{folders.shown.map(folder => {
				const { cwd, cwdDisplay } = folder.group.workspace;
				const key = `workspace:${cwd}`;
				const own = projectsByCwd.get(cwd) ?? [];
				return (
					<WorkspaceFolder key={cwd} folder={folder} name={workspaceName(cwdDisplay)} open={!collapsed.has(key)} onOpenChange={() => toggleGroup(key)} projects={own.map(group => projectFolder(group, cwd))} projectCount={own.length} onPickWorkspace={onPickWorkspace}>
						{folder.group.hosts.filter(host => !awaitsScheduled(host)).map(host => hostRow(host, false, false))}
						{folder.group.past.map(session => pastRow(session, false, false))}
					</WorkspaceFolder>
				);
			})}
			{(folders.more > 0 || (allGroups && folders.foldable)) && (
				<SidebarGroup className="py-0">
					<SidebarMenu>
						<SidebarMenuItem>
							<SidebarMenuButton icon={IconDotGrid1x3Horizontal} className="text-muted-foreground" onClick={() => setAllGroups(all => !all)}>
								{folders.more > 0 ? `${folders.more} more workspace${folders.more === 1 ? "" : "s"}` : "Fewer workspaces"}
							</SidebarMenuButton>
						</SidebarMenuItem>
					</SidebarMenu>
				</SidebarGroup>
			)}
			{!filtering &&
				machines.map(group => {
					const key = `machine:${group.machine.id}`;
					return <MachineFolder key={key} group={group} open={!collapsed.has(key)} layout={open} projectOpen={projectOpen} onOpenChange={() => toggleGroup(key)} collapsed={collapsed} toggleGroup={toggleGroup} />;
				})}
			{routineCount > 0 && (
				<SidebarGroup collapsible open={!collapsed.has("routines")} onOpenChange={() => toggleGroup("routines")}>
					<SidebarGroupLabel icon={IconArrowsRepeat}>
						Routines
						<span className="tabular-nums text-muted-foreground/70">{routineCount}</span>
					</SidebarGroupLabel>
					<SidebarMenu aria-label="Routine omp sessions" className="gap-px">
						{routineHosts.map(host => hostRow(host, false, showWorkspace))}
						{routinePast.map(session => pastRow(session, false, showWorkspace))}
					</SidebarMenu>
				</SidebarGroup>
			)}
			{repairCount > 0 && (
				<SidebarGroup collapsible open={!collapsed.has("repairs")} onOpenChange={() => toggleGroup("repairs")}>
					<SidebarGroupLabel icon={IconBandage}>
						Repairs
						<span className="tabular-nums text-muted-foreground/70">{repairCount}</span>
					</SidebarGroupLabel>
					<SidebarMenu aria-label="Repair omp sessions" className="gap-px">
						{repairHosts.map(host => hostRow(host, false, showWorkspace))}
						{repairPast.map(session => pastRow(session, false, showWorkspace))}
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
						{waitingHosts.map(host => hostRow(host, false, showWorkspace))}
					</SidebarMenu>
				</SidebarGroup>
			)}
			{(!filtering || pastSessions.length > 0) && (
				<SidebarGroup collapsible open={pastOpen} onOpenChange={setPastOpen}>
					<SidebarGroupLabel>
						{pastSessions.length === 0 ? "No past sessions" : "Past"}
						{pastSessions.length > 0 && <span className="tabular-nums text-muted-foreground/70">{pastSessions.length}</span>}
					</SidebarGroupLabel>
					<SidebarMenu aria-label="Past omp sessions" className="gap-px">
						{pastSessions.slice(0, pastShown).map(session => pastRow(session, false, showWorkspace))}
						{hiddenPast > 0 && (
							<SidebarMenuItem>
								<SidebarMenuButton className="text-muted-foreground" onClick={() => setPastShown(shown => shown + PAST_PAGE)}>
									{`Show ${Math.min(hiddenPast, PAST_PAGE)} more`}
								</SidebarMenuButton>
							</SidebarMenuItem>
						)}
					</SidebarMenu>
				</SidebarGroup>
			)}
		</>
	);
}
