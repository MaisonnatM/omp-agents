/** The Projects page: the selected Workspace's projects in a table, with a search, or the open project's page. */
import { IconFlag1, IconMagnifyingGlass, IconPlusSmall } from "central-icons";
import { useState } from "react";
import { openProjects, type Project, type ProjectList } from "../../../src/shared/projects";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { cn } from "@/lib/utils";
import { activityControl } from "../../activity";
import { hashForProject } from "../../routing";
import { Age } from "../age";
import { useDashboardActions, useDashboardStatus } from "../dashboard-context";
import { PageFrame } from "../list-page";
import type { CoreData } from "../module-views";
import { ProjectDetail } from "./detail";
import { inWorkspace, projectSearch } from "./filter";
import { PROJECTS_PAGE, type ProjectsRoute } from "./module";
import { createProject } from "./new-project";
import { type OnProjectChange, StatusBadge } from "./parts";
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

export function ProjectsPage({ route, core, state, disabled, onChange }: ProjectsPageProps) {
	const { workspace } = useDashboardStatus().scope;
	const [query, setQuery] = useState("");
	const [seen] = useSeenProjects();
	if (state === null) {
		return (
			<PageFrame title="Projects" meta={ABOUT}>
				<p className="mx-auto w-full max-w-5xl px-6 py-6 text-sm text-muted-foreground">Loading your projects…</p>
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
						type="search"
						aria-label="Search projects"
						placeholder="Search names, goals, steps, decisions, and logs"
						value={query}
						onChange={event => setQuery(event.target.value)}
						className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
					/>
				</label>
				<section aria-label="Projects" className="overflow-hidden rounded-xl border border-border">
					<table className="w-full table-fixed text-sm">
						<caption className="sr-only">Every project, open ones first</caption>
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
						<tbody>
							{listed.map(project => (
								<ProjectRow key={project.id} project={project} running={project.sessionIds.filter(id => live.has(id)).length} unread={isUnread(project, seen)} />
							))}
							{listed.length === 0 && (
								<tr>
									<td colSpan={5} className="px-4 py-3 text-sm text-muted-foreground">
										No project matches “{query.trim()}”.
									</td>
								</tr>
							)}
						</tbody>
					</table>
				</section>
			</div>
		</PageFrame>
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

/** A project's row: its name, which opens it, with a dot while its log has lines you have not seen, its status, how much of its plan is done, its sessions, and when it was last logged. */
function ProjectRow({ project, running, unread }: { project: Project; running: number; unread: boolean }) {
	const archived = project.archivedAt !== undefined;
	const done = project.steps.filter(step => step.done).length;
	const total = project.steps.length;
	const sessions = project.sessionIds.length;
	const last = project.log.at(-1);
	return (
		<tr className={cn("relative h-10 border-b border-border/60 last:border-b-0 hover:bg-accent/50 has-[:focus-visible]:bg-accent/50", archived && "text-muted-foreground")}>
			<td className="px-4">
				<a {...activityControl("projects.open")} href={hashForProject(project.id)} title={project.name} className="flex min-w-0 items-center gap-2.5 after:absolute after:inset-0 hover:underline">
					<IconFlag1 className="size-3.5 shrink-0 text-muted-foreground" />
					<span className={cn("truncate", !archived && "font-medium")}>{project.name}</span>
					{unread && (
						<>
							<span className="size-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
							<span className="sr-only">, new activity</span>
						</>
					)}
				</a>
			</td>
			<td className="px-3 @max-4xl:hidden">
				<StatusBadge on={!archived}>{archived ? "Archived" : "Open"}</StatusBadge>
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
	);
}
