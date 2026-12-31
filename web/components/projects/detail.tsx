/** A project's **Project** tab in the right sidebar, laid out like a pull request's: its name to edit in place beside New session and a menu to ask for a notice once its plan is done, archive, or delete it; its goal; a line with its Workspace and start date; then Plan, Sessions, Decisions, and Activity tabs. */
import { IconArchive, IconArrowLoopDownLeft, IconBell, IconBubbleText, IconCircleCheck, IconDotGrid1x3Horizontal, IconFileText, IconFlag1, IconHistory, IconPlusSmall, IconTrashCan } from "central-icons";
import { type ChangeEvent, type FocusEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { collapseSpaces } from "../../../src/shared/collapse-spaces";
import type { Project, ProjectChange } from "../../../src/shared/projects";
import { type Workspace, workspaceName } from "../../../src/shared/workspaces";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem, MenuSeparator, MenuSwitchItem } from "@/components/ui/menu";
import { QUICK_TOOLTIP_DELAY, Tooltip } from "@/components/ui/tooltip";
import { SegmentedTab, SegmentedTabPanel, SegmentedTabs, SegmentedTabsList } from "../segmented-tabs";
import { activityControl } from "../../activity";
import { listTime } from "../../labels";
import { hashForProject } from "../../routing";
import { useDashboardActions, useDashboardStatus, useMentionLists } from "../dashboard-context";
import type { DetailsTab } from "../details-sidebar-frame";
import { DeleteProjectDialog, WorkspacePicker } from "./header-actions";
import { isUntouched, takeJustCreated } from "./new-project";
import { Decisions, RecentActivity } from "./notes";
import type { OnProjectChange, ProjectSessions } from "./parts";
import { Plan } from "./plan";
import { projectSessions } from "./project-work";
import { useSeenProjects } from "./seen";
import { SessionsTable } from "./sessions-table";

type ProjectDetailTab = "plan" | "sessions" | "decisions" | "activity";

/** Below 30rem the sub-tabs show their icon and count alone, which the tooltip and screen readers still name. */
const TAB_CLASS = "@min-[30rem]/project:[&>svg]:hidden @max-[30rem]/project:px-1.5";
const LABEL_CLASS = "@max-[30rem]/project:sr-only";

/** The project page's right sidebar's open tabs, kept apart from a session's. */
export const PROJECT_TAB_KEY = "omp-agents.project-tab";

/** The right sidebar's tab for project `project`, which a session in it and the project's own page show; `workspaces` are those its picker offers. */
export const projectTab = (project: Project, workspaces: readonly Workspace[]): DetailsTab<"project"> => ({
	value: "project",
	icon: IconFlag1,
	name: "Project",
	control: "projects.tab",
	count: 0,
	content: <ProjectDetail key={project.id} project={project} workspaces={workspaces} />,
});

/** The paired machine a project is on: its running sessions under its name, whether it is online, and what changes the plan there. */
interface ProjectMachine {
	sessions: ProjectSessions;
	online: boolean;
	onPlanChange: OnProjectChange;
}

