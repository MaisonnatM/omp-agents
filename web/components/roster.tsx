/** The left sidebar's roster: the sessions that need you, the working ones, and the settled ones, then the routines' and repairs' to review, the projects, the paired machines, and the past sessions. */
import { IconArchive, IconArrowLoopDownLeft, IconChevronRightSmall, IconFlag1, IconImac, IconLoader, IconPencil, IconPlusSmall } from "central-icons";
import { type ReactNode, useMemo, useState } from "react";
import { planProgress, type Project, type ProjectPilot } from "../../src/shared/projects";
import type { PastSession, RosterHost, View } from "../../src/shared/sessions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger, MenuItem, MenuLinkItem, MenuSeparator } from "@/components/ui/menu";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { collapseSpaces } from "../../src/shared/collapse-spaces";
import { activityControl } from "../activity";
import { age, sessionsWaiting } from "../labels";
import { machineProjectsStore } from "../reads";
import { hashForMachineProject, hashForProject } from "../routing";
import { type MachineGroup, type RosterSections, rowPlacement } from "../sessions";
import { useShortcuts } from "../shortcuts";
import { useStoredKeys, useStoredState } from "../stored-state";
import { useMinute } from "../use-minute";
import { CountPill } from "./count-pill";
import { useDashboardActions, useDashboardStatus } from "./dashboard-context";
import { useInlineDraft } from "./projects/detail";
import type { ProjectsRoute } from "./projects/module";
import { createProject } from "./projects/new-project";
import { isUnread, useSeenProjects } from "./projects/seen";
import { HostRow, PastRow, PilotMark } from "./session-row";
import { UpdateMachineButton } from "./update-machine-button";

const COLLAPSED_GROUPS_KEY = "omp-agents.sidebar-collapsed-groups";
/** Past stays folded until you unfold it, which this browser keeps. */
const PAST_OPEN_KEY = "omp-agents.sidebar-past-open";
/** Past sessions the list shows at first, and how many more each "Show more" adds; the rest stay out of the page until asked for. */
const PAST_PAGE = 100;

interface SectionProps {
	label: string;
	/** How many rows it holds; none shown when omitted. */
	count?: number;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** A button beside the label. */
	action?: ReactNode;
	children: ReactNode;
}

/** A part of the roster, which its label folds. */
function Section({ label, count, open, onOpenChange, action, children }: SectionProps) {
	return (
		<section aria-label={label}>
			<div className="flex h-8 items-center pointer-coarse:h-11">
				<button
					type="button"
					aria-expanded={open}
					onClick={() => onOpenChange(!open)}
					className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-lg px-2 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
				>
					<span className="truncate">{label}</span>
					{count !== undefined && <span className="ml-auto tabular-nums">{count}</span>}
					<IconChevronRightSmall aria-hidden className={cn("size-4 shrink-0 transition-transform motion-reduce:transition-none", open && "rotate-90", count === undefined && "ml-auto")} />
				</button>
				{action}
			</div>
			{open && children}
		</section>
	);
}

/** A project's link in the roster, its own or a paired machine's. */
const PROJECT_LINK =
	"flex h-7 w-full min-w-0 items-center gap-2 rounded-lg px-2 text-[13px] text-foreground/80 outline-none hover:bg-foreground/[0.04] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-11 pointer-coarse:text-[15px]";
const PROJECT_CURRENT = "bg-foreground/[0.07] text-foreground";

interface ProjectRowProps {
	project: Project;
	/** Its page is open, which highlights its name. */
	current: boolean;
	/** Its log has lines you have not seen on its page. */
	unread: boolean;
	/** How many of its sessions need you. */
	waiting: number;
}

