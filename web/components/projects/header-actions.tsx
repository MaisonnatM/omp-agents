/** A project page's header controls beside Archive: the Workspace it belongs to, and Delete, which asks first. */
import { IconTrashCan } from "central-icons";
import { useState } from "react";
import type { Project } from "../../../src/shared/projects";
import { type Workspace, workspaceName } from "../../../src/shared/workspaces";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBackdrop, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import { activityControl } from "../../activity";
import type { OnProjectChange } from "./parts";

/** The picker's value for a project of every Workspace; a Workspace's value is its directory, which never starts with a space. */
const EVERY = " every";

/** Picks the Workspace the project shows in, or every Workspace; a Workspace no longer listed stays offered while the project names it. */
export function WorkspacePicker({ project, workspaces, disabled, onChange }: { project: Project; workspaces: readonly Workspace[]; disabled: boolean; onChange: OnProjectChange }) {
	const items = [
		{ value: EVERY, label: "Every Workspace" },
		...workspaces.map(({ cwd, cwdDisplay }) => ({ value: cwd, label: workspaceName(cwdDisplay) })),
		...(project.workspace !== undefined && !workspaces.some(({ cwd }) => cwd === project.workspace) ? [{ value: project.workspace, label: workspaceName(project.workspace) }] : []),
	];
	return (
		<Tooltip content="The Workspace whose sidebar and Projects page show the project">
			<Select
				items={items}
				value={project.workspace ?? EVERY}
				disabled={disabled}
				onValueChange={next => {
					if (next !== null) onChange({ op: "set-workspace", projectId: project.id, workspace: next === EVERY ? null : next });
				}}
			>
				<SelectTrigger {...activityControl("projects.workspace")} aria-label="Workspace" className="max-w-48 [&>span]:truncate">
					<SelectValue />
				</SelectTrigger>
				<SelectContent alignItemWithTrigger={false}>
					{items.map(({ value, label }) => (
						<SelectItem key={value} value={value}>
							{label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</Tooltip>
	);
}

/** Delete, which asks in a dialog first, then deletes the project and goes back to `#projects` through `onDeleted`. */
export function DeleteProject({ project, disabled, onChange, onDeleted }: { project: Project; disabled: boolean; onChange: OnProjectChange; onDeleted: () => void }) {
	const [asking, setAsking] = useState(false);
	return (
		<>
			<Tooltip content="Delete the project">
				<Button {...activityControl("projects.delete")} variant="ghost" size="icon-compact" aria-label="Delete project" className="text-muted-foreground" disabled={disabled} onClick={() => setAsking(true)}>
					<IconTrashCan />
				</Button>
			</Tooltip>
			<Dialog open={asking} onOpenChange={setAsking}>
				<DialogBackdrop />
				<DialogContent className="fixed top-1/2 left-1/2 z-50 w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-border bg-background p-5 text-foreground shadow-md">
					<DialogTitle className="text-base font-medium">Delete “{project.name}”?</DialogTitle>
					<DialogDescription className="mt-1 text-sm text-pretty text-muted-foreground">
						Its plan, decisions, and log are deleted for good. Its sessions stay, in no project. To keep it out of the way instead, archive it.
					</DialogDescription>
					<div className="mt-5 flex justify-end gap-2">
						<Button variant="ghost" size="compact" autoFocus onClick={() => setAsking(false)}>
							Cancel
						</Button>
						<Button
							variant="destructive-outline"
							size="compact"
							disabled={disabled}
							onClick={() => {
								setAsking(false);
								onChange({ op: "delete", projectId: project.id });
								onDeleted();
							}}
						>
							Delete project
						</Button>
					</div>
				</DialogContent>
			</Dialog>
		</>
	);
}
