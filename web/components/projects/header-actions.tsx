/** A project tab's header controls: the Workspace it belongs to, and the dialog Delete asks in. */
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
				<SelectTrigger {...activityControl("projects.workspace")} aria-label="Workspace" className="h-6 min-w-0 max-w-48 border-transparent pl-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground [&>span]:truncate">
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

/** The dialog that asks before deleting the project, open while `asking`. */
export function DeleteProjectDialog({ project, disabled, asking, setAsking, onChange }: { project: Project; disabled: boolean; asking: boolean; setAsking: (open: boolean) => void; onChange: OnProjectChange }) {
	return (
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
							}}
						>
							Delete project
						</Button>
					</div>
				</DialogContent>
			</Dialog>
	);
}
