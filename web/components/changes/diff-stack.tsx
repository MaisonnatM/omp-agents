/**
 * `DiffStack`: every changed file's diff in one scroll, as GitHub lists a pull request's files. A file reads and
 * highlights only once it nears the view, and the browser skips laying out the ones far from it, so a list of thousands
 * of files costs one placeholder each until you reach it.
 */
import { IconChevronDownSmall, IconChevronRightSmall } from "central-icons";
import { memo, type Ref, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import type { ChangedEntry } from "../../../src/shared/changes";
import { type Tier, type TierHead } from "../../../src/shared/file-tiers";
import { CLICK_TO_LOAD_LINES, changedLines, estimatedRows, lastAtOrAbove } from "../../changes-model";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { LineCounts } from "../line-counts";
import { DiffView, ROW_HEIGHT } from "./code-view";
import { useDiffReview } from "./diff-review";
import { StatusLetter, statusLabel } from "./file-tree";

/** How far beyond the view a file starts to read, so it is drawn by the time it scrolls in. */
const READ_AHEAD = "1200px 0px";
/** How long a file must stay near the view before it reads, so a fast scroll past hundreds of files reads none of them. */
const SETTLE_MS = 120;

type WatchNear = (element: Element, onNear: () => void) => () => void;

/** One `IntersectionObserver` for every file, calling each file's `onNear` as it comes within {@link READ_AHEAD}. */
function useNearObserver(root: HTMLElement | null): WatchNear | null {
	const [watch, setWatch] = useState<WatchNear | null>(null);
	useLayoutEffect(() => {
		if (!root) return;
		const timers = new Map<Element, { onNear: () => void; timer?: number }>();
		const observer = new IntersectionObserver(
			entries => {
				for (const { target, isIntersecting } of entries) {
					const watched = timers.get(target);
					if (!watched) continue;
					window.clearTimeout(watched.timer);
					if (isIntersecting) watched.timer = window.setTimeout(watched.onNear, SETTLE_MS);
				}
			},
			{ root, rootMargin: READ_AHEAD },
		);
		setWatch(() => (element: Element, onNear: () => void) => {
			timers.set(element, { onNear });
			observer.observe(element);
			return () => {
				window.clearTimeout(timers.get(element)?.timer);
				timers.delete(element);
				observer.unobserve(element);
			};
		});
		return () => {
			for (const { timer } of timers.values()) window.clearTimeout(timer);
			observer.disconnect();
		};
	}, [root]);
	return watch;
}

export interface DiffStackHandle {
	scrollTo: (path: string) => void;
}

type Collapse = (path: string, value: boolean) => void;

const NONE: ReadonlySet<string> = new Set();
const NO_HEADS: ReadonlyMap<string, TierHead> = new Map();

/**
 * Which files' diffs are folded to their headers: those in `foldedFirst` until you open them, and those you fold. Folding
 * or opening a file, or all of `paths` at once through `setAll`, overrides where it started.
 */
export function useCollapsedFiles(foldedFirst: ReadonlySet<string> = NONE): { collapsed: (path: string) => boolean; setAll: (paths: readonly string[], value: boolean) => void; onCollapse: Collapse } {
	const [overrides, setOverrides] = useState<ReadonlyMap<string, boolean>>(new Map());
	const collapsed = useCallback((path: string) => overrides.get(path) ?? foldedFirst.has(path), [overrides, foldedFirst]);
	const onCollapse = useCallback<Collapse>((path, value) => setOverrides(previous => new Map(previous).set(path, value)), []);
	const setAll = useCallback((paths: readonly string[], value: boolean) => setOverrides(new Map(paths.map(path => [path, value]))), []);
	return { collapsed, setAll, onCollapse };
}

interface DiffStackProps {
	ref: Ref<DiffStackHandle>;
	/** The files in the explorer's order. */
	files: readonly ChangedEntry[];
	fileUrl: (path: string) => string;
	/** A new version reads the files read so far again. */
	version: string | number;
	/** The file the stack opens at. */
	initial: string | null;
	/** The file at the top of the view, as you scroll. */
	onCurrent: (path: string) => void;
	/** Whether a file shows folded to its header. */
	collapsed: (path: string) => boolean;
	/** Folds or opens a file; the same function on every render, so a file's section draws again only when its own fold changes. */
	onCollapse: Collapse;
	/** The file that opens each tier of `files`, which come in reading order, headed above it; none heads no tier. */
	heads?: ReadonlyMap<string, TierHead>;
}

export function DiffStack({ ref, files, fileUrl, version, initial, onCurrent, collapsed, onCollapse, heads = NO_HEADS }: DiffStackProps) {
	const [root, setRoot] = useState<HTMLDivElement | null>(null);
	const near = useNearObserver(root);
	const latest = useRef({ files, onCurrent });
	latest.current = { files, onCurrent };
	// The sections are the root's children in `files` order, so a file's index finds its section.
	const scrollTo = (path: string): void => {
		const section = root?.children[latest.current.files.findIndex(file => file.path === path)];
		if (root && section instanceof HTMLElement) root.scrollTop = section.offsetTop;
	};
	useImperativeHandle(ref, () => ({ scrollTo }), [root]);
	useEffect(() => {
		if (near && initial !== null) scrollTo(initial);
	}, [near]);
	useEffect(() => {
		if (!root) return;
		let frame = 0;
		const update = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() => {
				const { files, onCurrent } = latest.current;
				const sections = root.children as HTMLCollectionOf<HTMLElement>;
				const at = lastAtOrAbove(sections.length, index => sections[index]!.offsetTop, root.scrollTop);
				if (files[at]) onCurrent(files[at].path);
			});
		};
		root.addEventListener("scroll", update, { passive: true });
		return () => {
			cancelAnimationFrame(frame);
			root.removeEventListener("scroll", update);
		};
	}, [root]);
	return (
		<div ref={setRoot} className="relative min-h-0 min-w-0 flex-1 overflow-y-auto">
			{near &&
				files.map(file => (
					<FileSection
						key={file.path}
						file={file}
						url={fileUrl(file.path)}
						version={version}
						watchNear={near}
						folded={collapsed(file.path)}
						onCollapse={onCollapse}
						head={heads.get(file.path) ?? null}
					/>
				))}
		</div>
	);
}

