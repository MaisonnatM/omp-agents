/** `FileTree`: the changes explorer's folder tree of changed files, each with its status letter, and the line that tells its keys. */
import { IconFileText } from "central-icons";
import { useEffect, useRef } from "react";
import type { ChangedEntry } from "../../../src/shared/changes";
import type { TreeDir } from "../../changes-model";
import { shortcutLabels } from "../../shortcuts";
import { QUICK_TOOLTIP_DELAY, Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { FolderRows, useFolders } from "../folder-rows";
import { LineCounts } from "../line-counts";

export function FileStepHint({ className }: { className?: string }) {
	return (
		<p className={cn("px-4 pt-3 pb-1 text-xs text-muted-foreground", className)}>
			<kbd>{shortcutLabels("nextChangedFile")[0]}</kbd> and <kbd>{shortcutLabels("previousChangedFile")[0]}</kbd> step through the files
		</p>
	);
}

/** Each status's letter and tone: what git calls added in the diff's addition color, deleted in its deletion color, and a change git does not list in the informational one. */
const STATUS = {
	added: { letter: "A", tone: "text-diff-addition-foreground", label: "Added" },
	untracked: { letter: "U", tone: "text-diff-addition-foreground", label: "Untracked" },
	modified: { letter: "M", tone: "text-warning-foreground", label: "Modified" },
	deleted: { letter: "D", tone: "text-diff-deletion-foreground", label: "Deleted" },
	renamed: { letter: "R", tone: "text-muted-foreground", label: "Renamed" },
	// Outside the checkout, or changed back to the base: git lists no change.
	unlisted: { letter: "S", tone: "text-info-foreground", label: "Changed by this session; git shows no change against the base" },
} as const;

/** What happened to `file`, and whether this session's own calls changed it. */
export function statusLabel(file: ChangedEntry): string {
	const { label } = STATUS[file.status ?? "unlisted"];
	return file.session && file.status !== null ? `${label}; this session edited it` : label;
}

/** The status's letter, its meaning in a quick tooltip. */
export function StatusLetter({ file }: { file: ChangedEntry }) {
	const look = STATUS[file.status ?? "unlisted"];
	return (
		<Tooltip content={statusLabel(file)} delayDuration={QUICK_TOOLTIP_DELAY}>
			<span className={cn("w-3 shrink-0 text-center font-mono text-[11px] font-medium", look.tone)}>{look.letter}</span>
		</Tooltip>
	);
}

/** How a file opens: through its address, which a plain click may skip with `onPick`, or in place alone. */
export type FileOpen =
	| { hrefFor: (path: string) => string; onPick?: (path: string) => void }
	| { hrefFor?: undefined; onPick: (path: string) => void };

type FileTreeProps = FileOpen & {
	tree: TreeDir;
	/** The open file's path, highlighted and kept in view. */
	open: string | null;
};

/**
 * The changed files as folders, each folder open until you close it, and opened again when a file in it opens. A dot
 * marks the files a session's own calls changed.
 */
export function FileTree({ tree, open, hrefFor, onPick }: FileTreeProps) {
	const folders = useFolders(tree, open, true);
	const openRow = useRef<HTMLElement | null>(null);
	useEffect(() => {
		openRow.current?.scrollIntoView({ block: "nearest" });
	}, [open]);
	const fileRow = (file: ChangedEntry, indent: number) => {
		const current = file.path === open;
		const look = {
			ref: current ? (row: HTMLElement | null) => void (openRow.current = row) : undefined,
			"aria-current": current ? ("page" as const) : undefined,
			className: cn("flex h-7 w-full items-center gap-2 rounded-md pr-1.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset", current && "bg-muted font-medium"),
			style: { paddingLeft: indent },
		};
		const body = (
			<>
				<IconFileText className={cn("size-4 shrink-0", current ? "text-foreground" : "text-muted-foreground")} />
				<span className={cn("min-w-0 flex-1 truncate", file.status === "deleted" && "line-through opacity-70")}>{file.path.slice(file.path.lastIndexOf("/") + 1)}</span>
				{file.session && <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-info" />}
				<LineCounts added={file.added} removed={file.removed} />
				<StatusLetter file={file} />
			</>
		);
		const row = hrefFor ? (
			<a
				{...look}
				href={hrefFor(file.path)}
				onClick={
					onPick &&
					(event => {
						if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
						event.preventDefault();
						onPick(file.path);
					})
				}
			>
				{body}
			</a>
		) : (
			<button type="button" {...look} onClick={() => onPick(file.path)}>
				{body}
			</button>
		);
		return (
			<Tooltip content={`${file.path}: ${statusLabel(file)}`} side="right" delayDuration={QUICK_TOOLTIP_DELAY}>
				{row}
			</Tooltip>
		);
	};
	return (
		<ul className="text-[13px]">
			<FolderRows dir={tree} depth={0} folders={folders} file={fileRow} />
		</ul>
	);
}
