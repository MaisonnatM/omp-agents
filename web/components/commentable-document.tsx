/** `CommentableDocument`: a Markdown artifact whose passages take pinned comments. Selecting text offers Comment, a commented passage stays tinted, and an icon in the margin opens its comment. */
import { IconBubblePlus, IconBubbleText } from "central-icons";
import { type ReactNode, createContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { type ArtifactPlace, type PinnedComment, commentsOf, countLabel, pinComment, usePinnedComments } from "../pinned-comments";
import { CommentForm, PinnedNote } from "./pinned-comments";

/** The artifact version on screen and the composer its comments wait beside. */
export interface ArtifactCommentTarget {
	draftKey: string;
	file: string;
	title: string;
	version: number;
}

/** `null` where the artifact takes no comments, as in a past session. */
export const ArtifactComments = createContext<ArtifactCommentTarget | null>(null);

/** The commented passages' highlight, which `web/globals.css` tints. */
const HIGHLIGHT = "pinned-comments";

type Passage = Pick<ArtifactPlace, "quote" | "text" | "start">;

/** The blocks the arrow keys step through; the innermost of nested ones. */
const BLOCKS = "p, li, h1, h2, h3, h4, h5, h6, pre, td, th";

/** Where a passage sits in the document, in px from its top. */
interface Spot {
	top: number;
	bottom: number;
}

function textNodes(root: Node): Text[] {
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	const nodes: Text[] = [];
	while (walker.nextNode()) nodes.push(walker.currentNode as Text);
	return nodes;
}

/** The passage's range in `root`, at its occurrence nearest to where it was picked; `null` once a new version dropped it. */
function rangeOf(root: HTMLElement, { text, start }: Passage): Range | null {
	const nodes = textNodes(root);
	const full = nodes.map(node => node.data).join("");
	let at = -1;
	for (let next = full.indexOf(text); next !== -1; next = full.indexOf(text, next + 1)) {
		if (at === -1 || Math.abs(next - start) < Math.abs(at - start)) at = next;
	}
	if (at === -1) return null;
	const range = document.createRange();
	let offset = 0;
	let started = false;
	for (const node of nodes) {
		const end = offset + node.length;
		if (!started && at < end) {
			range.setStart(node, at - offset);
			started = true;
		}
		if (started && at + text.length <= end) {
			range.setEnd(node, at + text.length - offset);
			return range;
		}
		offset = end;
	}
	return null;
}

type ArtifactComment = PinnedComment & { place: ArtifactPlace };

/** Comments whose passages start within one margin icon's height, which share it. */
interface Group {
	top: number;
	bottom: number;
	comments: ArtifactComment[];
}

const ICON_HEIGHT = 28;

function grouped(comments: readonly ArtifactComment[], spots: ReadonlyMap<string, Spot>): Group[] {
	const groups: Group[] = [];
	const placed = comments.flatMap(comment => {
		const spot = spots.get(comment.id);
		return spot ? [{ comment, spot }] : [];
	});
	for (const { comment, spot } of placed.sort((a, b) => a.spot.top - b.spot.top)) {
		const last = groups.at(-1);
		if (last && spot.top - last.top < ICON_HEIGHT) {
			last.comments.push(comment);
			last.bottom = Math.max(last.bottom, spot.bottom);
		} else groups.push({ ...spot, comments: [comment] });
	}
	return groups;
}

/** The text of `range` as it reads: a space between two blocks, whose text nodes otherwise join. */
function readable(root: HTMLElement, range: Range): string {
	let text = "";
	let block: Element | null = null;
	for (const node of textNodes(root)) {
		if (!range.intersectsNode(node)) continue;
		const from = node === range.startContainer ? range.startOffset : 0;
		const to = node === range.endContainer ? range.endOffset : node.length;
		const own = node.parentElement!.closest(BLOCKS);
		if (own !== block) text += " ";
		block = own;
		text += node.data.slice(from, to);
	}
	return text.replace(/\s+/g, " ").trim();
}

/** The part of the selection in `root`, which a triple click or a loose drag runs past; `null` when it holds no text. */
function selectedPassage(root: HTMLElement): Passage | null {
	const selection = getSelection();
	if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
	const range = selection.getRangeAt(0).cloneRange();
	if (!range.intersectsNode(root)) return null;
	if (!root.contains(range.startContainer)) range.setStart(root, 0);
	if (!root.contains(range.endContainer)) range.setEnd(root, root.childNodes.length);
	const raw = range.toString();
	const text = raw.trim();
	if (text === "") return null;
	const before = document.createRange();
	before.setStart(root, 0);
	before.setEnd(range.startContainer, range.startOffset);
	return { text, quote: readable(root, range), start: before.toString().length + raw.indexOf(text) };
}

export function CommentableDocument({ target, children }: { target: ArtifactCommentTarget; children: ReactNode }) {
	const { draftKey, file, title, version } = target;
	const pinned = usePinnedComments(draftKey);
	const comments = useMemo(() => pinned.filter(({ place }) => place.kind === "artifact" && place.file === file) as ArtifactComment[], [pinned, file]);
	const frame = useRef<HTMLDivElement>(null);
	const content = useRef<HTMLDivElement>(null);
	const note = useRef<HTMLDivElement>(null);
	const [selected, setSelected] = useState<Passage | null>(null);
	const [writing, setWriting] = useState<Passage | null>(null);
	const [openId, setOpenId] = useState<string | null>(null);
	const [spots, setSpots] = useState<ReadonlyMap<string, Spot>>(new Map());

	// The passages move as the column's width, its images, and its code colors settle.
	useLayoutEffect(() => {
		const root = content.current!;
		const place = (): void => {
			const origin = frame.current!.getBoundingClientRect().top;
			const next = new Map<string, Spot>();
			const tinted: Range[] = [];
			const add = (id: string, passage: Passage, tint: boolean): void => {
				const range = rangeOf(root, passage);
				if (!range) return;
				const box = range.getBoundingClientRect();
				next.set(id, { top: box.top - origin, bottom: box.bottom - origin });
				if (tint) tinted.push(range);
			};
			for (const { id, place: at } of comments) add(id, at, true);
			if (writing) add("writing", writing, true);
			if (selected) add("selected", selected, false);
			CSS.highlights.set(HIGHLIGHT, new Highlight(...tinted));
			setSpots(next);
		};
		place();
		const sized = new ResizeObserver(place);
		sized.observe(root);
		const changed = new MutationObserver(place);
		changed.observe(root, { childList: true, subtree: true });
		return () => {
			sized.disconnect();
			changed.disconnect();
			CSS.highlights.delete(HIGHLIGHT);
		};
	}, [comments, writing, selected, version]);

	useEffect(() => {
		let settle: ReturnType<typeof setTimeout> | undefined;
		// Every way to select ends here: a drag released anywhere, touch handles, and the keyboard.
		const onSelection = (): void => {
			clearTimeout(settle);
			if (getSelection()?.isCollapsed) setSelected(null);
			else settle = setTimeout(() => content.current && setSelected(selectedPassage(content.current)), 120);
		};
		document.addEventListener("selectionchange", onSelection);
		return () => {
			clearTimeout(settle);
			document.removeEventListener("selectionchange", onSelection);
		};
	}, []);

	const block = useRef(0);
	const selectBlock = (step: number): void => {
		const blocks = [...content.current!.querySelectorAll<HTMLElement>(BLOCKS)].filter(each => !each.querySelector(BLOCKS) && each.textContent?.trim());
		if (blocks.length === 0) return;
		block.current = Math.min(Math.max(block.current + step, 0), blocks.length - 1);
		const next = blocks[block.current]!;
		getSelection()?.selectAllChildren(next);
		next.scrollIntoView({ block: "nearest" });
	};
	/** Whether a comment is being typed in the open box, which then keeps the focus rather than lose its text. */
	const keepTyping = (): boolean => {
		const field = note.current?.querySelector("textarea");
		if (!field?.value.trim()) return false;
		field.focus();
		return true;
	};
	const write = (): void => {
		const passage = selected ?? selectedPassage(content.current!);
		if (!passage || keepTyping()) return;
		setOpenId(null);
		setWriting(passage);
		getSelection()?.removeAllRanges();
	};
	const focusDocument = (): void => frame.current?.focus({ preventScroll: true });

	// A passage near the panel's edge opens its box past it.
	const shown = writing ? "writing" : openId;
	const placed = shown !== null && spots.has(shown);
	useEffect(() => {
		if (placed) note.current?.scrollIntoView({ block: "nearest" });
	}, [shown, placed]);

	const groups = grouped(comments, spots);
	const open = groups.find(group => group.comments.some(({ id }) => id === openId));
	const box = writing ? spots.get("writing") : open;
	const offered = selected && !writing ? spots.get("selected") : undefined;
	const gone = comments.filter(({ id }) => !spots.has(id));
	return (
		<div ref={frame} tabIndex={-1} className="relative outline-none">
			<button
				type="button"
				className="sr-only"
				aria-label="Comment on a paragraph: arrow keys pick it, Enter writes"
				onFocus={() => selectBlock(0)}
				onBlur={() => getSelection()?.removeAllRanges()}
				onKeyDown={event => {
					const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
					if (step === 0) return;
					event.preventDefault();
					selectBlock(step);
				}}
				onClick={write}
			/>
			<div ref={content}>{children}</div>
			{gone.length > 0 && (
				<div className="mt-6 space-y-2 border-t border-border pt-3">
					<p className="text-xs text-muted-foreground">The passage is no longer in this version</p>
					{gone.map(comment => (
						<PinnedNote key={comment.id} draftKey={draftKey} comment={comment} />
					))}
				</div>
			)}
			{groups.map(group => {
				const first = group.comments[0]!;
				const count = group.comments.length;
				return (
					<Tooltip key={first.id} content={count === 1 ? first.body : countLabel(count)} side="left" disabled={open === group}>
						<Button
							variant="ghost"
							size="icon-compact"
							data-comment-ids={group.comments.map(({ id }) => id).join(" ")}
							aria-label={count === 1 ? `Comment: ${first.body}` : countLabel(count)}
							aria-expanded={open === group}
							onClick={() => {
								if (keepTyping()) return;
								setWriting(null);
								setOpenId(open === group ? null : first.id);
							}}
							className="absolute -right-8 text-foreground @max-[30rem]/artifacts:-right-5 @max-[30rem]/artifacts:w-5"
							style={{ top: group.top - 4 }}
						>
							{count === 1 ? <IconBubbleText /> : <span className="text-xs font-medium tabular-nums">{count}</span>}
						</Button>
					</Tooltip>
				);
			})}
			{offered && selected && (
				<div className="absolute right-0 z-20 rounded-md bg-popover shadow-md" style={{ top: offered.bottom + 6 }}>
					<Button
						size="xs"
						variant="outline"
						leadingIcon={IconBubblePlus}
						// Keeps the text selected until the form takes over.
						onMouseDown={event => event.preventDefault()}
						onClick={write}
					>
						Comment
					</Button>
				</div>
			)}
			{box && (
				// The padding keeps the box clear of the panel's edge when it opens past the document's end.
				<div ref={note} className="pointer-events-none absolute inset-x-0 z-20 pb-4" style={{ top: box.bottom + 6 }}>
					<div className="pointer-events-auto rounded-lg border border-border bg-popover p-2 text-sm leading-normal text-popover-foreground shadow-md">
						{writing ? (
							<CommentForm
								onSubmit={body => {
									pinComment(draftKey, { kind: "artifact", file, title, version, ...writing }, body);
									setWriting(null);
									const added = commentsOf(draftKey).at(-1)!.id;
									requestAnimationFrame(() => frame.current?.querySelector<HTMLElement>(`[data-comment-ids~="${added}"]`)?.focus({ preventScroll: true }));
								}}
								onCancel={() => {
									setWriting(null);
									focusDocument();
								}}
							/>
						) : (
							<div className="max-h-80 space-y-2 overflow-y-auto">
								{open?.comments.map(comment => (
									<PinnedNote
										key={comment.id}
										draftKey={draftKey}
										comment={comment}
										onRemoved={() => {
											setOpenId(open.comments.find(({ id }) => id !== comment.id)?.id ?? null);
											focusDocument();
										}}
									/>
								))}
							</div>
						)}
					</div>
				</div>
			)}
		</div>
	);
}
