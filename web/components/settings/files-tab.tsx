/** The Settings Files section: omp's config files as folders, each viewed and edited in place (`Files`). */
import { useId, useMemo, useState, type ReactNode } from "react";
import { everyWord } from "../../../src/shared/every-word";
import type { FileEdit, OmpFile, OmpSettings, ReadOnlyFile } from "../../../src/shared/models";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { putJson, settingsUrl } from "../../api";
import { commonDir, fileTree } from "../../changes-model";
import type { Editable } from "../../editable-read";
import { formatBytes } from "../../labels";
import { starterKitStore } from "../../reads";
import { CodeText, isMarkdownPath, MarkdownDocument } from "../file-text";
import { FolderRows, useFolders } from "../folder-rows";
import { SearchField } from "../search-field";
import { EditBar, type Editing, ErrorText, SaveError, Section, useEditor, writeOrReload } from "./editor";

/** What the pane says in place of a file it cannot show. */
const NOTES = {
	read: () => "The file is empty.",
	missing: () => "This file does not exist yet. omp reads it from this path once you create it.",
	unreadable: (error: string) => `Cannot read this file: ${error}`,
};

function FileContents({ file, rendered }: { file: ReadOnlyFile; rendered: boolean }) {
	const { body } = file;
	if (body.state === "read" && body.text !== "") {
		return rendered ? (
			<div
				tabIndex={0}
				aria-label={`Contents of ${file.pathDisplay}`}
				className="max-h-[70vh] overflow-auto rounded-lg border border-input px-6 py-5 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
			>
				<MarkdownDocument text={body.text} frontmatter={body.frontmatter} path={file.pathDisplay} className="max-w-prose" />
			</div>
		) : (
			<CodeText text={body.text} path={file.pathDisplay} className="max-h-[70vh]" />
		);
	}
	return (
		<p
			className={cn(
				"rounded-md border border-dashed border-border px-3 py-6 text-center text-sm",
				body.state === "unreadable" ? "text-destructive-foreground" : "text-muted-foreground",
			)}
		>
			{body.state === "unreadable" ? NOTES.unreadable(body.error) : NOTES[body.state]()}
		</p>
	);
}

/** Whether the file shows rendered, which a Markdown file with text does until Source is chosen, and the Preview and Source buttons that switch it. */
function useRenderedView(file: ReadOnlyFile): { rendered: boolean; toggle: ReactNode } {
	const [source, setSource] = useState(false);
	if (file.body.state !== "read" || file.body.text === "" || !isMarkdownPath(file.pathDisplay)) return { rendered: false, toggle: null };
	return {
		rendered: !source,
		toggle: (
			<div role="group" aria-label="Show the file as" className="flex items-center gap-0.5">
				{[false, true].map(option => (
					<Button key={String(option)} variant="ghost" size="xs" active={source === option} aria-pressed={source === option} onClick={() => setSource(option)}>
						{option ? "Source" : "Preview"}
					</Button>
				))}
			</div>
		),
	};
}

/** Where a {@link FileView} saves: `save` sends the edit, `write` sends it in turn with the section's other saves, `reload` re-reads after a conflict. */
export interface FileSaver<R> {
	save: (edit: FileEdit) => Promise<R>;
	write: Editable<R>["write"];
	reload: () => void;
}

/** Saving a file omp's settings list, through `PUT /api/settings/file`. */
export const settingsFiles = (editing: Editing): FileSaver<OmpSettings> => ({
	save: edit => putJson<OmpSettings>(settingsUrl("/file", editing.cwd), edit),
	write: editing.write,
	reload: editing.reload,
});

function FileFrame({ file, controls, children }: { file: ReadOnlyFile; controls?: ReactNode; children: ReactNode }) {
	return (
		<div className="flex min-w-0 flex-col gap-2 self-start md:sticky md:top-6" role="region" aria-label={file.pathDisplay}>
			<div className="flex min-h-7 flex-wrap items-center justify-between gap-x-3 gap-y-1">
				<p className="flex min-w-0 grow basis-60 flex-wrap items-baseline gap-x-3 text-xs text-muted-foreground">
					<span className="min-w-0 font-mono wrap-anywhere text-foreground">{file.pathDisplay}</span>
					{file.body.state === "read" && (
						<>
							<span className="tabular-nums max-phone:hidden">{formatBytes(file.body.size)}</span>
							<span className="max-phone:hidden">Changed {new Date(file.body.modifiedAt).toLocaleString()}</span>
						</>
					)}
				</p>
				<div className="flex min-w-0 flex-wrap items-center gap-2">{controls}</div>
			</div>
			{children}
		</div>
	);
}