/** A project: its name opens its page, with a dot for new log lines; its right-click menu opens, renames, or archives it. */
function ProjectRow({ project, current, unread, waiting }: ProjectRowProps) {
	const { changeModule } = useDashboardActions();
	const { connected } = useDashboardStatus();
	const [renaming, setRenaming] = useState(false);
	const draft = useInlineDraft(project.name, collapseSpaces, name => {
		if (name) changeModule("projects", { op: "rename", projectId: project.id, name });
	});
	if (renaming) {
		return (
			<SidebarMenuItem>
				<input
					{...draft}
					onBlur={event => {
						draft.onBlur(event);
						setRenaming(false);
					}}
					ref={field => field?.focus()}
					aria-label={`Rename ${project.name}`}
					className="h-7 w-full rounded-lg bg-background px-2 text-[13px] outline-none ring-1 ring-[color:var(--focus-ring)] pointer-coarse:h-11 pointer-coarse:text-base"
				/>
			</SidebarMenuItem>
		);
	}
	return (
		<ContextMenu>
			<ContextMenuTrigger render={<SidebarMenuItem />}>
				<Tooltip content={project.goal || project.name} side="right">
					<a {...activityControl("projects.open")} href={hashForProject(project.id)} aria-current={current ? "page" : undefined} className={cn(PROJECT_LINK, current && PROJECT_CURRENT)}>
						<IconFlag1 aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
						<span className="min-w-0 truncate">{project.name}</span>
						{unread && (
							<>
								<span aria-hidden className="size-1.5 shrink-0 rounded-full bg-primary" />
								<span className="sr-only">, new activity</span>
							</>
						)}
						{waiting > 0 && (
							<>
								<CountPill count={waiting} className="ml-auto" />
								<span className="sr-only">{`, ${sessionsWaiting(waiting)}`}</span>
							</>
						)}
					</a>
				</Tooltip>
			</ContextMenuTrigger>
			<ContextMenuContent>
				<MenuLinkItem href={hashForProject(project.id)}>
					<IconFlag1 />
					Open project
				</MenuLinkItem>
				<MenuItem disabled={!connected} onClick={() => setRenaming(true)}>
					<IconPencil />
					Rename
				</MenuItem>
				<MenuSeparator />
				<MenuItem disabled={!connected} onClick={() => changeModule("projects", { op: "archive", projectId: project.id, at: new Date().toISOString() })}>
					<IconArchive />
					Archive project
				</MenuItem>
			</ContextMenuContent>
		</ContextMenu>
	);
}

/** A paired machine's project: its name, which opens its page here, with its Pilot's mark until its plan is done and how much of it is. */
function MachineProjectRow({ machineId, project, current }: { machineId: string; project: Project; current: boolean }) {
	const { done, total } = planProgress(project.steps);
	return (
		<SidebarMenuItem>
			<Tooltip content={project.goal || project.name} side="right">
				<a {...activityControl("projects.open")} href={hashForMachineProject(machineId, project.id)} aria-current={current ? "page" : undefined} className={cn(PROJECT_LINK, "pl-7", current && PROJECT_CURRENT)}>
					<IconFlag1 aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
					<span className="min-w-0 flex-1 truncate">{project.name}</span>
					{project.pilot && (total === 0 || done < total) && <PilotMark pilot={project.pilot} />}
					{total > 0 && <span className="shrink-0 text-xs tabular-nums text-muted-foreground" aria-label={`${done} of ${total} steps done`}>{`${done}/${total}`}</span>}
				</a>
			</Tooltip>
		</SidebarMenuItem>
	);
}

/** A paired machine: its name, how long it has been offline or that it needs an update, New session on it, and its open projects. Its sessions sort with this computer's. */
function MachineRows({ group: { machine, needsUpdate }, projectOpen }: { group: MachineGroup; projectOpen: ProjectsRoute | null }) {
	useMinute();
	const { openNewSession } = useDashboardActions();
	const lastSeenAt = machine.lastSeenAt === null ? null : Date.parse(machine.lastSeenAt);
	// A session starts there, and its projects read, only while the machine answers on this build.
	const online = lastSeenAt === null && !needsUpdate;
	const projects = machineProjectsStore.usePolling(machine.id, online).read?.data.projects ?? [];
	return (
		<>
			<SidebarMenuItem className="flex h-7 items-center gap-2 pl-2 text-[13px] text-foreground/80 pointer-coarse:h-11 pointer-coarse:text-[15px]">
				<IconImac aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
				<span className="min-w-0 flex-1 truncate">{machine.name}</span>
				{lastSeenAt !== null && (
					<Tooltip content={`Last seen ${age(lastSeenAt)} ago.`} side="right">
						<Badge size="compact" color="amber" className="shrink-0" aria-label={`Offline, last seen ${age(lastSeenAt)} ago`}>
							Offline {age(lastSeenAt, { compact: true })}
						</Badge>
					</Tooltip>
				)}
				{needsUpdate && (
					<>
						<Tooltip content={`${machine.name} runs another version of the dashboard. Update it to see its sessions.`} side="right">
							<Badge size="compact" color="amber" className="shrink-0">
								Needs update
							</Badge>
						</Tooltip>
						<UpdateMachineButton id={machine.id} name={machine.name} />
					</>
				)}
				{online && (
					<Tooltip content={`New session on ${machine.name}`}>
						<Button variant="ghost" size="icon-compact" className="shrink-0 text-muted-foreground pointer-coarse:size-11" aria-label={`New session on ${machine.name}`} onClick={() => openNewSession({ machine: machine.id })}>
							<IconPlusSmall />
						</Button>
					</Tooltip>
				)}
			</SidebarMenuItem>
			{online &&
				projects
					.filter(project => !project.archivedAt)
					.map(project => <MachineProjectRow key={project.id} machineId={machine.id} project={project} current={projectOpen?.machine === machine.id && projectOpen.open === project.id} />)}
		</>
	);
}

