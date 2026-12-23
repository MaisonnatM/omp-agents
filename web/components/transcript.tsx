/** `Transcript`, a session's messages, thinking, and tool calls as rendered in a pane. */
import { IconAiTranslate, IconEyeOpen } from "central-icons";
import { createContext, type KeyboardEvent, memo, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { View } from "../../src/shared/sessions";
import type { PromptFile } from "../../src/shared/prompt-files";
import { type Item, skillInvocation } from "../../src/shared/transcript";
import { Button } from "@/components/ui/button";
import { ChatMessage } from "@/components/ui/chat-message";
import {
	MessageScroller,
	MessageScrollerButton,
	MessageScrollerContent,
	MessageScrollerItem,
	MessageScrollerViewport,
	useMessageScroller,
} from "@/components/ui/message-scroller";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { QUICK_TOOLTIP_DELAY, Tooltip } from "@/components/ui/tooltip";
import { useIcon } from "@/lib/icon-context";
import { cn } from "@/lib/utils";
import { activityControl } from "../activity";
import { openArtifact, type ShownArtifact, useShownArtifact } from "../artifact-requests";
import { type Artifact, savedArtifact, versionNumber } from "../artifacts-model";
import type { ReplyThreads } from "../threads";
import { ThreadButton, ThreadChip } from "./thread-actions";
import { mediaSrc, putJson } from "../api";
import { hashForView, sameView } from "../routing";
import { useShortcuts } from "../shortcuts";
import type { StartOf } from "../starts";
import { useArtifacts, usePaneLoaded, useTranscript } from "../pane-store";
import { revealed, useReveal } from "../message-reveal";
import {
	type Block,
	blockIndexOf,
	blockKey,
	EMPTY_TRANSCRIPT,
	type ForkPoint,
	MORE_BLOCKS,
	replacingPrompt,
	resendOf,
	transcriptModel,
	windowStart,
	withEditedPrompt,
} from "../transcript-view";
import { useAction } from "../use-action";
import { useCopy } from "../use-copy";
import { ActivityGroup, ActivityVisibility, OpenImage, ToolsExpanded } from "./activity-group";
import { ArtifactCard } from "./artifact-card";
import { AskRecordCard } from "./ask-record-card";
import { AttachedFileDialog } from "./file-dialog";
import { PromptFileChips } from "./prompt-file-chips";
import { ImageViewer } from "./media-viewer";
import { AGENT_PRESET, MessageMarkdown, SESSION_AGENT_PRESET, SESSION_PROMPT_PRESET } from "./message-markdown";
import { PromptHistory } from "./prompt-history";
import { FindBar, PaneFocused } from "./find-bar";
import { MountMessage, TurnShortcuts } from "./turn-jump";
import { latestReviewPages, requestReview } from "../review-pages";
import { BROWSER_AVAILABLE } from "./browser-panel";
import { PastSuggestions } from "./composer-suggestions";

export const NOTICE_TONE: Record<Extract<Item, { kind: "notice" }>["level"], string> = {
	info: "text-muted-foreground",
	warning: "text-warning-foreground",
	error: "text-destructive",
};

/** How long a resize of the transcript's lane rests before its rows lay out again at the new width. */
const RESIZE_REST_MS = 150;

/** Opens a prompt's attached file in the transcript's dialog; outside a `Transcript` it does nothing. */
const OpenFile = createContext<(file: PromptFile) => void>(() => {});

/**
 * One row of the transcript. A settled row, any row but the last, skips its layout and paint while it is off screen,
 * once the whole transcript has laid out and the row itself has laid out once, so a streamed token lays out what is on
 * screen and not every row above it, and a row that arrives off screen, such as with a loaded history, still remembers
 * its real height first. Every row remembers its last laid-out size, so a skipped row keeps its height and the scroller,
 * the turn steps, and a jump to a message measure the row's own box as before. The inner box reaches 4px past the row, so a
 * focus ring or the chat history's flash at its edge is not clipped by the skip's paint containment.
 */
function Row({ messageId, settled, className, children }: { messageId: string; settled: boolean; className?: string; children: ReactNode }) {
	// The second frame comes after the browser laid out the row in the first one.
	const [seen, setSeen] = useState(false);
	useEffect(() => {
		let frame = requestAnimationFrame(() => {
			frame = requestAnimationFrame(() => setSeen(true));
		});
		return () => cancelAnimationFrame(frame);
	}, []);
	return (
		<MessageScrollerItem messageId={messageId}>
			<div
				className={cn(
					"-m-1 flex flex-col p-1 [contain-intrinsic-block-size:auto_6rem]",
					settled && seen && "group-data-[laid-out]/transcript:[content-visibility:auto]",
					className,
				)}
			>
				{children}
			</div>
		</MessageScrollerItem>
	);
}

/** A turn's work group, with a card for each artifact it saved. Memoized on its block, so a token leaves a settled group as it is. */
const ActivityRow = memo(function ActivityRow({ block, settled, view, artifacts, shownArtifact }: {
	block: Extract<Block, { kind: "activity" }>;
	settled: boolean;
	view: View;
	artifacts: readonly Artifact[];
	shownArtifact: ShownArtifact | null;
}) {
	const { id, entries, from, to } = block;
	return (
		<Row messageId={id} settled={settled}>
			<ActivityGroup entries={entries} from={from} to={to} />
			{entries.filter(savedArtifact).map(item => {
				const number = versionNumber(artifacts, item);
				return (
					<ArtifactCard
						key={item.id}
						save={item.artifact}
						number={number}
						showing={shownArtifact?.file === item.artifact.file && shownArtifact.number === number}
						onOpen={() => openArtifact(view, { file: item.artifact.file, version: number })}
					/>
				);
			})}
		</Row>
	);
});

function CopyButton({ text, label = "Copy message" }: { text: string; label?: string }) {
	const { copied, copy } = useCopy();
	const CopyIcon = useIcon("copy");
	const CheckIcon = useIcon("check");
	const Icon = copied ? CheckIcon : CopyIcon;
	return (
		<Tooltip content={copied ? "Copied" : label} delayDuration={QUICK_TOOLTIP_DELAY}>
			<Button
				variant="ghost"
				size="icon-compact"
				aria-label={copied ? "Copied" : label}
				data-copied={copied || undefined}
				onClick={() => copy(text)}
			>
				<Icon />
			</Button>
		</Tooltip>
	);
}

function ForkButton({ point, forking, disabled, onFork }: { point: ForkPoint; forking: boolean; disabled: boolean; onFork: () => void }) {
	const BranchIcon = useIcon("git-branch");
	const LoaderIcon = useIcon("loader");
	const title = forking
		? "Forking…"
		: point.prefill
			? "Fork from here: a new session with the history before this prompt, ready to edit and resend it"
			: "Fork from here: a new session with the history through this reply";
	const button = (
		<Button
			variant="ghost"
			size="icon-compact"
			aria-label={forking ? "Forking" : "Fork from here"}
			aria-busy={forking || undefined}
			disabled={disabled}
			data-fork={point.prefill ? "prompt" : "reply"}
			onClick={onFork}
		>
			{forking ? <LoaderIcon className="animate-spin" /> : <BranchIcon />}
		</Button>
	);
	return <Tooltip content={title} disabled={disabled} delayDuration={QUICK_TOOLTIP_DELAY}>{button}</Tooltip>;
}

function EditButton({ onEdit }: { onEdit: () => void }) {
	const PencilIcon = useIcon("pencil");
	return (
		<Tooltip content="Edit and resend (or double-click the message)" delayDuration={QUICK_TOOLTIP_DELAY}>
			<Button variant="ghost" size="icon-compact" aria-label="Edit message" onClick={onEdit}>
				<PencilIcon />
			</Button>
		</Tooltip>
	);
}

/** Opens the pages a reply's `review-pages` fence lists as tabs of the session's Browser. */
function ReviewButton({ onReview }: { onReview: () => void }) {
	return (
		<Tooltip content="Review visuals in the Browser" delayDuration={QUICK_TOOLTIP_DELAY}>
			<Button {...activityControl("browser.review-visuals")} variant="ghost" size="icon-compact" aria-label="Review visuals" onClick={onReview}>
				<IconEyeOpen />
			</Button>
		</Tooltip>
	);
}

/** A reply's French version: being written, shown in place of the reply, kept but hidden, or failed. */
type French = { status: "loading" } | { status: "shown" | "hidden"; text: string } | { status: "failed"; error: string };

/** Shows a reply in simple French in its place, and the original again on a second click. */
function TranslateButton({ french, onTranslate }: { french: French | null; onTranslate: () => void }) {
	const LoaderIcon = useIcon("loader");
	const loading = french?.status === "loading";
	const shown = french?.status === "shown";
	const label = loading ? "Translating…" : shown ? "Show the original" : "Translate to simple French";
	return (
		<Tooltip content={label} delayDuration={QUICK_TOOLTIP_DELAY}>
			<Button variant="ghost" size="icon-compact" aria-label={label} aria-pressed={shown} aria-busy={loading || undefined} onClick={onTranslate}>
				{loading ? <LoaderIcon className="animate-spin" /> : <IconAiTranslate />}
			</Button>
		</Tooltip>
	);
}

interface PromptEditorProps {
	initial: string;
	text: string;
	pending: boolean;
	working: boolean;
	error: string | null;
	onChange: (text: string) => void;
	onSave: () => void;
	onCancel: () => void;
}

function PromptEditor({ initial, text, pending, working, error, onChange, onSave, onCancel }: PromptEditorProps) {
	const ref = useRef<HTMLTextAreaElement>(null);
	const LoaderIcon = useIcon("loader");
	useEffect(() => {
		const el = ref.current;
		if (!el) return;
		el.focus();
		el.setSelectionRange(el.value.length, el.value.length);
	}, []);
	const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
		if (event.nativeEvent.isComposing) return;
		if (event.key === "Escape") {
			event.preventDefault();
			if (!pending) onCancel();
		} else if (event.key === "Enter" && !event.shiftKey) {
			event.preventDefault();
			if (pending) return;
			const next = text.trim();
			if (next && next !== initial.trim()) onSave();
			else onCancel();
		}
	};
	return (
		<>
			<textarea
				ref={ref}
				aria-label="Edit message"
				aria-busy={pending || undefined}
				readOnly={pending}
				value={text}
				rows={1}
				onChange={event => onChange(event.target.value)}
				onKeyDown={onKeyDown}
				onBlur={pending ? undefined : onCancel}
				className={cn("block w-[36rem] max-w-full resize-none bg-transparent [field-sizing:content] outline-none", pending && "text-muted-foreground")}
			/>
			{pending && (
				<span role="status" className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
					<LoaderIcon className="size-3 animate-spin" />
					Resending…
				</span>
			)}
			{!pending && <span className="mt-1 block text-xs text-muted-foreground">{working ? "Enter stops the turn and resends · Esc cancels" : "Enter resends from here · Esc cancels"}</span>}
			{error && <p role="alert" className="mt-1 text-xs text-destructive">{error}</p>}
		</>
	);
}

