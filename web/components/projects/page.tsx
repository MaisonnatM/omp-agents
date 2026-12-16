/**
 * The Projects page: the selected Workspace's projects in a table, with a search, or the open project's page; under it,
 * each online paired machine's projects in their own table, each row unfolding its plan, read through this computer.
 */
import { IconChevronRightSmall, IconFlag1, IconMagnifyingGlass, IconPlusSmall } from "central-icons";
import type { MachineView } from "../../../src/shared/machines";
import { type ReactNode, type Ref, useRef, useState } from "react";
import { openProjects, planProgress, type Project, type ProjectList, type ProjectState, projectState } from "../../../src/shared/projects";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { activityControl } from "../../activity";
import { isPhonePage } from "../../api";
import { machineProjectsStore, machinesStore } from "../../reads";
import { hashForProject } from "../../routing";
import { useShortcuts } from "../../shortcuts";
import { Age } from "../age";
import { useDashboardActions, useDashboardStatus } from "../dashboard-context";
import { ShortcutChip } from "../kbd";
import { PageFrame } from "../list-page";
import type { CoreData } from "../module-views";
import { ProjectDetail } from "./detail";
import { inWorkspace, projectSearch } from "./filter";
import { PROJECTS_PAGE, type ProjectsRoute } from "./module";
import { createProject } from "./new-project";
import { type OnProjectChange, StatusBadge, type StatusTone } from "./parts";
import { isUnread, useSeenProjects } from "./seen";

interface ProjectsPageProps {
	route: ProjectsRoute;
	core: CoreData;
	state: ProjectList | null;
	disabled: boolean;
	onChange: OnProjectChange;
}

const ABOUT = PROJECTS_PAGE.about;

const HEAD = "h-10 font-medium whitespace-nowrap";

/** Each project state's words and dot: color only for the two that ask for a look, one running and one stalled. */
const STATE_BADGE: Record<ProjectState, { label: string; tone: StatusTone }> = {
	running: { label: "Running", tone: "info" },
	stalled: { label: "Stalled", tone: "warning" },
	done: { label: "Done", tone: null },
	idle: { label: "No plan", tone: null },
	archived: { label: "Archived", tone: null },
};

export function ProjectsPage({ route, core, state, disabled, onChange }: ProjectsPageProps) {
	const { workspace } = useDashboardStatus().scope;
	const { changeModule } = useDashboardActions();
	const [query, setQuery] = useState("");
	const [seen] = useSeenProjects();
	const table = useRef<HTMLElement>(null);
	const search = useRef<HTMLInputElement>(null);
	// The table's keys; an open project's plan, mounted later, hears them first.
	const step = (by: 1 | -1): false | undefined => {
		const rows = [...(table.current?.querySelectorAll<HTMLAnchorElement>("a[data-project-row]") ?? [])];
		if (rows.length === 0) return false;
		const at = rows.findIndex(row => row === document.activeElement);
		const next = at < 0 ? rows[by === 1 ? 0 : rows.length - 1] : rows[at + by];
		next?.focus();
		next?.scrollIntoView({ block: "nearest" });
	};
	useShortcuts({
		projectsNext: () => step(1),
		projectsPrevious: () => step(-1),
		projectsSearch: () => {
			if (!search.current) return false;
			search.current.focus();
		},
		projectsNew: () => {
			if (disabled) return false;
			createProject(changeModule, workspace);
		},
		projectsClose: () => {
			if (route.open === null) return false;
			location.hash = hashForProject(null);
		},
	});
	if (state === null) {
		return (
			<PageFrame title="Projects" meta={ABOUT}>
				<div className="@container mx-auto w-full max-w-5xl px-6 py-6">
					<ProjectsTable label="Loading your projects" busy>
						{[0.5, 0.35, 0.42].map(width => (
							<tr key={width} className="h-10 border-b border-border/60 last:border-b-0">
								<td className="px-4">
									<Skeleton line width={`${width * 100}%`} />
								</td>
								<td className="px-3 @max-4xl:hidden">
									<Skeleton line width={48} />
								</td>
								<td className="px-3">
									<Skeleton line width="100%" />
								</td>
								<td className="px-3 @max-3xl:hidden">
									<Skeleton line width={72} className="ml-auto" />
								</td>
								<td className="px-4">
									<Skeleton line width={48} className="ml-auto" />
								</td>
							</tr>
						))}
					</ProjectsTable>
				</div>
			</PageFrame>
		);
	}
	const shown = route.open === null ? undefined : state.projects.find(project => project.id === route.open);
	if (shown) return <ProjectDetail key={shown.id} project={shown} sessions={core.sessions} workspaces={core.workspaces} disabled={disabled} onChange={onChange} />;
	const here = state.projects.filter(project => inWorkspace(project, workspace));
	const open = openProjects({ projects: here });
	const archived = here.filter(project => project.archivedAt !== undefined);
	const matches = projectSearch(query);
	const listed = [...open, ...archived].filter(matches);
	if (here.length === 0) {
		return (
			<PageFrame title="Projects" meta={ABOUT}>
				<Empty className="mx-auto max-w-5xl px-6 py-16">
					<EmptyHeader>
						<EmptyMedia variant="icon">
							<IconFlag1 />
						</EmptyMedia>
						<EmptyTitle>{state.projects.length === 0 ? "No projects yet" : "No projects in this Workspace"}</EmptyTitle>
						<EmptyDescription>A project gathers the sessions of one effort, with its goal, plan, decisions, and log, which each session in it gets at its start.</EmptyDescription>
					</EmptyHeader>
					<NewProjectButton disabled={disabled} />
				</Empty>
				<div className="mx-auto w-full max-w-5xl px-6 pb-6">
					<MachinesProjects core={core} />
				</div>
			</PageFrame>
		);
	}
	const live = new Set(core.sessions.hosts.map(host => host.sessionId));
	return (
		<PageFrame title="Projects" meta={open.length === 0 ? "No open project" : `${open.length} open`} actions={<NewProjectButton disabled={disabled} />}>
			<div className="@container mx-auto flex w-full max-w-5xl flex-col gap-3 px-6 py-6">
				<label className="flex h-8 w-full max-w-sm items-center gap-2 rounded-md border border-border bg-background px-2 text-sm focus-within:ring-2 focus-within:ring-ring">
					<IconMagnifyingGlass className="size-4 shrink-0 text-muted-foreground" />
					<input
						{...activityControl("projects.search")}
						ref={search}
						type="search"
						aria-label="Search projects"
						placeholder="Search names, goals, steps, decisions, and logs"
						value={query}
						onChange={event => setQuery(event.target.value)}
						onKeyDown={event => {
							if (event.key === "Escape" && query === "") event.currentTarget.blur();
						}}
						className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
					/>
					{query === "" && <ShortcutChip id="projectsSearch" />}
				</label>
				<ProjectsTable ref={table} label="Projects">
					{listed.map(project => (
						<ProjectRow key={project.id} project={project} state={projectState(project, live)} running={project.sessionIds.filter(id => live.has(id)).length} unread={isUnread(project, seen)} />
					))}
					{listed.length === 0 && (
						<tr>
							<td colSpan={5} className="px-4 py-3 text-sm text-muted-foreground">
								No project matches “{query.trim()}”.
							</td>
						</tr>
					)}
				</ProjectsTable>
				<MachinesProjects core={core} />
			</div>
		</PageFrame>
	);
}