/** One file, viewed or edited in place; the right pane of Settings › Files and Workflows, and a file of omp memory. */
export function FileView<R>(
	props: { file: ReadOnlyFile; readOnly: true } | { file: Pick<OmpFile, "path" | "pathDisplay" | "body">; saver: FileSaver<R>; readOnly?: false },
) {
	return props.readOnly ? <ReadOnlyFileView file={props.file} /> : <EditableFileView file={props.file} saver={props.saver} />;
}

function ReadOnlyFileView({ file }: { file: ReadOnlyFile }) {
	const view = useRenderedView(file);
	return (
		<FileFrame file={file} controls={view.toggle}>
			<FileContents file={file} rendered={view.rendered} />
		</FileFrame>
	);
}

function EditableFileView<R>({ file, saver }: { file: Pick<OmpFile, "path" | "pathDisplay" | "body">; saver: FileSaver<R> }) {
	const { body } = file;
	const editor = useEditor(body.state === "read" ? body.text : "", text =>
		writeOrReload(saver, () => saver.save({ path: file.path, text, baseHash: body.state === "read" ? body.hash : null })),
	);
	const viewing = editor.state.phase === "viewing";
	const view = useRenderedView(file);
	const conflict = editor.state.phase === "editing" && editor.state.conflict;
	return (
		<FileFrame
			file={file}
			controls={
				<>
					{viewing && view.toggle}
					{body.state !== "unreadable" && <EditBar editor={editor} label={file.pathDisplay} start={body.state === "missing" ? "Create" : "Edit"} />}
				</>
			}
		>
			{viewing ? (
				<FileContents file={file} rendered={view.rendered} />
			) : (
				<>
					<textarea
						aria-label={`Contents of ${file.pathDisplay}`}
						spellCheck={false}
						autoFocus
						readOnly={editor.state.phase === "saving"}
						value={editor.draft}
						onChange={(event) => editor.change(event.target.value)}
						onKeyDown={(event) => {
							if ((event.metaKey || event.ctrlKey) && event.key === "s") {
								event.preventDefault();
								if (editor.dirty) void editor.submit();
							}
						}}
						className="h-[70vh] w-full resize-y rounded-md border border-border bg-background px-3 py-2 font-mono text-xs leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring"
					/>
					<div className="flex flex-wrap items-center gap-3">
						<SaveError editor={editor} />
						{conflict && (
							<Button
								variant="secondary"
								size="compact"
								onClick={() => {
									editor.cancel();
									saver.reload();
								}}
							>
								Discard my edits and load the file from disk
							</Button>
						)}
					</div>
				</>
			)}
		</FileFrame>
	);
}

/**
 * A rail of files as folders, narrowed by a filter on their names, with the open one marked; Settings › Files and a file store of omp memory.
 * Folders start closed except those above the open file, which open again when another file opens; a filter opens every folder.
 */
export function FileRail<F extends Pick<OmpFile, "path" | "pathDisplay">>({
	label,
	filtered,
	files,
	pathOf,
	describe,
	open,
	onSelect,
	children,
}: {
	/** What the rail lists, which names it and its filter. */
	label: string;
	/** Whether the rail shows its filter. */
	filtered: boolean;
	files: F[];
	/** Where a file sits in the rail, its folders joined by `/`. */
	pathOf: (file: F) => string;
	/** A line under a file's name, which describes its entry rather than naming it. */
	describe?: (file: F) => string | null;
	open: F;
	onSelect: (path: string) => void;
	/** A file's entry in the rail, given the name the rail lists it by. */
	children: (file: F, name: string) => ReactNode;
}) {
	const [query, setQuery] = useState("");
	const entries = files.map((file, index) => {
		const path = pathOf(file);
		return { path, name: path.slice(path.lastIndexOf("/") + 1), file, index };
	});
	const all = fileTree(entries);
	const folders = useFolders(all, pathOf(open), false);
	const descriptionId = useId();
	const matches = everyWord(query);
	const tree = query ? fileTree(entries.filter(entry => matches(entry.name))) : all;
	return (
		<nav aria-label={label} className="space-y-2">
			{filtered && <SearchField label={`Filter ${label}`} placeholder="Filter" query={query} onQuery={setQuery} className="min-w-0 flex-1" />}
			{tree.dirs.length + tree.files.length === 0 ? (
				<p className="px-2 text-sm text-muted-foreground">No file matches.</p>
			) : (
				<ul className="text-sm">
					<FolderRows
						dir={tree}
						depth={0}
						folders={query ? { ...folders, isShut: () => false } : folders}
						file={({ name, file, index }, indent) => {
							const description = describe?.(file);
							const id = `${descriptionId}-${index}`;
							return (
								<Tooltip content={file.pathDisplay}>
									<button
										type="button"
										aria-current={file === open ? "true" : undefined}
										aria-label={description ? name : undefined}
										aria-describedby={description ? id : undefined}
										onClick={() => onSelect(file.path)}
										className={cn(
											"flex w-full flex-col rounded-md py-0.5 pr-2 pointer-coarse:min-h-11 pointer-coarse:justify-center text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
											file === open && "bg-muted font-medium",
										)}
										style={{ paddingLeft: indent }}
									>
										<span className="flex w-full min-w-0 items-baseline gap-2">{children(file, name)}</span>
										{description && (
											<span id={id} className="line-clamp-2 text-xs font-normal leading-snug text-muted-foreground">
												{description}
											</span>
										)}
									</button>
								</Tooltip>
							);
						}}
					/>
				</ul>
			)}
		</nav>
	);
}