interface TranscriptProps {
	view: View;
	working: boolean;
	fork: StartOf<"fork"> | null;
	/** Starts a fork at a message; omitted where the session cannot fork, which leaves out the fork buttons. */
	onFork?: (itemId: string, point: ForkPoint, draft?: string) => void;
	/** Replaces the last prompt with `text` and runs it again; omitted where the session cannot rewind. */
	onEdit?: (entryId: string, text: string) => Promise<void>;
	/** Shown in place of the transcript, once it loaded, until its first item or turn. */
	empty?: ReactNode;
	/** Starting and opening threads on the replies; omitted where the session cannot have threads, which leaves out their buttons and chips. */
	threads?: TranscriptThreads;
	/** Takes the spot under the last reply where the conversation renders that reply's suggested prompts. */
	suggestionSlot?: (element: HTMLDivElement | null) => void;
}

/** What a transcript's replies need for their threads. */
export interface TranscriptThreads {
	/** The last thread start, under way or failed, of any view. */
	start: StartOf<"thread"> | null;
	/** Starts a thread on reply `itemId`, whose entry is `entryId`. */
	onStart: (itemId: string, entryId: string) => void;
	/** The session's threads by the entry of the reply each started on. */
	byReply: ReadonlyMap<string, ReplyThreads>;
	/** Opens a thread's view beside this pane. */
	onOpen: (view: View) => void;
}