const TIER_LABELS: Record<Tier, string> = { source: "Changes", test: "Tests", generated: "Generated" };

/** The title over one tier of files in reading order: **Changes**, **Tests**, or **Generated**, with how many files it holds. */
export function TierHeading({ head, className }: { head: TierHead; className?: string }) {
	return (
		<h3 className={cn("flex items-baseline gap-1.5 text-xs font-medium text-muted-foreground", className)}>
			{TIER_LABELS[head.tier]}
			<span className="tabular-nums text-muted-foreground/70">{head.size}</span>
		</h3>
	);
}

interface FileSectionProps {
	file: ChangedEntry;
	url: string;
	version: string | number;
	watchNear: WatchNear;
	folded: boolean;
	onCollapse: Collapse;
	/** The tier this file opens, headed above it; `null` inside a tier. */
	head: TierHead | null;
}

/** One file: its header, sticky while its diff scrolls under it, and the diff once it neared the view. Its section holds its tier's heading, so the stack's children stay one per file. */
const FileSection = memo(function FileSection({ file, url, version, watchNear, folded, onCollapse, head }: FileSectionProps) {
	const { FileHeader } = useDiffReview();
	const ref = useRef<HTMLElement>(null);
	const [reached, setReached] = useState(false);
	const lines = changedLines(file);
	const [asked, setAsked] = useState(lines <= CLICK_TO_LOAD_LINES);
	useEffect(() => {
		if (reached || !ref.current) return;
		return watchNear(ref.current, () => setReached(true));
	}, [reached, watchNear]);
	const Chevron = folded ? IconChevronRightSmall : IconChevronDownSmall;
	const height = estimatedRows(file) * ROW_HEIGHT;
	return (
		<section ref={ref} aria-label={file.path} className="border-b border-border">
			{head && <TierHeading head={head} className="border-b border-border bg-muted/40 px-3 pt-4 pb-1.5" />}
			<div className="sticky top-0 z-10 flex items-center gap-2 border-b border-border bg-background px-3 py-1.5">
				<Tooltip content={folded ? `Show ${file.path}` : `Hide ${file.path}`}>
					<button
						type="button"
						aria-expanded={!folded}
						aria-label={folded ? `Show ${file.path}` : `Hide ${file.path}`}
						onClick={() => onCollapse(file.path, !folded)}
						className="rounded-sm p-0.5 text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
					>
						<Chevron aria-hidden className="size-3.5" />
					</button>
				</Tooltip>
				<StatusLetter file={file} />
				<Tooltip content={`${file.path}: ${statusLabel(file)}`}>
					<p className={cn("min-w-0 flex-1 truncate font-mono text-xs", file.status === "deleted" && "line-through opacity-70")}>{file.path}</p>
				</Tooltip>
				<LineCounts added={file.added} removed={file.removed} />
				{FileHeader && <FileHeader file={file} />}
			</div>
			{folded ? null : !asked ? (
				<p className="px-4 py-6 text-center text-sm text-muted-foreground">
					{`A large diff of ${lines} lines. `}
					<button type="button" className="text-foreground underline underline-offset-4" onClick={() => setAsked(true)}>
						Load diff
					</button>
				</p>
			) : reached ? (
				<div className="[content-visibility:auto]" style={{ containIntrinsicSize: `auto ${height}px` }}>
					<DiffView path={file.path} url={url} version={version} />
				</div>
			) : (
				<div aria-hidden style={{ height }} />
			)}
		</section>
	);
});