/** A file's place in the Files rail: below the folder that holds every file, such as `~`, and a skill by its directory, since its file is always SKILL.md. */
function railPaths(files: OmpFile[]): Map<string, string> {
	const paths = files.map(file => file.pathDisplay.replace(/\/SKILL\.md$/, ""));
	const root = commonDir(paths);
	return new Map(files.map((file, index) => [file.path, paths[index]!.slice(root.length)]));
}

/** A skill's frontmatter `description`, which its rail entry shows under its name. */
const descriptionOf = (file: OmpFile): string | null =>
	(file.kind === "skill" && file.body.state === "read" && file.body.frontmatter?.fields.find(field => field.key === "description")?.value) || null;

/** The starter kit files you edited that lack lines of the kit's version, each opening to those lines; nothing when there are none. */
function EditedKitFiles({ active }: { active: boolean }) {
	const { read, error } = starterKitStore.usePolling(null, active);
	if (!read) return error && <ErrorText>Cannot check the starter kit's files: {error}</ErrorText>;
	const { edited } = read.data;
	if (edited.length === 0) return null;
	return (
		<Section title="Starter kit lines you don't have" meta="You edited these files, so updates leave them as they are.">
			<ul className="divide-y divide-border rounded-md border border-border">
				{edited.map(({ path, missing }) => (
					<li key={path}>
						<details className="text-xs">
							<summary className="cursor-pointer px-3 py-2 text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
								<span className="font-mono break-all text-foreground">{path}</span>{" "}
								<span className="ml-2 whitespace-nowrap tabular-nums">
									{missing.length} {missing.length === 1 ? "line" : "lines"}
								</span>
							</summary>
							<pre
								tabIndex={0}
								aria-label={`Lines ${path} lacks`}
								className="mx-3 mb-3 max-h-80 overflow-auto rounded bg-muted p-2 break-words whitespace-pre-wrap outline-none focus-visible:ring-2 focus-visible:ring-ring"
							>
								{missing.join("\n")}
							</pre>
						</details>
					</li>
				))}
			</ul>
		</Section>
	);
}

/** Saves as {@link settingsFiles} does, then checks the starter kit's files again, since the edit may have added its lines. */
function kitAwareFiles(editing: Editing): FileSaver<OmpSettings> {
	const saver = settingsFiles(editing);
	return {
		...saver,
		save: async edit => {
			const settings = await saver.save(edit);
			void starterKitStore.refresh();
			return settings;
		},
	};
}

/**
 * Authored files only: package-owned files are previewed through their owning library.
 * The page holds `selected`, so another section can open a file here; the user's context file opens first.
 */
export function Files({
	files: allFiles,
	editing,
	selected,
	onSelect,
	active,
}: {
	files: OmpFile[];
	editing: Editing;
	selected: string | null;
	onSelect: (path: string) => void;
	/** Whether the section is on screen, which keeps the starter kit's files checked. */
	active: boolean;
}) {
	const files = useMemo(() => allFiles.filter(file => !file.packaged), [allFiles]);
	const places = useMemo(() => railPaths(files), [files]);
	const open = files.find(file => file.path === selected) ?? files.find(file => file.kind === "context") ?? files[0];
	if (!open) return <p className="text-sm text-muted-foreground">omp found no files.</p>;
	return (
		<>
			<EditedKitFiles active={active} />
			<div className="grid gap-6 md:grid-cols-[15rem_minmax(0,1fr)]">
				<FileRail
					label="omp files"
					filtered
					files={files}
					pathOf={file => places.get(file.path)!}
					describe={descriptionOf}
					open={open}
					onSelect={onSelect}
				>
					{(file, name) => (
						<>
							<span className={cn("truncate", file.body.state !== "read" && "text-muted-foreground")}>{name}</span>
							{file.body.state === "missing" && <span className="ml-auto shrink-0 text-xs text-muted-foreground">missing</span>}
						</>
					)}
				</FileRail>
				<FileView key={open.path} file={open} saver={kitAwareFiles(editing)} />
			</div>
		</>
	);
}