/** A prompt or a reply: the user's and the agent's words. */
type MessageItem = Extract<Item, { kind: "user" | "assistant" }>;

/** What a message's copy button copies: a skill prompt as the user typed it, not the skill's text. `item.text` is the reply with its suggestions block already split off, so the body it renders is uniform. */
const copyText = (item: MessageItem): string => (item.kind === "user" && item.skill ? skillInvocation(item.skill, item.text) : item.text);

interface MessageRowProps {
	item: MessageItem;
	copyable: boolean;
	/** The entry omp forks at from this message, or `null` where it cannot fork. */
	forkAt: string | null;
	/** Forking this message starts the composer with it to edit. */
	prefill: boolean;
	forking: boolean;
	forkDisabled: boolean;
	/** Why forking this message, or starting a thread on it, failed. */
	failed: string | null;
	/** The reply's entry a thread starts at, or `null` where it cannot start one. */
	threadAt: string | null;
	threadStarting: boolean;
	threadDisabled: boolean;
	/** The threads started on this reply, or `null` for none. */
	threads: ReplyThreads | null;
	/** The entry an edit of this message replaces, or `null` where it cannot be edited. */
	editAt: string | null;
	editor?: ReactNode;
	/** The live session whose Browser a reply's **Review visuals** opens its pages in, or `null` where there is none. */
	browser: string | null;
	/** It shows without its entrance motion: it took the place of a pending prompt already on screen, or it was in the history the transcript loaded with. */
	still: boolean;
	/** It is not the transcript's last row, so it may skip layout while off screen. */
	settled: boolean;
	/** Where the composer's suggested prompts render, between the reply and its actions; set on the last reply only. */
	suggestionSlot?: (element: HTMLDivElement | null) => void;
	onFork?: (itemId: string, point: ForkPoint, draft?: string) => void;
	onThread?: (itemId: string, entryId: string) => void;
	onOpenThread?: (view: View) => void;
	onEditing: (item: Extract<Item, { kind: "user" }>, entryId: string) => void;
}

