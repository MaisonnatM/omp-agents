/** The workspace pickers: the searchable directory list for the roster and the new session's directory, and the sidebar's workspace again in a page section it scopes. */
import { IconFolder1, IconFolderAddRight, IconFolderOpen } from "central-icons";
import { useEffect, useRef, useState } from "react";
import { errorText } from "../../src/json";
import type { ControlId } from "../../src/shared/activity";
import { browseTarget, type DirectoryListing, type Workspace, workspaceName } from "../../src/shared/workspaces";
import { drillText, matchingFolders, typedDir } from "../directory-browse";
import { sameDir } from "../labels";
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
	/** Makes a typed directory as a new workspace on the computer the list names; `null` where none may be made. */
	create: ((path: string) => Promise<void>) | null;
	/** Lists the folders inside a typed directory on that computer, so the search browses them; `null` where it cannot. */
	browse: ((dir: string) => Promise<DirectoryListing>) | null;
}

/** A folder the open list browsed, as its listing answered or not yet. */
type Browsed = { kind: "loading" } | { kind: "failed"; error: string } | { kind: "ready"; listing: DirectoryListing };

const LOADING: Browsed = { kind: "loading" };

/** A working directory: a workspace, any directory typed into the search field, or a folder browsed to by typing its path, used as is or created as a new workspace. */
export function DirectoryPicker({ cwd, workspaces, disabled, tooltip = cwd ?? PICK_DIRECTORY, shortcut, side = "top", open, onOpenChange, onPick, control, create, browse }: DirectoryPickerProps) {
	const [query, setQuery] = useState("");
	const [opened, setOpened] = useState(false);
	// A folder being created shows as the trigger's directory at once, with a spinner, until it exists or the create fails.
	const [creating, setCreating] = useState<string | null>(null);
	// Each folder the open list browsed, by the typed directory that names it; closing forgets them all.
	const [browsed, setBrowsed] = useState<ReadonlyMap<string, Browsed>>(new Map());
	// Counts closings, so a listing answered after its list closed is dropped.
	const closings = useRef(0);
	const shown = open ?? opened;
	const typed = query.trim();
	const dir = typedDir(typed);
	// A machine with no workspace shows its home folders at once.
	const target = browse === null ? null : (browseTarget(typed) ?? (typed === "" && workspaces.length === 0 ? { dir: "~", filter: "" } : null));
	const browsing = shown ? (target?.dir ?? null) : null;
	useEffect(() => {
		if (browsing === null || browse === null || browsed.has(browsing)) return;
		const closing = closings.current;
		const settle = (next: Browsed): void => {
			if (closings.current === closing) setBrowsed(known => new Map(known).set(browsing, next));
		};
		settle(LOADING);
		browse(browsing).then(
			listing => settle({ kind: "ready", listing }),
			(error: unknown) => settle({ kind: "failed", error: errorText(error) }),
		);
	}, [browsing, browse, browsed]);
	const pick = (next: string): void => {
		if (next !== cwd) onPick(next);
	};
	const createAt = async (makeFolder: (path: string) => Promise<void>, path: string): Promise<void> => {
		setCreating(path);
		try {
			await makeFolder(path);
		} catch (error) {
			toasts({ title: `Could not create ${path}`, description: errorText(error) });
			return;
		} finally {
			setCreating(null);
		}
		pick(path);
	};
	const folders = target === null ? null : (browsed.get(target.dir) ?? LOADING);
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
			search={{ label: browse === null ? "Search or type a directory" : "Search, or type a path like ~/ to browse", query: { value: query, onChange: setQuery } }}
			width="lg"
			side={side}
			open={open}
			onOpenChange={next => {
				setOpened(next);
				if (!next) {
					setQuery("");
					setBrowsed(new Map());
					closings.current += 1;
				}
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
					...(typed && !workspaces.some(w => sameDir(dir, w))
						? [
								{
									key: "typed",
									forceMount: true,
									items: [
										{
											value: `use ${dir}`,
											label: (
												<span className="truncate">
													Use <span className="font-mono">{dir}</span>
												</span>
											),
											onSelect: () => pick(dir),
										},
										...(create !== null
											? [
													{
														value: `create ${dir}`,
														icon: IconFolderAddRight,
														label: (
															<span className="truncate">
																Create folder <span className="font-mono">{dir}</span>
															</span>
														),
														onSelect: () => void createAt(create, dir),
													},
												]
											: []),
									],
								},
							]
						: []),
					...(target !== null && folders !== null
						? [
								{
									key: "folders",
									forceMount: true,
									heading: (
										<>
											Folders in <span className="font-mono">{folders.kind === "ready" ? folders.listing.path : target.dir}</span>
										</>
									),
									items: folders.kind === "ready" ? folderItems(folders.listing, target.filter, setQuery) : [statusItem(folders)],
								},
							]
						: []),
				],
			}}
		/>
	);
}

/** The folders of `listing` the typed `filter` starts, each browsing inside itself when picked, the list kept open. */
const folderItems = (listing: DirectoryListing, filter: string, onDrill: (text: string) => void): PickerItem[] =>
	matchingFolders(listing, filter).map(folder => ({
		value: `folder ${folder.path}`,
		icon: IconFolder1,
		label: <span className="truncate">{folder.name}</span>,
		keepsOpen: true,
		onSelect: () => onDrill(drillText(listing, folder)),
	}));

/** The line a browsed folder shows while its listing loads, or why it failed, in the place of its folders. */
function statusItem(folders: Exclude<Browsed, { kind: "ready" }>): PickerItem {
	return {
		value: "folders status",
		label:
			folders.kind === "loading" ? (
				<span role="status" className="text-muted-foreground">
					Reading folders…
				</span>
			) : (
				<span role="alert" className="truncate text-destructive">
					{folders.error}
				</span>
			),
		disabled: true,
		onSelect: () => {},
	};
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