interface RosterProps {
	/** The sessions under the selected workspace that match `query`, by what they need. */
	sections: RosterSections;
	/** The open projects of the selected workspace; empty while Projects is off. */
	projects: readonly Project[];
	/** The paired machines. */
	machines: MachineGroup[];
	/** What the search field holds, which narrows `sections`. */
	query: string;
	/** Views on screen; their sessions' rows are highlighted, and marked while they share the screen with another pane. */
	open: View[];
	/** The Projects page's route while it is open, whose project is highlighted; `null` on any other page. */
	projectOpen: ProjectsRoute | null;
}

/** The roster: every session sorted by what it needs, so a row moves when its session's state changes, then Projects, Machines, and Past. */
export function Roster({ sections, projects, machines, query, open, projectOpen }: RosterProps) {
	const { needsYou, working, settled, discarded, repairs, repairsPast, routines, past } = sections;
	const [seen] = useSeenProjects();
	const ownProjectOpen = projectOpen?.machine === undefined ? projectOpen?.open : undefined;
	const { start, dismissStart, changeModule } = useDashboardActions();
	const { connected, starts: { resumeAll }, scope: { workspace } } = useDashboardStatus();
	useShortcuts({ projectsNew: () => (connected ? createProject(changeModule, workspace) : false) });
	const [collapsed, toggleGroup] = useStoredKeys(COLLAPSED_GROUPS_KEY);
	const [pastOpen, setPastOpen] = useStoredState(PAST_OPEN_KEY, raw => raw === "true");
	const [pastShown, setPastShown] = useState(PAST_PAGE);
	const pilots = useMemo(() => new Map(projects.flatMap(({ pilot }): [string, ProjectPilot][] => (pilot ? [[pilot.sessionId, pilot]] : []))), [projects]);
	const interrupted = past.filter(session => session.interrupted);
	const resumingAll = resumeAll?.phase === "starting";
	const filtering = query.trim() !== "";
	const live = needsYou.length + working.length + settled.length + discarded.length + repairs.length;
	const hiddenPast = past.length - pastShown;

	const hostRow = (host: RosterHost, card = false) => (
		<HostRow key={host.instanceId} session={host} card={card} placement={rowPlacement(open, { kind: "live", instanceId: host.instanceId, agentId: null })} pilot={pilots.get(host.sessionId)} />
	);
	const pastRow = (session: PastSession) => (
		<PastRow key={session.sessionId} session={session} placement={rowPlacement(open, { kind: "past", sessionId: session.sessionId })} pilot={pilots.get(session.sessionId)} />
	);
	const fold = (key: string) => ({ open: !collapsed.has(key), onOpenChange: () => toggleGroup(key) });

	return (
		<div className="flex flex-col gap-2 px-2 pb-2">
			{resumeAll?.phase === "failed" && (
				<p role="alert" className="flex items-start gap-2 rounded-md bg-destructive/10 px-2 py-1.5 text-xs text-destructive-foreground">
					<span className="min-w-0 flex-1">{resumeAll.error}</span>
					<button type="button" className="shrink-0 underline-offset-2 hover:underline" onClick={() => dismissStart("resume-all")}>
						Dismiss
					</button>
				</p>
			)}
			{filtering
				? live + repairsPast.length + routines.length + past.length === 0 && <p className="px-2 py-2 text-xs wrap-anywhere text-muted-foreground">{`No sessions match “${query.trim()}”`}</p>
				: live === 0 && <p className="px-2 py-2 text-xs text-muted-foreground">No sessions are running.</p>}
			{needsYou.length > 0 && (
				<Section label="Needs you" count={needsYou.length} {...fold("needs-you")}>
					<SidebarMenu aria-label="omp sessions that need you" className="gap-0.5">{needsYou.map(host => hostRow(host, true))}</SidebarMenu>
				</Section>
			)}
			{working.length > 0 && (
				<Section label="Working" count={working.length} {...fold("working")}>
					<SidebarMenu aria-label="Working omp sessions" className="gap-px">{working.map(host => hostRow(host))}</SidebarMenu>
				</Section>
			)}
			{settled.length + discarded.length > 0 && (
				<Section label="Settled" count={settled.length + discarded.length} {...fold("settled")}>
					<SidebarMenu aria-label="Settled omp sessions" className="gap-px">
						{settled.map(host => hostRow(host))}
						{discarded.map(pastRow)}
					</SidebarMenu>
				</Section>
			)}
			{repairs.length + repairsPast.length > 0 && (
				<Section label="Repairs" count={repairs.length + repairsPast.length} {...fold("repairs")}>
					<SidebarMenu aria-label="Repair omp sessions" className="gap-px">
						{repairs.map(host => hostRow(host))}
						{repairsPast.map(pastRow)}
					</SidebarMenu>
				</Section>
			)}
			{routines.length > 0 && (
				<Section label="Routines to review" count={routines.length} {...fold("routines")}>
					<SidebarMenu aria-label="Routine omp sessions" className="gap-px">{routines.map(pastRow)}</SidebarMenu>
				</Section>
			)}
			{!filtering && projects.length > 0 && (
				<Section
					label="Projects"
					{...fold("projects")}
					action={
						<Tooltip content="New project">
							<Button {...activityControl("projects.new")} variant="ghost" size="icon-compact" className="shrink-0 text-muted-foreground pointer-coarse:size-11" aria-label="New project" disabled={!connected} onClick={() => createProject(changeModule, workspace)}>
								<IconPlusSmall />
							</Button>
						</Tooltip>
					}
				>
					<SidebarMenu aria-label="Projects" className="gap-px">
						{projects.map(project => (
							<ProjectRow
								key={project.id}
								project={project}
								current={project.id === ownProjectOpen}
								unread={project.id !== ownProjectOpen && isUnread(project, seen)}
								waiting={needsYou.filter(host => host.machine === null && project.sessionIds.includes(host.sessionId)).length}
							/>
						))}
					</SidebarMenu>
				</Section>
			)}
			{!filtering && machines.length > 0 && (
				<Section label="Machines" {...fold("machines")}>
					<SidebarMenu aria-label="Machines" className="gap-px">
						{machines.map(group => (
							<MachineRows key={group.machine.id} group={group} projectOpen={projectOpen} />
						))}
					</SidebarMenu>
				</Section>
			)}
			{past.length > 0 && (
				<Section
					label="Past"
					count={past.length}
					open={pastOpen}
					onOpenChange={setPastOpen}
					action={
						interrupted.length > 0 && (
							<Tooltip content={resumingAll ? "Resuming…" : `Resume all ${interrupted.length} interrupted`} disabled={resumingAll || !connected}>
								<Button
									variant="ghost"
									size="icon-compact"
									className="shrink-0 text-muted-foreground pointer-coarse:size-11"
									aria-label={resumingAll ? "Resuming interrupted sessions" : "Resume all interrupted sessions"}
									disabled={resumingAll || !connected}
									onClick={() => start({ kind: "resume-all", sessionIds: interrupted.map(session => session.sessionId) })}
								>
									{resumingAll ? <IconLoader className="animate-spin" /> : <IconArrowLoopDownLeft />}
								</Button>
							</Tooltip>
						)
					}
				>
					<SidebarMenu aria-label="Past omp sessions" className="gap-px">
						{past.slice(0, pastShown).map(pastRow)}
						{hiddenPast > 0 && (
							<SidebarMenuItem>
								<SidebarMenuButton className="text-muted-foreground" onClick={() => setPastShown(shown => shown + PAST_PAGE)}>
									{`Show ${Math.min(hiddenPast, PAST_PAGE)} more`}
								</SidebarMenuButton>
							</SidebarMenuItem>
						)}
					</SidebarMenu>
				</Section>
			)}
		</div>
	);
}