/** One message with its actions. Every prop keeps its identity while the message is unchanged, so a streamed token renders only the row it extends. */
const MessageRow = memo(function MessageRow({
	item, copyable, forkAt, prefill, forking, forkDisabled, failed, threadAt, threadStarting, threadDisabled, threads, editAt, editor, browser, still, settled, suggestionSlot, onFork, onThread, onOpenThread, onEditing,
}: MessageRowProps) {
	const copied = copyText(item);
	const openImage = useContext(OpenImage);
	const point = forkAt === null || !onFork ? null : { entryId: forkAt, prefill };
	const edit = editAt !== null && item.kind === "user" ? () => onEditing(item, editAt) : undefined;
	const pending = item.kind === "user" && item.pending === true;
	const openFile = useContext(OpenFile);
	const files = item.kind === "user" && item.files?.length ? item.files : null;
	const pages = useMemo(() => (browser !== null && item.kind === "assistant" ? latestReviewPages([item]) : []), [browser, item]);
	const review = browser !== null && pages.length > 0 ? () => requestReview({ instanceId: browser, pages }) : undefined;
	const [french, setFrench] = useState<French | null>(null);
	const translatable = item.kind === "assistant" && !item.streaming && item.text.trim() !== "";
	const translate = (): void => {
		if (french?.status === "loading") return;
		if (french?.status === "shown" || french?.status === "hidden") return setFrench({ status: french.status === "shown" ? "hidden" : "shown", text: french.text });
		setFrench({ status: "loading" });
		putJson<{ text: string }>("/api/translate", { text: item.text }).then(
			({ text }) => setFrench({ status: "shown", text }),
			(err: unknown) => setFrench({ status: "failed", error: `Translation failed: ${err instanceof Error ? err.message : String(err)}` }),
		);
	};
	const shownText = french?.status === "shown" ? french.text : item.text;
	const alert = failed ?? (french?.status === "failed" ? french.error : null);
	return (
		// The dimming sits on the wrapper: the message's entrance motion sets its own inline opacity.
		<Row messageId={item.id} settled={settled} className={cn(pending && "opacity-60")}>
			<ChatMessage
				{...(still ? { initial: false } : {})}
				from={item.kind}
				time={item.kind === "user" ? (item.from ?? undefined) : undefined}
				files={files && <PromptFileChips files={files} onOpen={openFile} />}
				images={item.kind === "user" ? item.images?.map(mediaSrc) : undefined}
				onOpenImage={index => openImage(item.id, index)}
				actions={
					editor ? undefined : copyable || translatable || point || edit || review || threadAt ? (
						<>
							{copyable && <CopyButton text={french?.status === "shown" ? french.text : copied} />}
							{translatable && <TranslateButton french={french} onTranslate={translate} />}
							{review && <ReviewButton onReview={review} />}
							{edit && <EditButton onEdit={edit} />}
							{point && onFork && <ForkButton point={point} forking={forking} disabled={forkDisabled} onFork={() => onFork(item.id, point)} />}
							{threadAt !== null && onThread && <ThreadButton starting={threadStarting} disabled={threadDisabled} onThread={() => onThread(item.id, threadAt)} />}
						</>
					) : undefined
				}
				onDoubleClick={editor ? undefined : edit}
				data-item={item.kind}
				data-editing={editor ? true : undefined}
				data-streaming={item.kind === "assistant" ? item.streaming : undefined}
				data-pending={pending || undefined}
			>
				{editor ?? (item.kind === "user" && (item.text || item.skill) ? (
					<MessageMarkdown text={copyText(item)} preset={SESSION_PROMPT_PRESET} />
				) : item.text ? (
					// A streaming reply keeps its fences as code, so a diagram or chart draws once, from its whole source.
					<div className="contents" lang={french?.status === "shown" ? "fr" : undefined}>
						<MessageMarkdown text={shownText} preset={item.kind === "assistant" && item.streaming ? AGENT_PRESET : SESSION_AGENT_PRESET} />
					</div>
				) : null)}
				{suggestionSlot && <div ref={suggestionSlot} className="contents" />}
				{!suggestionSlot && point && onFork && item.kind === "assistant" && (item.suggestions.length > 0 || (item.further?.length ?? 0) > 0) && (
					<PastSuggestions prompts={item.suggestions} further={item.further ?? []} disabled={forkDisabled} onPick={text => onFork(item.id, point, text)} />
				)}
			</ChatMessage>
			{threads && onOpenThread && <ThreadChip threads={threads} onOpen={onOpenThread} />}
			{alert && (
				<p role="alert" className={cn(item.kind === "user" ? "self-end" : "self-start", "text-xs", NOTICE_TONE.error)}>
					{alert}
				</p>
			)}
		</Row>
	);
});