/** Every online paired machine's projects, one table each under its name; none on a phone, which reaches no machine. */
function MachinesProjects({ core }: { core: CoreData }) {
	const machines = machinesStore.usePolling(null, !isPhonePage()).read?.data ?? [];
	return machines.filter(machine => machine.state.kind === "online").map(machine => <MachineProjects key={machine.id} machine={machine} core={core} />);
}

/**
 * Machine `machine`'s open projects, then its archived ones, read every 15 seconds through this computer; a row unfolds
 * its plan rather than opening, since the project is that machine's to change.
 */
function MachineProjects({ machine, core }: { machine: MachineView; core: CoreData }) {
	const entry = machineProjectsStore.usePolling(machine.id);
	const [unfolded, setUnfolded] = useState<string | null>(null);
	const projects = entry.read?.data.projects ?? null;
	const live = new Set(core.remoteHosts.filter(host => host.machine?.id === machine.id).map(host => host.sessionId));
	const listed = projects === null ? [] : [...openProjects({ projects }), ...projects.filter(project => project.archivedAt !== undefined)];
	return (
		<section aria-label={`Projects on ${machine.name}`} className="flex flex-col gap-2 pt-3">
			<h2 className="text-sm font-medium">On {machine.name}</h2>
			{projects === null ? (
				<p className="text-sm text-muted-foreground">{entry.error ?? `Reading ${machine.name}'s projects…`}</p>
			) : listed.length === 0 ? (
				<p className="text-sm text-muted-foreground">No projects on {machine.name}.</p>
			) : (
				<ProjectsTable label={`Projects on ${machine.name}`}>
					{listed.map(project => (
						<ProjectRow
							key={project.id}
							project={project}
							state={projectState(project, live)}
							running={project.sessionIds.filter(id => live.has(id)).length}
							unread={false}
							plan={{ unfolded: unfolded === project.id, onToggle: () => setUnfolded(unfolded === project.id ? null : project.id) }}
						/>
					))}
				</ProjectsTable>
			)}
		</section>
	);
}

