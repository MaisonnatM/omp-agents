/** The session details sidebar's **Diffs** tab: what the session's checkout changed against its branch base, a row per file that opens that file's diff. */
import { IconArrowLeft, IconArrowRotateClockwise, IconBranch, IconChevronRightSmall } from "central-icons";
import { Fragment, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from "react";
import { orderPullRequestFiles } from "../../src/pull-request-order";
import { sourceLines, tierGroups, tierHeads } from "../../src/shared/file-tiers";
import type { ChangedEntry, SessionChanges } from "../../src/shared/changes";
import type { View } from "../../src/shared/sessions";
import { Button } from "@/components/ui/button";
import { QUICK_TOOLTIP_DELAY, Tooltip } from "@/components/ui/tooltip";
import { shortPaths } from "../changes-model";
import { liveDraftKey } from "../composer-drafts";
import { usePinnedComments } from "../pinned-comments";
import { useRead } from "../reads";
import { shortcutLabels, useShortcuts } from "../shortcuts";
import { DiffView } from "./changes/code-view";
import { TierHeading } from "./changes/diff-stack";
import { DiffReviewContext, type DiffReview } from "./changes/diff-review";
import { FileStepHint, StatusLetter, statusLabel } from "./changes/file-tree";
import { IntentSummary } from "./changes/intent-summary";
import { type ChangesScope, ScopeTabs, defaultScope } from "./changes/session-changes-dialog";
import { LineCounts, SourceLineCounts } from "./line-counts";
import { CommentsKey, SessionLineComment, lineNotes } from "./pinned-comments";
import { LoadNote } from "./sheet-details";
import { SidebarOpen } from "./sidebar-panel";

/** A sidebar column is narrow, so its diffs wrap long lines instead of scrolling sideways. */
const NARROW: DiffReview = { options: { layout: "stacked", wrap: true, ignoreWhitespace: false }, LineComment: null, notes: [], FileHeader: null };

interface SessionDiffsTabProps {
	/** The view whose latest reply the summary over the files quotes. */
	view: View;
	sessionId: string;
	/** A turn that starts or ends reads the changes again. */
	working: boolean;
}

export function SessionDiffsTab({ view, sessionId, working }: SessionDiffsTabProps) {
	const [chosen, setScope] = useState<ChangesScope | null>(null);
	const [reads, setReads] = useState(0);
	const version = `${reads}:${working}`;
	const list = useRead<SessionChanges>(`/api/changes?session=${encodeURIComponent(sessionId)}`, version);
	const changes = list.data;
	const scope = chosen ?? defaultScope(changes?.files ?? [], null);
	const files = useMemo(() => (changes?.files ?? []).filter(file => scope === "all" || file.session), [changes, scope]);
	const order = useMemo(() => orderPullRequestFiles(files), [files]);
	const { source, all } = sourceLines(files);
	const fileUrl = (path: string): string => `/api/changes/file?session=${encodeURIComponent(sessionId)}&path=${encodeURIComponent(path)}`;
	const where = changes?.base ? `${changes.branch ?? "detached HEAD"} against ${changes.base.ref}` : null;
	// A past session has no composer for a comment to wait beside.
	const draftKey = view.kind === "live" ? liveDraftKey(view) : null;
	const comments = usePinnedComments(draftKey);
	const review = useMemo<DiffReview>(() => (draftKey === null ? NARROW : { ...NARROW, LineComment: SessionLineComment, notes: lineNotes(draftKey, comments) }), [draftKey, comments]);

	return (
		<CommentsKey.Provider value={draftKey}>
			<DiffReviewContext.Provider value={review}>
				<div className="flex min-h-0 flex-1 flex-col">
					<div className="space-y-1.5 border-b border-border px-3 py-2">
						<div className="flex min-w-0 items-center gap-1.5">
							<IconBranch aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
							<Tooltip content={where} disabled={where === null} side="bottom">
								<p className="min-w-0 flex-1 truncate text-[13px]">
									<span className="font-medium">{changes ? (changes.root === null ? "Not a git checkout" : (changes.branch ?? "detached HEAD")) : "Changes"}</span>
									{changes?.base && <span className="text-muted-foreground"> against {changes.base.ref}</span>}
								</p>
							</Tooltip>
							<Tooltip content="Read the changes again" side="bottom">
								<Button variant="ghost" size="icon-compact" className="-my-1 text-muted-foreground" aria-label="Read the changes again" loading={list.refreshing} onClick={() => setReads(count => count + 1)}>
									<IconArrowRotateClockwise />
								</Button>
							</Tooltip>
						</div>
						{changes && changes.files.length > 0 && (
							<div className="flex items-center justify-between gap-2">
								<ScopeTabs scope={scope} onScope={setScope} files={changes.files} />
								<SourceLineCounts source={source} all={all} className="text-xs" />
							</div>
						)}
					</div>
					{!changes ? (
						<div className="px-3 py-3">
							<LoadNote loading="Reading changes…" error={list.error && `Cannot load the changes: ${list.error}`} />
						</div>
					) : order.length === 0 ? (
						<p className="m-auto px-6 text-center text-sm text-muted-foreground">
							{scope === "session" ? "This session's own calls changed no file." : changes.root === null ? "The session changed no file." : "Nothing changed against the base."}
						</p>
					) : (
						<DrillInList files={order} fileUrl={fileUrl} version={version} intent={<IntentSummary view={view} className="flex flex-col gap-0.5 border-b border-border px-3 py-2 text-xs" />} />
					)}
				</div>
			</DiffReviewContext.Provider>
		</CommentsKey.Provider>
	);
}

interface ListProps {
	files: ChangedEntry[];
	fileUrl: (path: string) => string;
	version: string;
	/** What the change is for, over the list. */
	intent: ReactNode;
}

/**
 * A row per file; picking one swaps the list for that file's diff, with a back button, and Previous and Next to step
 * through the files, as j and k do while the sidebar shows and focus is in the diff or nowhere.
 */
function DrillInList({ files, fileUrl, version, intent }: ListProps) {
	const [openPath, setOpenPath] = useState<string | null>(null);
	const sidebarOpen = useContext(SidebarOpen);
	const section = useRef<HTMLElement>(null);
	const heads = useMemo(() => tierHeads(tierGroups(files)), [files]);
	const labels = shortPaths(files.map(file => file.path));
	// A refresh or the This session filter can drop the open file; the list shows again then.
	const at = files.findIndex(file => file.path === openPath);
	const open = files[at];
	const opened = open !== undefined;
	// Opening a file moves focus into its diff, so the step keys reach it and Tab starts at Back.
	useEffect(() => {
		if (opened) section.current?.focus();
	}, [opened]);
	const step = (by: 1 | -1): boolean => {
		const focus = document.activeElement;
		if (focus !== null && focus !== document.body && !section.current?.contains(focus)) return false;
		const next = files[at + by];
		if (next) setOpenPath(next.path);
		return true;
	};
	useShortcuts(sidebarOpen && opened ? { nextChangedFile: () => step(1), previousChangedFile: () => step(-1) } : {});
	if (open) {
		return (
			<section ref={section} tabIndex={-1} aria-label={open.path} className="flex min-h-0 flex-1 flex-col outline-none">
				<div className="flex items-center gap-1 border-b border-border px-1.5 py-1">
					<Tooltip content="Back to the files" side="bottom">
						<Button variant="ghost" size="icon-compact" aria-label="Back to the files" onClick={() => setOpenPath(null)}>
							<IconArrowLeft />
						</Button>
					</Tooltip>
					<StatusLetter file={open} />
					<Tooltip content={`${open.path}: ${statusLabel(open)}`} side="bottom">
						<p className="min-w-0 flex-1 truncate font-mono text-xs">{open.path}</p>
					</Tooltip>
					<LineCounts added={open.added} removed={open.removed} />
					<span className="px-1 text-xs tabular-nums text-muted-foreground">
						{at + 1}/{files.length}
					</span>
				</div>
				<div className="min-h-0 flex-1 overflow-y-auto">
					<DiffView key={open.path} path={open.path} url={fileUrl(open.path)} version={version} />
				</div>
				<div className="flex items-center justify-between gap-2 border-t border-border px-2 py-1">
					<Tooltip content="Previous file" shortcut={shortcutLabels("previousChangedFile")} side="top" delayDuration={QUICK_TOOLTIP_DELAY} disabled={at === 0}>
						<Button variant="ghost" size="compact" disabled={at === 0} onClick={() => step(-1)}>
							Previous
						</Button>
					</Tooltip>
					<FileStepHint className="min-w-0 truncate p-0" />
					<Tooltip content="Next file" shortcut={shortcutLabels("nextChangedFile")} side="top" delayDuration={QUICK_TOOLTIP_DELAY} disabled={at === files.length - 1}>
						<Button variant="ghost" size="compact" disabled={at === files.length - 1} onClick={() => step(1)}>
							Next
						</Button>
					</Tooltip>
				</div>
			</section>
		);
	}
	return (
		<div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
			{intent}
			<ul aria-label="Changed files" className="px-1 py-1">
				{files.map((file, index) => {
					const head = heads.get(file.path);
					return (
						<Fragment key={file.path}>
							{head && (
								<li aria-hidden className="sticky top-0 z-10 bg-background">
									<TierHeading head={head} className="px-2 pt-2 pb-1" />
								</li>
							)}
							<li>
								<Tooltip content={`${file.path}: ${statusLabel(file)}`} side="left" delayDuration={QUICK_TOOLTIP_DELAY}>
									<button
										type="button"
										onClick={() => setOpenPath(file.path)}
										className="flex h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-[13px] outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
									>
										<StatusLetter file={file} />
										<span className="truncate">{labels[index]!.name}</span>
										<span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{labels[index]!.dir}</span>
										<LineCounts added={file.added} removed={file.removed} />
										<IconChevronRightSmall aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
									</button>
								</Tooltip>
							</li>
						</Fragment>
					);
				})}
			</ul>
		</div>
	);
}