/** The rows built for settled blocks, by block, valid while every input a row reads besides its block stays the same. */
export interface RowCache {
	inputs: readonly unknown[];
	rows: WeakMap<Block, ReactNode>;
}

/** `cache` while `inputs` are the same values it was built with, one by one, or an empty cache for `inputs`. */
export function rowCacheFor(cache: RowCache | null, inputs: readonly unknown[]): RowCache {
	return cache && cache.inputs.length === inputs.length && cache.inputs.every((input, i) => Object.is(input, inputs[i])) ? cache : { inputs, rows: new WeakMap() };
}

/**
 * The scrolling message list. It follows new output until the reader scrolls up; the button jumps back to the end.
 * It reads the view's items itself and builds their model once, from the one before, for its rows, its turn steps, and its
 * chat history, so a streamed token redoes the last turn alone and renders only the rows whose message
 * changed. It renders again for fork state or callbacks, not with the page around it.
 */
export const Transcript = memo(function Transcript({ view, working, fork, onFork, onEdit, empty, threads, suggestionSlot }: TranscriptProps) {
	const items = useTranscript(view);
	const loaded = usePaneLoaded(view);
	const last = items.at(-1);
	const streaming = last?.kind === "assistant" && last.streaming;
	const modelRef = useRef(EMPTY_TRANSCRIPT);
	const model = useMemo(() => (modelRef.current = transcriptModel(items, working, modelRef.current)), [items, working]);
	const { blocks, forks, replies, images } = model;
	const artifacts = useArtifacts(view);
	const shownArtifact = useShownArtifact(view);
	// Settled rows skip layout off screen only once every row has laid out, so each remembers its real height. The
	// second frame comes after the browser laid out the first one. Anything that changes rows' heights while off screen,
	// another view, tools expanded or hidden, thinking hidden, or the lane's width, lays every row out in full again first.
	// The lane's first width counts at once; a new one counts once a resize rests, so a drag does not lay every row out on
	// each frame of it.
	const expanded = useContext(ToolsExpanded);
	const paneFocused = useContext(PaneFocused);
	// Messages enter with motion only once the view's history has loaded: the rows it loaded with show at once, and a
	// new message after them slides in. Kept by view, so a pane that switches sessions shows the new history still.
	const [enteringFor, setEnteringFor] = useState<string | null>(null);
	useEffect(() => setEnteringFor(loaded ? hashForView(view) : null), [loaded, view]);
	const entering = enteringFor === hashForView(view);
	const { hideTools, hideThinking } = useContext(ActivityVisibility);
	const [laneWidth, setLaneWidth] = useState(0);
	const laneRef = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const lane = laneRef.current;
		if (!lane) return;
		let timer: Timer | undefined;
		const observer = new ResizeObserver(([entry]) => {
			const width = Math.round(entry?.contentRect.width ?? 0);
			setLaneWidth(current => (current === 0 ? width : current));
			clearTimeout(timer);
			timer = setTimeout(() => setLaneWidth(width), RESIZE_REST_MS);
		});
		observer.observe(lane);
		return () => {
			observer.disconnect();
			clearTimeout(timer);
		};
	}, []);
	const layoutKey = `${hashForView(view)}|${expanded}|${hideTools}|${hideThinking}|${laneWidth}`;
	const hasRows = blocks.length > 0;
	const [laidOut, setLaidOut] = useState<string | null>(null);
	useEffect(() => {
		if (!hasRows || laidOut === layoutKey) return;
		let frame = requestAnimationFrame(() => {
			frame = requestAnimationFrame(() => setLaidOut(layoutKey));
		});
		return () => cancelAnimationFrame(frame);
	}, [hasRows, laidOut, layoutKey]);
	// The image the viewer shows, by its tool item and its place in that item's images, so new images do not move it.
	const [image, setImage] = useState<{ id: string; at: number } | null>(null);
	const openImage = useCallback((id: string, at: number) => setImage({ id, at }), []);
	const imageIndex = image ? images.findIndex(entry => entry.id === image.id && entry.at === image.at) : -1;
	const shownImage = images[imageIndex];
	// An image that left the transcript, such as after a rewrite, closes the viewer for good rather than reopening when it returns.
	useEffect(() => {
		if (image && imageIndex < 0) setImage(null);
	}, [image, imageIndex]);
	// A dialog the transcript holds, so the pending prompt's row giving way to the live one leaves it open.
	const [file, setFile] = useState<PromptFile | null>(null);
	const previousItems = useRef<Item[]>([]);
	const replacing = useMemo(() => {
		const id = replacingPrompt(previousItems.current, items);
		previousItems.current = items;
		return id;
	}, [items]);
	const editable = onEdit ? model.editable : null;
	// The text being written; whether its resend runs or failed lives in `resend` alone, keyed to this object.
	const [editing, setEditing] = useState<{
		item: Extract<Item, { kind: "user" }>;
		position: number;
		entryId: string;
		text: string;
		save: NonNullable<TranscriptProps["onEdit"]>;
	} | null>(null);
	const resend = useAction(async (edit: NonNullable<typeof editing>, submitted: string) => {
		await edit.save(edit.entryId, submitted);
		setEditing(current => (current === edit ? null : current));
	}, null);
	const { submitted, error: resendError } = resendOf(editing, resend.state);
	// Reads the blocks through `modelRef`, so a streamed token keeps the callback, and the memoized rows, as they are.
	const beginEditing = useCallback((item: Extract<Item, { kind: "user" }>, entryId: string) => {
		const save = onEdit;
		if (!save) return;
		setEditing(current => current ?? {
			item,
			position: modelRef.current.blocks.findIndex(block => block.kind === "item" && block.item.id === item.id),
			entryId,
			text: item.text,
			save,
		});
	}, [onEdit]);
	const visibleBlocks = useMemo(() => withEditedPrompt(blocks, editing && { ...editing, submitted }), [blocks, editing, submitted]);
	// A long session would lay out every row as it opens, so the transcript mounts its latest blocks and older ones as the
	// reader nears the top, jumps to one, or searches. `from` is the oldest block mounted, kept by view.
	const hash = hashForView(view);
	const [from, setFrom] = useState<{ hash: string; id: string } | null>(null);
	const start = windowStart(visibleBlocks, from?.hash === hash ? from.id : null);
	const windowRef = useRef({ blocks: visibleBlocks, start });
	windowRef.current = { blocks: visibleBlocks, start };
	const mount = useCallback((id: string) => {
		const { blocks: shown, start: first } = windowRef.current;
		const at = blockIndexOf(shown, id);
		if (at >= 0 && at < first) setFrom({ hash, id: blockKey(shown[at]!) });
	}, [hash]);
	const mountAll = useCallback(() => {
		const first = windowRef.current.blocks[0];
		if (first) mount(blockKey(first));
	}, [mount]);
	const ready = laidOut === layoutKey;
	// Watches the first mounted row once the rows lay out, after the scroller placed the reader at the end, so the
	// opening scroll position does not count as reaching the top. The scroller keeps the reader's place when its first
	// row moves down, a frame after rows mount above it, so each batch waits two frames.
	useEffect(() => {
		const top = laneRef.current?.firstElementChild;
		const viewport = top?.closest<HTMLElement>("[data-slot=message-scroller-viewport]");
		if (!ready || start === 0 || !top || !viewport) return;
		const observer = new IntersectionObserver(([entry]) => {
			const { blocks: shown, start: first } = windowRef.current;
			const older = shown[Math.max(0, first - MORE_BLOCKS)];
			if (!entry?.isIntersecting || !older) return;
			observer.disconnect();
			mount(blockKey(older));
		}, { root: viewport, rootMargin: "100% 0px 0px 0px" });
		let frame = requestAnimationFrame(() => (frame = requestAnimationFrame(() => observer.observe(top))));
		return () => {
			cancelAnimationFrame(frame);
			observer.disconnect();
		};
	}, [ready, start, mount]);
	// Item ids repeat across views (a fork keeps its source's history), so the fork's own view must match.
	const here = fork && sameView(fork.op.view, view) ? fork : null;
	const threadHere = threads?.start && sameView(threads.start.op.view, view) ? threads.start : null;
	const revealId = useReveal(view);
	const { scrollToMessage, scrollToEnd } = useMessageScroller();
	useShortcuts({
		scrollToEnd: () => {
			if (!paneFocused) return false;
			scrollToEnd();
		},
	});
	// The command palette opened this view at a match. Scroll once the whole transcript has loaded, a frame after the
	// scroller places it at its end, so that placement does not undo the scroll. The reveal ends when the scroll lands,
	// or at once when the loaded transcript lacks the message; a scroller that has not measured it yet retries on the next render.
	useEffect(() => {
		if (revealId === null || !loaded) return;
		if (!items.some(item => item.id === revealId)) return revealed(view);
		mount(revealId);
		const frame = requestAnimationFrame(() => {
			if (scrollToMessage(revealId, { align: "start" })) revealed(view);
		});
		return () => cancelAnimationFrame(frame);
	}, [revealId, loaded, items, view, scrollToMessage, mount, start]);
	// The model keeps a settled block the same object across streamed tokens, so its row element is reused as is and
	// React skips it without building or comparing its props. Anything else a row reads starts a new cache.
	const rowCache = useRef<RowCache | null>(null);
	const cache = (rowCache.current = rowCacheFor(rowCache.current, [
		forks, replies, editing, submitted, resendError, working, fork, threads, editable, view, replacing, entering, onFork, beginEditing, resend.run, artifacts, shownArtifact,
	]));

	const itemRow = (item: Extract<Block, { kind: "item" }>["item"], settled: boolean): ReactNode => {
		if (item.kind === "notice") {
			return (
				<Row key={item.id} messageId={item.id} settled={settled}>
					<p className={cn("self-center whitespace-pre-line text-center text-xs", NOTICE_TONE[item.level])} data-item="notice">
						{item.text}
					</p>
				</Row>
			);
		}
		const point = forks.get(item.id);
		const edit = editing?.item.id === item.id ? editing : null;
		const threadAt = threads && item.kind === "assistant" && replies.has(item.id) && !item.streaming ? item.entryId : null;
		const forkFailed = here?.phase === "failed" && here.op.itemId === item.id ? here.error : null;
		const threadFailed = threadHere?.phase === "failed" && threadHere.op.itemId === item.id ? threadHere.error : null;
		return (
			<MessageRow
				key={item.id}
				item={item}
				copyable={item.kind === "assistant" ? replies.has(item.id) && !item.streaming : copyText(item).trim() !== ""}
				forkAt={point?.entryId ?? null}
				prefill={point?.prefill ?? false}
				forking={here?.phase === "starting" && here.op.itemId === item.id}
				forkDisabled={fork?.phase === "starting"}
				failed={forkFailed ?? threadFailed}
				threadAt={threadAt}
				threadStarting={threadHere?.phase === "starting" && threadHere.op.itemId === item.id}
				threadDisabled={threads?.start?.phase === "starting"}
				threads={(item.kind === "assistant" && item.entryId !== null && threads?.byReply.get(item.entryId)) || null}
				editAt={!editing && editable?.itemId === item.id ? editable.entryId : null}
				editor={edit ? (
					<PromptEditor
						initial={edit.item.text}
						text={edit.text}
						pending={submitted !== null}
						working={working}
						error={resendError}
						onChange={text => setEditing(current => current ? { ...current, text } : current)}
						onSave={() => resend.run(edit, edit.text.trim())}
						onCancel={() => setEditing(null)}
					/>
				) : undefined}
				browser={BROWSER_AVAILABLE && view.kind === "live" ? view.instanceId : null}
				still={item.id === replacing || !entering}
				settled={settled}
				suggestionSlot={!settled && item.kind === "assistant" ? suggestionSlot : undefined}
				onFork={onFork}
				onThread={threads?.onStart}
				onOpenThread={threads?.onOpen}
				onEditing={beginEditing}
			/>
		);
	};

	const lastBlock = visibleBlocks[visibleBlocks.length - 1];
	const lastIsReply = lastBlock?.kind === "item" && lastBlock.item.kind === "assistant";
	return (
		<OpenImage.Provider value={openImage}>
		<OpenFile.Provider value={setFile}>
		<MountMessage.Provider value={mount}>
			<div className="@container/conversation relative flex min-h-0 flex-1 flex-col">
				<MessageScroller className="@container min-h-0 flex-1">
					<MessageScrollerViewport>
						<MessageScrollerContent
							ref={laneRef}
							className="group/transcript conversation-lane gap-3 p-3"
							aria-relevant="additions text"
							data-transcript
							data-laid-out={laidOut === layoutKey || undefined}
						>
							{visibleBlocks.slice(start).map((block, at) => {
								const settled = start + at < visibleBlocks.length - 1;
								const cached = settled ? cache.rows.get(block) : undefined;
								if (cached !== undefined) return cached;
								const row = block.kind === "activity"
									? <ActivityRow key={block.id} block={block} settled={settled} view={view} artifacts={artifacts} shownArtifact={shownArtifact} />
									: block.kind === "ask"
										? <Row key={block.item.id} messageId={block.item.id} settled={settled}><AskRecordCard record={block.item.ask} /></Row>
										: itemRow(block.item, settled);
								if (settled) cache.rows.set(block, row);
								return row;
							})}
							{suggestionSlot && !lastIsReply && <div ref={suggestionSlot} className="contents" />}
							{loaded && items.length === 0 && !working && !editing && empty}
							{working && !streaming && (
								<Row messageId="thinking" settled={false}>
									<ThinkingIndicator className="self-start" />
								</Row>
							)}
						</MessageScrollerContent>
					</MessageScrollerViewport>
					<FindBar root={laneRef} enabled={paneFocused} label="Find in conversation" className="conversation-lane px-3" onSearch={mountAll} />
					<TurnShortcuts turns={model.outline} />
					<PromptHistory view={view} turns={model.outline} />
					<Tooltip content="Jump to latest" delayDuration={QUICK_TOOLTIP_DELAY} side="top">
						<MessageScrollerButton {...activityControl("transcript.scroll-to-bottom")} />
					</Tooltip>
				</MessageScroller>
			</div>
			{shownImage && (
				<ImageViewer
					src={shownImage.src}
					caption={shownImage.caption}
					index={imageIndex}
					count={images.length}
					previousLabel="Previous image"
					nextLabel="Next image"
					onIndex={next => setImage({ id: images[next]!.id, at: images[next]!.at })}
					onClose={() => setImage(null)}
				/>
			)}
			{file && <AttachedFileDialog file={file} onClose={() => setFile(null)} />}
		</MountMessage.Provider>
		</OpenFile.Provider>
		</OpenImage.Provider>
	);
});
