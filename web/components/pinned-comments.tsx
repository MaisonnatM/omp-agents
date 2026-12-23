/** Comments pinned to a session's diffs and artifacts: the form that adds one, a pinned one where it was made, and the row above the composer's text field that gathers them. */
import { IconBubbleText } from "central-icons";
import { type ReactNode, createContext, useContext, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import { useIcon } from "@/lib/icon-context";
import { cn } from "@/lib/utils";
import { activityControl } from "../activity";
import { type PinnedComment, clearPinned, countLabel, editPinned, lineDrafts, linesLabel, pinComment, placeLabel, restorePinned, unpinComment, usePinnedComments } from "../pinned-comments";
import type { LineCommentSlotProps, LineNote } from "./changes/diff-review";
import { TEXT_AREA } from "./form-field";
import { offerUndo } from "./toaster";

/** The toast id of **Remove all**'s **Undo**. */
const REMOVE_ALL_UNDO = "pinned-comments-undo";

/** The composer draft key the comments made under it wait beside; `null` where no composer can take them. */
export const CommentsKey = createContext<string | null>(null);

interface CommentFormProps {
	/** What the comment is on, such as "Line 319". */
	place?: string;
	initial?: string;
	submitLabel?: string;
	onType?: (body: string) => void;
	onSubmit: (body: string) => void;
	onCancel: () => void;
}

/** A comment being typed: Escape drops it, and Cmd or Ctrl with Enter adds it. */
export function CommentForm({ place, initial = "", submitLabel = "Add comment", onType, onSubmit, onCancel }: CommentFormProps) {
	const [body, setBody] = useState(initial);
	const form = useRef<HTMLFormElement>(null);
	// In braces: newer browsers return a promise here, which React would call as the effect's cleanup.
	useEffect(() => {
		form.current?.scrollIntoView({ block: "nearest" });
	}, []);
	return (
		<form
			ref={form}
			className="scroll-my-4 space-y-2"
			onSubmit={event => {
				event.preventDefault();
				if (body.trim()) onSubmit(body.trim());
			}}
		>
			<textarea
				autoFocus
				aria-label={place ? `Comment on ${place}` : "Comment"}
				placeholder="What should change here?"
				rows={2}
				value={body}
				onChange={event => {
					setBody(event.target.value);
					onType?.(event.target.value);
				}}
				onKeyDown={event => {
					if (event.nativeEvent.isComposing) return;
					if (event.key === "Escape") {
						event.preventDefault();
						event.stopPropagation();
						onCancel();
					} else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
						event.preventDefault();
						event.currentTarget.form?.requestSubmit();
					}
				}}
				className={cn(TEXT_AREA, "field-sizing-content max-h-60 min-h-14 w-full")}
			/>
			<div className="flex flex-wrap items-center justify-end gap-1.5">
				{place && <span className="mr-auto shrink-0 text-xs text-muted-foreground">{place}</span>}
				<Button type="button" size="xs" variant="ghost" onClick={onCancel}>
					Cancel
				</Button>
				<Button {...activityControl("pinned-comments.add")} type="submit" size="xs" variant="primary" disabled={!body.trim()}>
					{submitLabel}
				</Button>
			</div>
		</form>
	);
}

/** A pinned comment where it was made, with Edit and Remove; `clamped` in a list, so a long one leaves room for the others. */
export function PinnedNote({ draftKey, comment, clamped = false, onRemoved }: { draftKey: string; comment: PinnedComment; clamped?: boolean; onRemoved?: () => void }) {
	const [editing, setEditing] = useState(false);
	const editButton = useRef<HTMLButtonElement>(null);
	const edited = useRef(false);
	useEffect(() => {
		if (!editing && edited.current) editButton.current?.focus();
		edited.current = editing;
	}, [editing]);
	const EditIcon = useIcon("pencil");
	const RemoveIcon = useIcon("x");
	if (editing) {
		return (
			<CommentForm
				initial={comment.body}
				submitLabel="Save"
				onSubmit={body => {
					editPinned(draftKey, comment.id, body);
					setEditing(false);
				}}
				onCancel={() => setEditing(false)}
			/>
		);
	}
	return (
		<div className="flex items-start gap-2">
			<IconBubbleText aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
			<p className="min-w-0 flex-1 text-[13px] leading-5 break-words whitespace-pre-wrap data-clamped:line-clamp-4" data-clamped={clamped || undefined}>{comment.body}</p>
			<span className="-my-0.5 flex shrink-0 text-muted-foreground">
				<Tooltip content="Edit" side="top">
					<Button ref={editButton} variant="ghost" size="icon-compact" aria-label={`Edit the comment: ${comment.body}`} onClick={() => setEditing(true)}>
						<EditIcon />
					</Button>
				</Tooltip>
				<Tooltip content="Remove" side="top">
					<Button
						{...activityControl("pinned-comments.remove")}
						variant="ghost"
						size="icon-compact"
						aria-label={`Remove the comment: ${comment.body}`}
						onClick={() => {
							unpinComment(draftKey, comment.id);
							onRemoved?.();
						}}
					>
						<RemoveIcon />
					</Button>
				</Tooltip>
			</span>
		</div>
	);
}

