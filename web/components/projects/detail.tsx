/** The open project's page: a header to go back, pick its Workspace, ask for a notice once its plan is done, archive or delete it, or start a session in it; its name and goal to edit in place; its plan as the page's checklist; its sessions, any of which can become its Pilot, decisions, and recent activity below. */
import { IconArchive, IconArrowLeft, IconArrowLoopDownLeft, IconBell, IconPlusSmall } from "central-icons";
import { type ChangeEvent, type FocusEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { collapseSpaces } from "../../../src/shared/collapse-spaces";
import type { Project } from "../../../src/shared/projects";
import type { Workspace } from "../../../src/shared/workspaces";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { activityControl } from "../../activity";
import { listTime } from "../../labels";
import { hashForProject } from "../../routing";
import { useDashboardActions } from "../dashboard-context";
import { PageFrame } from "../list-page";
import type { KnownSessions } from "../../labels";
import { DeleteProject, WorkspacePicker } from "./header-actions";
import { isUntouched, takeJustCreated } from "./new-project";
import { Decisions, RecentActivity } from "./notes";
import type { OnProjectChange } from "./parts";
import { Plan } from "./plan";
import { projectSessions } from "./project-work";
import { useSeenProjects } from "./seen";
import { SessionsTable } from "./sessions-table";

interface ProjectDetailProps {
	project: Project;
	sessions: KnownSessions;
	/** The Workspaces its picker offers. */
	workspaces: readonly Workspace[];
	disabled: boolean;
	onChange: OnProjectChange;
}

export function ProjectDetail({ project, sessions, workspaces, disabled, onChange }: ProjectDetailProps) {
	const projectId = project.id;
	const { openNewSession } = useDashboardActions();
	const rows = useMemo(() => projectSessions(project.sessionIds, sessions), [project.sessionIds, sessions]);
	const archived = project.archivedAt !== undefined;
	const readOnly = disabled || archived;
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
	const [, markRead] = useSeenProjects();
	// Each line that arrives while the page shows is read at once.
	useEffect(() => markRead(project), [project, markRead]);
	return (
		<PageFrame
			title="Projects"
			meta={`${archived ? "Archived" : "Started"} ${listTime(Date.parse(project.archivedAt ?? project.createdAt))}`}
			leading={
				<Tooltip content="Back to Projects">
					<Button variant="ghost" size="icon-compact" aria-label="Back to Projects" className="text-muted-foreground" render={<a href={hashForProject(null)} />}>
						<IconArrowLeft />
					</Button>
				</Tooltip>
			}
			actions={
				<>
					<WorkspacePicker project={project} workspaces={workspaces} disabled={disabled} onChange={onChange} />
					{!archived && (
						<Tooltip content="Get a notification once every step of the plan is done">
							<Button
								{...activityControl("projects.notify-when-done")}
								variant="outline"
								size="compact"
								leadingIcon={IconBell}
								aria-pressed={project.notifyWhenDone === true}
								disabled={disabled}
								onClick={() => onChange({ op: "set-notify-when-done", projectId, on: !project.notifyWhenDone })}
							>
								{project.notifyWhenDone ? "Notifying when done" : "Notify when done"}
							</Button>
						</Tooltip>
					)}
					<Tooltip content={archived ? "Restore the project to the sidebar" : "Archive the project: it leaves the sidebar and its sessions get no brief"}>
						<Button
							{...activityControl("projects.archive")}
							variant="outline"
							size="compact"
							leadingIcon={archived ? IconArrowLoopDownLeft : IconArchive}
							disabled={disabled}
							onClick={() => onChange(archived ? { op: "restore", projectId } : { op: "archive", projectId, at: new Date().toISOString() })}
						>
							{archived ? "Restore" : "Archive"}
						</Button>
					</Tooltip>
					<DeleteProject project={project} disabled={disabled} onChange={onChange} onDeleted={() => (location.hash = hashForProject(null))} />
					{!archived && (
						<Button
							{...activityControl("projects.session.new")}
							variant="outline"
							size="compact"
							leadingIcon={IconPlusSmall}
							disabled={disabled}
							onClick={() => openNewSession({ projectId })}
						>
							New conversation
						</Button>
					)}
				</>
			}
		>
			<section aria-label={project.name} className="@container min-w-0">
				<div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-6 pt-8 pb-10">
					<div className="flex min-w-0 flex-col gap-1">
						<input
							{...activityControl("projects.name")}
							{...name}
							ref={nameField}
							aria-label="Name"
							readOnly={readOnly}
							className="-mx-1.5 min-w-0 rounded-md bg-transparent px-1.5 text-xl leading-snug font-medium outline-none enabled:hover:bg-accent/50 focus-visible:bg-background focus-visible:ring-2 focus-visible:ring-ring read-only:hover:bg-transparent"
						/>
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
					</div>
					<Plan project={project} sessions={sessions} readOnly={readOnly} onChange={onChange} />
					<div className="grid items-start gap-4 pt-4 @3xl:grid-cols-2">
						<SessionsTable project={project} rows={rows} archived={archived} readOnly={readOnly} />
						<Decisions project={project} readOnly={readOnly} onChange={onChange} />
					</div>
					<RecentActivity project={project} sessions={sessions} readOnly={readOnly} onChange={onChange} />
				</div>
			</section>
		</PageFrame>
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
