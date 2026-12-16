/**
 * Chat history, after Kobra's Chat History (https://kobra.systems/components/chat-history): a key, or the command
 * palette's Jump to a prompt, blurs the transcript and gathers every prompt of the session into one column over it,
 * with a filter under it. Prompts in view slide from their place in the transcript into the column; the arrow keys move
 * the highlight, and Enter or a click scrolls the transcript to the prompt and tints its bubble.
 */
import { motion, useReducedMotion } from "framer-motion";
import { type KeyboardEvent, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { View } from "../../src/shared/sessions";
import { Kbd } from "./kbd";
import { useShape } from "@/lib/shape-context";
import { spring } from "@/lib/springs";
import { cn } from "@/lib/utils";
import { activityControl } from "../activity";
import { keyedStore } from "../keyed-store";
import { skillLabel } from "../labels";
import { hashForView } from "../routing";
import { shortcutLabels, useShortcuts } from "../shortcuts";
import type { OutlineTurn } from "../transcript-view";
import { PaneFocused } from "./find-bar";
import { messageIn, scrollToMessage, useMessageJump, viewportOf } from "./transcript-minimap";

/** Whether a view's chat history is open, by the view's hash. */
const opened = keyedStore<boolean>(false);

/** How long a picked prompt's bubble stays tinted. */
const FLASH_MS = 1400;

/** Prompts a session needs before its history opens: one prompt is already the whole transcript. */
const MIN_PROMPTS = 2;

/** Tints a prompt's bubble after a jump, so the eye finds it among the replies. */
function flash(message: HTMLElement): void {
	const bubble = message.querySelector<HTMLElement>('[data-item="user"] > .whitespace-pre-wrap') ?? message;
	bubble.animate(
		[{ boxShadow: "0 0 0 2px var(--focus-ring)", filter: "brightness(0.92)" }, { boxShadow: "0 0 0 2px transparent", filter: "none" }],
		{ duration: FLASH_MS, easing: "ease-out" },
	);
}

/** How far each prompt in view sits below its slot in the column, by id, so it can slide up from there. */
function startOffsets(viewport: HTMLElement, column: HTMLElement): Map<string, number> {
	const offsets = new Map<string, number>();
	const view = viewport.getBoundingClientRect();
	const inView = (rect: DOMRect): boolean => rect.bottom >= view.top && rect.top <= view.bottom;
	for (const slot of column.querySelectorAll<HTMLElement>("[data-prompt-id]")) {
		const id = slot.dataset.promptId!;
		// The row comes first: a row off screen may skip its layout, which measuring the bubble in it would force.
		const row = messageIn(viewport, id);
		if (!row || !inView(row.getBoundingClientRect())) continue;
		const from = row.querySelector<HTMLElement>('[data-item="user"]')?.getBoundingClientRect();
		if (!from || !inView(from)) continue;
		offsets.set(id, from.top - slot.getBoundingClientRect().top);
	}
	return offsets;
}

/**
 * The blurred layer over the transcript with the session's prompts, newest at the bottom beside the composer. Its key
 * opens and closes it in the focused pane once the session has two prompts.
 */
export const PromptHistory = memo(function PromptHistory({ view, turns }: { view: View; turns: readonly OutlineTurn[] }) {
	const hash = hashForView(view);
	const open = opened.use(hash);
	const paneFocused = useContext(PaneFocused);
	useShortcuts({
		promptHistory: () => {
			if (!paneFocused || (!open && turns.length < MIN_PROMPTS)) return false;
			opened.set(hash, !open);
		},
	});
	if (!open) return null;
	return <Panel view={view} turns={turns} />;
});

const optionId = (view: View, turnId: string): string => `prompt-history-${hashForView(view)}-${turnId}`;

function Panel({ view, turns }: { view: View; turns: readonly OutlineTurn[] }) {
	const reduceMotion = useReducedMotion() ?? false;
	const reach = useMessageJump();
	const shape = useShape();
	const column = useRef<HTMLOListElement>(null);
	const input = useRef<HTMLInputElement>(null);
	// Where the focus was when the history opened, which it returns to once the history closes.
	const [returnTo] = useState(() => document.activeElement as HTMLElement | null);
	const [query, setQuery] = useState("");
	const shown = useMemo(() => {
		const words = query.trim().toLowerCase();
		return words === "" ? turns : turns.filter(turn => `${turn.skill ? skillLabel(turn.skill) : ""} ${turn.prompt}`.toLowerCase().includes(words));
	}, [turns, query]);
	// The highlighted prompt, by id, so a new prompt does not move it; the newest while none is or it was filtered out.
	const [highlightId, setHighlightId] = useState<string | null>(null);
	const highlight = Math.max(highlightId === null ? -1 : shown.findIndex(turn => turn.id === highlightId), -1);
	const at = highlight === -1 ? shown.length - 1 : highlight;
	const current = shown[at];
	// The first pass lays the column out unseen; its slots are measured against the transcript before the first paint,
	// and the second pass mounts the prompts where the reader saw them. Prompts that come back after a filter show at once.
	const [offsets, setOffsets] = useState<Map<string, number> | null>(null);
	const [settled, setSettled] = useState(false);
	useLayoutEffect(() => {
		const list = column.current;
		const viewport = viewportOf(list);
		if (list) list.scrollTop = list.scrollHeight;
		setOffsets(list && viewport ? startOffsets(viewport, list) : new Map());
	}, []);
	useEffect(() => {
		if (!offsets) return;
		input.current?.focus({ preventScroll: true });
		setSettled(true);
	}, [offsets]);
	// The keyboard's highlight jumps, so the list follows it at once.
	useEffect(() => {
		if (current) document.getElementById(optionId(view, current.id))?.scrollIntoView({ block: "nearest" });
	}, [current, view]);
	const close = (refocus: boolean): void => {
		opened.set(hashForView(view), false);
		if (refocus) returnTo?.focus({ preventScroll: true });
	};
	// Leaving the transcript, for the trajectory or another view, closes the history rather than keeping it for later.
	useEffect(() => () => opened.set(hashForView(view), false), [view]);
	const pick = (id: string) => {
		const viewport = viewportOf(column.current);
		close(true);
		if (!viewport) return;
		reach(viewport, id, (message, scroll) => {
			if (scroll) scrollToMessage(viewport, message, reduceMotion);
			flash(message);
		});
	};
	const onPanelKeyDown = (event: KeyboardEvent<HTMLElement>) => {
		if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
		event.preventDefault();
		event.stopPropagation();
		close(true);
	};
	const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		if (event.nativeEvent.isComposing) return;
		if (event.key === "ArrowUp" || event.key === "ArrowDown") {
			event.preventDefault();
			const next = shown[Math.min(Math.max(at + (event.key === "ArrowUp" ? -1 : 1), 0), shown.length - 1)];
			if (next) setHighlightId(next.id);
		} else if (event.key === "Enter" && current) {
			event.preventDefault();
			pick(current.id);
		}
	};
	const listId = `prompt-history-${hashForView(view)}`;
	return (
		<motion.div
			role="dialog"
			aria-label="Chat history"
			className="absolute inset-0 z-20 flex flex-col bg-background/40 backdrop-blur-md"
			initial={{ opacity: 0 }}
			animate={{ opacity: 1 }}
			transition={{ duration: reduceMotion ? 0 : 0.18 }}
			onKeyDown={onPanelKeyDown}
			onClick={event => {
				if (event.target === event.currentTarget) close(true);
			}}
		>
			<ol
				ref={column}
				id={listId}
				role="listbox"
				aria-label={`${shown.length} prompts`}
				className="mx-auto flex min-h-0 w-full max-w-conversation flex-1 flex-col gap-3 overflow-y-auto p-3 [scrollbar-width:thin] before:mt-auto before:content-['']"
				onClick={event => {
					if (event.target === event.currentTarget) close(true);
				}}
			>
				{shown.map((turn, index) => {
					const from = offsets?.get(turn.id);
					const highlighted = index === at;
					return (
						<motion.li
							{...activityControl("prompt-history.jump")}
							key={`${turn.id}${offsets ? "" : "-measure"}`}
							id={optionId(view, turn.id)}
							role="option"
							aria-selected={highlighted}
							data-prompt-id={turn.id}
							className={cn("flex max-w-[80%] cursor-pointer flex-col items-end self-end", !offsets && "invisible")}
							initial={!offsets || settled ? false : reduceMotion ? { opacity: 0 } : from !== undefined ? { y: from } : { opacity: 0 }}
							animate={{ opacity: 1, y: 0 }}
							transition={from !== undefined ? spring.moderate : { duration: 0.15 }}
							onPointerMove={() => !highlighted && setHighlightId(turn.id)}
							onClick={() => pick(turn.id)}
						>
							<span
								className={cn(
									"max-w-full px-3.5 py-2 text-left text-[14px] whitespace-pre-wrap break-words",
									shape.bg,
									"bg-[color-mix(in_oklab,var(--accent),var(--background)_45%)] text-accent-foreground",
									highlighted && "ring-2 ring-ring",
									turn.nudge && "text-muted-foreground",
								)}
							>
								<span className="line-clamp-3">
									{turn.skill && <span className="font-medium">{skillLabel(turn.skill)} · </span>}
									{turn.prompt}
								</span>
							</span>
						</motion.li>
					);
				})}
				{shown.length === 0 && <li className="self-center py-6 text-sm text-muted-foreground">No prompt matches.</li>}
			</ol>
			<div className="mx-auto flex w-full max-w-conversation items-center gap-2 px-3 pb-3">
				<input
					ref={input}
					type="text"
					role="combobox"
					aria-label="Filter prompts"
					aria-expanded
					aria-controls={listId}
					aria-activedescendant={current ? optionId(view, current.id) : undefined}
					aria-autocomplete="list"
					placeholder="Filter prompts…"
					value={query}
					onChange={event => {
						setQuery(event.target.value);
						setHighlightId(null);
					}}
					onKeyDown={onInputKeyDown}
					className={cn("h-9 min-w-0 flex-1 border border-border bg-popover px-3 text-sm text-popover-foreground shadow-sm outline-none placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-[color:var(--focus-ring)]", shape.bg)}
				/>
				<span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
					{shortcutLabels("promptHistory").map(key => (
						<Kbd key={key}>{key}</Kbd>
					))}
					to close
				</span>
			</div>
		</motion.div>
	);
}