/** The projects table's frame and header, around `children`' rows; `busy` while it holds stand-ins for rows still loading. */
function ProjectsTable({ ref, label, busy = false, children }: { ref?: Ref<HTMLElement>; label: string; busy?: boolean; children: ReactNode }) {
	return (
		<section ref={ref} aria-label={label} aria-busy={busy || undefined} className="overflow-hidden rounded-xl border border-border">
			<table className="w-full table-fixed text-sm">
				<caption className="sr-only">{busy ? label : "Every project, open ones first"}</caption>
				<thead>
					<tr className="border-b border-border text-left text-xs text-muted-foreground">
						<th scope="col" className={cn(HEAD, "px-4")}>
							Project
						</th>
						<th scope="col" className={cn(HEAD, "w-24 px-3 @max-4xl:hidden")}>
							Status
						</th>
						<th scope="col" className={cn(HEAD, "w-40 px-3")}>
							Progress
						</th>
						<th scope="col" className={cn(HEAD, "w-32 px-3 text-right @max-3xl:hidden")}>
							Sessions
						</th>
						<th scope="col" className={cn(HEAD, "w-28 px-4 text-right")}>
							Last update
						</th>
					</tr>
				</thead>
				<tbody>{children}</tbody>
			</table>
		</section>
	);
}

function NewProjectButton({ disabled }: { disabled: boolean }) {
	const { changeModule } = useDashboardActions();
	const { workspace } = useDashboardStatus().scope;
	return (
		<Button {...activityControl("projects.new")} size="compact" leadingIcon={IconPlusSmall} disabled={disabled} onClick={() => createProject(changeModule, workspace)}>
			New project
		</Button>
	);
}

/**
 * A project's row: its name, which opens it, with a dot while its log has lines you have not seen, its state, how much of
 * its plan is done, its sessions, and when it was last logged. With `plan`, as on a paired machine's project, its name
 * unfolds the plan's steps under the row instead.
 */
function ProjectRow({ project, state, running, unread, plan }: { project: Project; state: ProjectState; running: number; unread: boolean; plan?: { unfolded: boolean; onToggle: () => void } }) {
	const archived = project.archivedAt !== undefined;
	const { done, total } = planProgress(project.steps);
	const sessions = project.sessionIds.length;
	const last = project.log.at(-1);
	const badge = STATE_BADGE[state];
	const name = (
		<>
			{plan ? <IconChevronRightSmall className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", plan.unfolded && "rotate-90")} /> : <IconFlag1 className="size-3.5 shrink-0 text-muted-foreground" />}
			<span className={cn("truncate", !archived && "font-medium")}>{project.name}</span>
			{unread && (
				<>
					<span className="size-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
					<span className="sr-only">, new activity</span>
				</>
			)}
		</>
	);
	const rowLink = "flex min-w-0 items-center gap-2.5 after:absolute after:inset-0 hover:underline";
	return (
		<>
		<tr className={cn("relative h-10 border-b border-border/60 last:border-b-0 hover:bg-accent/50 has-[:focus-visible]:bg-accent/50", archived && "text-muted-foreground")}>
			<td className="px-4">
				<Tooltip content={project.name}>
					{plan ? (
						<button type="button" aria-expanded={plan.unfolded} onClick={plan.onToggle} className={cn(rowLink, "w-full text-left")}>
							{name}
						</button>
					) : (
						<a {...activityControl("projects.open")} data-project-row href={hashForProject(project.id)} className={rowLink}>
							{name}
						</a>
					)}
				</Tooltip>
			</td>
			<td className="px-3 @max-4xl:hidden">
				<StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
			</td>
			<td className="px-3">
				{total === 0 ? (
					<span className="text-xs text-muted-foreground">No steps</span>
				) : (
					<div className="flex items-center gap-2.5">
						<div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={`${project.name} plan progress`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
							<div className={cn("h-full rounded-full", archived ? "bg-muted-foreground" : "bg-success")} style={{ width: `${(done / total) * 100}%` }} />
						</div>
						<span className="shrink-0 text-right text-xs text-muted-foreground tabular-nums">
							{done}/{total}
						</span>
					</div>
				)}
			</td>
			<td className="px-3 text-right text-xs whitespace-nowrap text-muted-foreground tabular-nums @max-3xl:hidden">{sessions === 0 ? "None" : `${running} of ${sessions} running`}</td>
			<td className="px-4 text-right text-xs whitespace-nowrap text-muted-foreground tabular-nums">
				{last ? (
					<time dateTime={last.at}>
						<Age at={Date.parse(last.at)} compact exact className="tabular-nums" /> ago
					</time>
				) : (
					"—"
				)}
			</td>
		</tr>
		{plan?.unfolded && (
			<tr className="border-b border-border/60 last:border-b-0">
				<td colSpan={5} className="px-4 py-2">
					{project.goal !== "" && <p className="pb-1.5 text-xs text-muted-foreground">{project.goal}</p>}
					{total === 0 ? (
						<p className="text-xs text-muted-foreground">No steps in its plan.</p>
					) : (
						<ol aria-label={`${project.name} plan`} className="flex flex-col gap-1 text-sm">
							{project.steps.map(step => (
								<li key={step.id} className={cn("flex gap-2", step.done && "text-muted-foreground line-through")}>
									<span aria-hidden>{step.done ? "✓" : "○"}</span>
									<span className="sr-only">{step.done ? "Done: " : "To do: "}</span>
									{step.text}
								</li>
							))}
						</ol>
					)}
				</td>
			</tr>
		)}
		</>
	);
}