/** A project's details; `machine`, set for a paired machine's project, makes all but its plan read-only. */
export function ProjectDetail({ project, workspaces, machine }: { project: Project; workspaces: readonly Workspace[]; machine?: ProjectMachine }) {
	const projectId = project.id;
	const { openNewSession, changeModule } = useDashboardActions();
	const disabled = !useDashboardStatus().connected;
	const onChange = (change: ProjectChange): void => void changeModule("projects", change);
	const { hosts, past } = useMentionLists();
	const remote = machine !== undefined;
	const machineSessions = machine?.sessions;
	const sessions = useMemo((): ProjectSessions => machineSessions ?? { hosts, past }, [machineSessions, hosts, past]);
	const rows = useMemo(() => projectSessions(project.sessionIds, sessions).filter(row => !remote || row.host), [project.sessionIds, sessions, remote]);
	const archived = project.archivedAt !== undefined;
	const readOnly = disabled || archived || remote;
	const name = useInlineDraft(project.name, collapseSpaces, text => {
		if (text) onChange({ op: "rename", projectId, name: text });
	});
	const goal = useInlineDraft(project.goal, text => text.trim(), text => onChange({ op: "set-goal", projectId, goal: text }));
	const nameField = useRef<HTMLInputElement>(null);
	// A project just made and left as it was is deleted once its page is left, so an abandoned New project leaves nothing behind.
	const fresh = useRef(false);
	const latest = useRef({ project, onChange });
	latest.current = { project, onChange };
	useEffect(() => {
		if (readOnly || !takeJustCreated(projectId)) return;
		fresh.current = true;
		nameField.current?.focus();
		nameField.current?.select();
	}, [projectId, readOnly]);
	useEffect(
		() => () => {
			const { project, onChange } = latest.current;
			if (fresh.current && location.hash !== hashForProject(projectId) && isUntouched(project)) onChange({ op: "delete", projectId });
		},
		[projectId],
	);
	const [tab, setTab] = useState<ProjectDetailTab>("plan");
	const [deleting, setDeleting] = useState(false);
	const left = project.steps.filter(step => !step.done).length;
	const tabs = [
		{ value: "plan", label: "Plan", Icon: IconCircleCheck, count: left, name: `Plan, ${left} steps left` },
		{ value: "sessions", label: "Sessions", Icon: IconBubbleText, count: rows.length, name: `Sessions, ${rows.length}` },
		{ value: "decisions", label: "Decisions", Icon: IconFileText, count: project.decisions.length, name: `Decisions, ${project.decisions.length}` },
		{ value: "activity", label: "Activity", Icon: IconHistory, count: project.log.length, name: `Activity, ${project.log.length} log lines` },
	] as const;
	const [, markRead] = useSeenProjects();
	// Each line that arrives while the page shows is read at once.
	useEffect(() => {
		if (!remote) markRead(project);
	}, [project, markRead, remote]);
	return (
		<SegmentedTabs value={tab} onValueChange={value => setTab(value as ProjectDetailTab)} aria-label={project.name} className="@container/project flex min-w-0 flex-col">
			<header className="flex flex-col pt-2">
				<div className="flex min-w-0 items-start gap-1 px-4 handheld:pl-[calc(0.75rem+var(--sidebar-toggle-clearance))]">
					<input
						{...activityControl("projects.name")}
						{...name}
						ref={nameField}
						aria-label="Name"
						readOnly={readOnly}
						className="-mx-1.5 h-7 min-w-0 flex-1 rounded-md bg-transparent px-1.5 text-base leading-snug font-medium outline-none enabled:hover:bg-accent/50 focus-visible:bg-background focus-visible:ring-2 focus-visible:ring-ring read-only:hover:bg-transparent"
					/>
					{!remote && (
						<div className="ml-1.5 flex h-7 shrink-0 items-center gap-1">
							{!archived && (
								<Tooltip content="New session">
									<Button {...activityControl("projects.session.new")} variant="outline" size="xs" leadingIcon={IconPlusSmall} aria-label="New session" className="@max-[30rem]/project:gap-0 @max-[30rem]/project:px-1.5" disabled={disabled} onClick={() => openNewSession({ projectId })}>
										<span className="@max-[30rem]/project:hidden">New session</span>
									</Button>
								</Tooltip>
							)}
							<DropdownMenu>
								<Tooltip content="More actions">
									<DropdownMenuTrigger render={<Button variant="ghost-muted" size="icon-xs" aria-label="Project actions" disabled={disabled} />}>
										<IconDotGrid1x3Horizontal />
									</DropdownMenuTrigger>
								</Tooltip>
								<DropdownMenuContent align="end" className="min-w-56">
									{!archived && (
										<MenuSwitchItem {...activityControl("projects.notify-when-done")} checked={project.notifyWhenDone === true} onCheckedChange={on => onChange({ op: "set-notify-when-done", projectId, on })}>
											<IconBell />
											Notify when done
										</MenuSwitchItem>
									)}
									<MenuItem {...activityControl("projects.archive")} onClick={() => onChange(archived ? { op: "restore", projectId } : { op: "archive", projectId, at: new Date().toISOString() })}>
										{archived ? <IconArrowLoopDownLeft /> : <IconArchive />}
										{archived ? "Restore" : "Archive"}
									</MenuItem>
									<MenuSeparator />
									<MenuItem {...activityControl("projects.delete")} variant="destructive" onClick={() => setDeleting(true)}>
										<IconTrashCan />
										Delete project…
									</MenuItem>
								</DropdownMenuContent>
							</DropdownMenu>
							<DeleteProjectDialog project={project} disabled={disabled} asking={deleting} setAsking={setDeleting} onChange={onChange} />
						</div>
					)}
				</div>
				<div className="flex min-w-0 flex-col gap-1 px-4 pb-3">
					{(!remote || project.goal) && (
						<textarea
							{...activityControl("projects.goal")}
							{...goal}
							onKeyDown={event => event.key === "Escape" && goal.onKeyDown(event)}
							aria-label="Goal"
							rows={1}
							readOnly={readOnly}
							placeholder="Add a goal: what the project sets out to do, and when it is done"
							className="-mx-1.5 field-sizing-content max-w-prose resize-none rounded-md bg-transparent px-1.5 py-0.5 text-sm leading-relaxed text-muted-foreground outline-none placeholder:text-muted-foreground hover:bg-accent/50 focus-visible:bg-background focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring read-only:hover:bg-transparent"
						/>
					)}
					<div className="-ml-1.5 flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
						{remote ? (
							<span className="min-w-0 truncate pl-1.5">{project.workspace === undefined ? "Every Workspace" : workspaceName(project.workspace)}</span>
						) : (
							<WorkspacePicker project={project} workspaces={workspaces} disabled={disabled} onChange={onChange} />
						)}
						<span aria-hidden className="text-muted-foreground/50">·</span>
						<span className="shrink-0">{`${archived ? "Archived" : "Started"} ${listTime(Date.parse(project.archivedAt ?? project.createdAt))}`}</span>
					</div>
				</div>
			</header>
			<nav aria-label="Project tabs" className="sticky top-0 z-20 flex min-w-0 items-center border-t border-border/60 bg-background px-4 py-2">
				<SegmentedTabsList aria-label="Project details">
					{tabs.map(({ value, label, Icon, count, name }) => (
						<Tooltip key={value} content={name} side="bottom" delayDuration={QUICK_TOOLTIP_DELAY}>
							<SegmentedTab {...activityControl(`projects.tab.${value}`)} value={value} className={TAB_CLASS} aria-label={name}>
								<Icon aria-hidden className="size-3.5" />
								<span className={LABEL_CLASS}>{label}</span>
								<span className="text-muted-foreground tabular-nums">{count}</span>
							</SegmentedTab>
						</Tooltip>
					))}
				</SegmentedTabsList>
			</nav>
			<SegmentedTabPanel value={tab} className="flex min-w-0 flex-col pb-8 outline-none">
				{tab === "plan" ? (
					<Plan project={project} sessions={sessions} readOnly={machine ? disabled || archived || !machine.online : readOnly} onChange={machine?.onPlanChange ?? onChange} />
				) : tab === "sessions" ? (
					<SessionsTable project={project} rows={rows} archived={archived} readOnly={readOnly} machineName={machineSessions?.machineName} />
				) : tab === "decisions" ? (
					<Decisions project={project} readOnly={readOnly} onChange={onChange} />
				) : (
					<RecentActivity project={project} sessions={sessions} readOnly={readOnly} onChange={onChange} />
				)}
			</SegmentedTabPanel>
		</SegmentedTabs>
	);
}

type Field = HTMLInputElement | HTMLTextAreaElement;

/**
 * A field that edits `value` in place: it holds your draft while it has focus, so a change from elsewhere neither resets
 * nor remounts it, and on leaving saves the draft, cleaned by `clean`, when it differs. Enter leaves; Escape drops the draft.
 */
export function useInlineDraft(value: string, clean: (text: string) => string, save: (text: string) => void) {
	const [draft, setDraft] = useState<string | null>(null);
	const dropped = useRef(false);
	return {
		value: draft ?? value,
		onFocus: () => setDraft(value),
		onChange: (event: ChangeEvent<Field>) => setDraft(event.currentTarget.value),
		onKeyDown: (event: KeyboardEvent<Field>) => {
			if (event.key !== "Enter" && event.key !== "Escape") return;
			dropped.current = event.key === "Escape";
			event.currentTarget.blur();
		},
		onBlur: (event: FocusEvent<Field>) => {
			const text = clean(event.currentTarget.value);
			if (!dropped.current && text !== value) save(text);
			dropped.current = false;
			setDraft(null);
		},
	};
}
