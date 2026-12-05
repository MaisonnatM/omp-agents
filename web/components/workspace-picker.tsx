/** The workspace pickers: the searchable directory list for the roster and the new session's directory, and the sidebar's workspace again in a page section it scopes. */
import { IconFolder1, IconFolderAddRight, IconFolderOpen } from "central-icons";
import { useState } from "react";
import { errorText } from "../../src/json";
import type { ControlId } from "../../src/shared/activity";
import { type Workspace, workspaceName } from "../../src/shared/workspaces";
import { sameDir } from "../labels";
import { createWorkspace } from "../reads";
import type { ShortcutId } from "../shortcuts";
import { CommandPicker, type PickerItem } from "./command-picker";
import { Spinner } from "./spinner";
import { toasts } from "./toaster";

/** The same visible directory row and search words for the roster and the new-session picker. */
export function workspaceItems(workspaces: Workspace[], current: string | null, onPick: (workspace: Workspace) => void): PickerItem[] {
	return workspaces.map(workspace => ({
		value: workspace.cwd,
		keywords: [workspace.cwdDisplay],
		label: (
			<span className="flex min-w-0 flex-col">
				<span className="truncate">{workspaceName(workspace.cwdDisplay)}</span>
				<span className="truncate text-xs text-muted-foreground">{workspace.cwdDisplay}</span>
			</span>
		),
		selected: current !== null && sameDir(current, workspace),
		onSelect: () => onPick(workspace),
	}));
}

interface DirectoryPickerProps {
	/** `null` while there is none yet, as on a paired machine that lists no workspace; the trigger then asks for one. */
	cwd: string | null;
	workspaces: Workspace[];
	disabled: boolean;
	/** What hovering the trigger says; `cwd` when omitted. */
	tooltip?: string;
	/** The shortcut that opens the list, which the tooltip shows; the caller binds it through `open`. */
	shortcut?: ShortcutId;
	/** Which side of the trigger the list opens on; the composer's opens upward. */
	side?: "top" | "bottom";
	/** Controlled when given, as a shortcut opens the list. */
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
	onPick: (cwd: string) => void;
	/** The Activity control a click on the trigger records; none when omitted. */
	control?: ControlId;
	/** Whether a typed directory may be created as a new workspace; a paired machine's directories are only used, since the folder would be made on this computer. */
	creates?: boolean;
}

/** A working directory: a workspace, or any directory typed into the search field, used as is or created as a new workspace. */
export function DirectoryPicker({ cwd, workspaces, disabled, tooltip = cwd ?? PICK_DIRECTORY, shortcut, side = "top", open, onOpenChange, onPick, control, creates = true }: DirectoryPickerProps) {
	const [query, setQuery] = useState("");
	// A folder being created shows as the trigger's directory at once, with a spinner, until it exists or the create fails.
	const [creating, setCreating] = useState<string | null>(null);
	const typed = query.trim();
	const pick = (next: string): void => {
		if (next !== cwd) onPick(next);
	};
	const create = async (path: string): Promise<void> => {
		setCreating(path);
		try {
			await createWorkspace(path);
		} catch (error) {
			toasts({ title: `Could not create ${path}`, description: errorText(error) });
			return;
		} finally {
			setCreating(null);
		}
		pick(path);
	};
	return (
		<CommandPicker
			trigger={
				creating === null ? (
					cwd === null ? PICK_DIRECTORY : workspaceName(workspaceLabel(cwd, workspaces))
				) : (
					<span className="inline-flex min-w-0 items-center gap-1">
						<span className="truncate">{workspaceName(creating)}</span>
						<Spinner size={12} label={`Creating ${creating}`} />
					</span>
				)
			}
			icon={IconFolder1}
			control={control}
			ariaLabel={cwd === null ? PICK_DIRECTORY : `Working directory: ${cwd}`}
			tooltip={tooltip}
			shortcut={shortcut}
			disabled={disabled || creating !== null}
			className="min-w-0"
			search={{ label: "Search or type a directory", query: { value: query, onChange: setQuery } }}
			width="lg"
			side={side}
			open={open}
			onOpenChange={next => {
				if (!next) setQuery("");
				onOpenChange?.(next);
			}}
			list={{
				kind: "ready",
				groups: [
					{
						key: "workspaces",
						heading: "Workspaces",
						items: workspaceItems(workspaces, cwd, workspace => pick(workspace.cwdDisplay)),
					},
					...(typed && !workspaces.some(w => sameDir(typed, w))
						? [
								{
									key: "typed",
									forceMount: true,
									items: [
										{
											value: `use ${typed}`,
											label: (
											<span className="truncate">
												Use <span className="font-mono">{typed}</span>
											</span>
											),
											onSelect: () => pick(typed),
										},
										...(creates
											? [
													{
														value: `create ${typed}`,
														icon: IconFolderAddRight,
														label: (
															<span className="truncate">
																Create folder <span className="font-mono">{typed}</span>
															</span>
														),
														onSelect: () => void create(typed),
													},
												]
											: []),
									],
								},
							]
						: []),
				],
			}}
		/>
	);
}

export const workspaceLabel = (cwd: string, workspaces: Workspace[]): string => workspaces.find(workspace => workspace.cwd === cwd)?.cwdDisplay ?? cwd;

const PICK_DIRECTORY = "Pick a directory";

/** The sidebar's workspace picker again, for Settings' workspace sections and the Memory page's omp memory: all workspaces read your user files only. */
export function WorkspacePicker({ cwd, workspaces, onPick }: { cwd: string | null; workspaces: Workspace[]; onPick: (cwd: string | null) => void }) {
	const label = cwd === null ? "All workspaces" : workspaceLabel(cwd, workspaces);
	const pick = (next: string | null) => (): void => {
		if (next !== cwd) onPick(next);
	};
	return (
		<CommandPicker
			trigger={<span className="max-w-64 truncate">{label}</span>}
			icon={IconFolderOpen}
			ariaLabel={`Workspace: ${label}`}
			search={{ label: "Search workspaces" }}
			width="lg"
			list={{
				kind: "ready",
				groups: [
					{ key: "all", items: [{ value: "All workspaces", label: "All workspaces", selected: cwd === null, onSelect: pick(null) }] },
					{
						key: "workspaces",
						heading: "Workspaces",
						items: workspaces.map(workspace => ({
							value: workspace.cwd,
							label: <span className="truncate">{workspace.cwdDisplay}</span>,
							selected: workspace.cwd === cwd,
							onSelect: pick(workspace.cwd),
						})),
					},
				],
			}}
			empty="No workspace matches."
		/>
	);
}
