import { useLayoutEffect, useMemo, useRef } from "react";
import { fileTier, tierGroups } from "../../../../src/pull-request-order";
import type { ChangedEntry } from "../../../../src/shared/changes";
import { fileTree } from "../../../changes-model";
import { DiffStack, TierHeading } from "../../changes/diff-stack";
import { type FileOpen, FileStepHint, FileTree } from "../../changes/file-tree";
import { useFileCursor } from "../../changes/use-file-cursor";

type CodeFilesProps = FileOpen & {
	/** The changed files in the server's reading order, at least one. */
	files: readonly ChangedEntry[];
	/** The file asked for; `null` opens the first. */
	path: string | null;
	fileUrl: (path: string) => string;
	version: string;
	treeOpen: boolean;
	collapsed: ReadonlySet<string>;
	onCollapse: (path: string, value: boolean) => void;
};

/**
 * The Code tab's diffs in the server's reading order, headed by tier, with the folder tree at their right as T3 lays it
 * out. Generated files start folded, each once, so a file you open stays open as the list is read again.
 */
export function CodeFiles({ files, path, fileUrl, version, treeOpen, collapsed, onCollapse, ...opener }: CodeFilesProps) {
	const trees = useMemo(() => {
		const groups = tierGroups(files);
		return groups.map(group => ({ tier: group.tier, size: group.files.length, tree: fileTree(group.files), headed: groups.length > 1 }));
	}, [files]);
	const { stack, entry, open, setCurrent } = useFileCursor(files, path, opener);
	const seen = useRef(new Set<string>());
	useLayoutEffect(() => {
		for (const file of files) {
			if (seen.current.has(file.path)) continue;
			seen.current.add(file.path);
			if (fileTier(file.path) === "generated") onCollapse(file.path, true);
		}
	}, [files, onCollapse]);
	return (
		<div className="flex min-h-0 flex-1">
			<DiffStack
				ref={stack}
				files={files}
				fileUrl={fileUrl}
				version={version}
				initial={entry?.path ?? null}
				onCurrent={setCurrent}
				collapsed={collapsed}
				onCollapse={onCollapse}
				grouped
			/>
			{treeOpen && (
				<nav aria-label="Changed files" className="flex w-[min(20rem,40%)] min-w-40 shrink-0 flex-col border-l border-border">
					<FileStepHint />
					<div className="min-h-0 flex-1 overflow-auto px-2 pb-3">
						{trees.map(({ tier, size, tree, headed }) => (
							<div key={tier}>
								{headed && <TierHeading tier={tier} size={size} className="px-2 pt-3 pb-1" />}
								<FileTree tree={tree} open={entry?.path ?? null} hrefFor={opener.hrefFor} onPick={open} />
							</div>
						))}
					</div>
				</nav>
			)}
		</div>
	);
}