/** Under the diff's code rows, clear of their line numbers' tint. */
function UnderLines({ children }: { children: ReactNode }) {
	return <div data-under-lines className="sticky left-0 z-10 border-y [[data-under-lines]+&]:border-t-0 border-border bg-background p-2 font-sans text-sm leading-normal">{children}</div>;
}

/** The form under the lines picked in a session's diff. */
export function SessionLineComment({ path, range, code, onClose }: LineCommentSlotProps) {
	const draftKey = useContext(CommentsKey);
	if (draftKey === null) return null;
	const lines = linesLabel(range);
	const close = (): void => {
		lineDrafts.set(draftKey, "");
		onClose();
	};
	return (
		<UnderLines>
			<CommentForm
				place={lines[0]!.toUpperCase() + lines.slice(1)}
				initial={lineDrafts.get(draftKey)}
				onType={body => lineDrafts.set(draftKey, body)}
				onSubmit={body => {
					pinComment(draftKey, { kind: "diff", path, ...range, quote: code }, body);
					close();
				}}
				onCancel={close}
			/>
		</UnderLines>
	);
}

/** The pinned comments a session's diffs draw under their lines. */
export const lineNotes = (draftKey: string, comments: readonly PinnedComment[]): LineNote[] =>
	comments.flatMap(comment => {
		const { place } = comment;
		if (place.kind !== "diff") return [];
		const note = (
			<UnderLines>
				<PinnedNote draftKey={draftKey} comment={comment} />
			</UnderLines>
		);
		return [{ id: comment.id, path: place.path, range: { side: place.side, start: place.start, end: place.end }, note }];
	});

/** One row above the text field for every comment waiting on the next message; hovering or clicking it lists them. `onEmptied` runs as its last comment is removed from it. */
export function PinnedCommentsRow({ draftKey, onEmptied }: { draftKey: string; onEmptied: () => void }) {
	const comments = usePinnedComments(draftKey);
	const RemoveIcon = useIcon("x");
	if (comments.length === 0) return null;
	const places = [...new Set(comments.map(({ place }) => (place.kind === "diff" ? place.path.split("/").at(-1)! : place.title)))].join(", ");
	return (
		<div data-im-queue className="pb-1">
			<div className="flex h-8 items-center rounded-lg bg-muted pr-1 text-[13px]">
				<Popover openOnHover delay={150} closeDelay={150}>
					<PopoverTrigger
						{...activityControl("pinned-comments.list")}
						render={<button type="button" className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 text-left outline-none focus-visible:ring-1 focus-visible:ring-(--focus-ring)" />}
					>
						<IconBubbleText aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
						<span className="shrink-0 font-medium">{countLabel(comments.length)}</span>
						<span className="min-w-0 truncate text-muted-foreground">{places}</span>
					</PopoverTrigger>
					<PopoverContent side="top" align="start" sideOffset={8} className="w-96 max-w-[calc(100vw-2rem)] p-1">
						<ul aria-label="Comments for the next message" className="max-h-[40vh] divide-y divide-border overflow-y-auto overscroll-contain">
							{comments.map(comment => (
								<li key={comment.id} className="space-y-1 px-2 py-2">
									<p className="truncate text-xs text-muted-foreground">{placeLabel(comment.place)}</p>
									<p className={cn("line-clamp-2 border-l-2 border-border pl-2 text-xs text-muted-foreground", comment.place.kind === "diff" && "font-mono")}>{comment.place.quote}</p>
									<PinnedNote clamped draftKey={draftKey} comment={comment} onRemoved={() => comments.length === 1 && onEmptied()} />
								</li>
							))}
						</ul>
					</PopoverContent>
				</Popover>
				<Tooltip content="Remove all" side="top">
					<Button
						{...activityControl("pinned-comments.remove")}
						variant="ghost"
						size="icon-compact"
						aria-label={`Remove ${countLabel(comments.length)}`}
						className="text-muted-foreground"
						onClick={() => {
							clearPinned(draftKey);
							offerUndo(REMOVE_ALL_UNDO, `Removed ${countLabel(comments.length)}`, () => restorePinned(draftKey, comments));
							onEmptied();
						}}
					>
						<RemoveIcon />
					</Button>
				</Tooltip>
			</div>
		</div>
	);
}
