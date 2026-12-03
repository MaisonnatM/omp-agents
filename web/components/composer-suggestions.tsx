/** The suggested next prompts above the composer, which a key or click sends or fills in, alone, several marked together, or all at once. */
import { AnimatePresence, motion } from "framer-motion";
import { type ComponentProps, type FocusEventHandler, type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { FluidHoverHighlight } from "@/components/ui/fluid-hover-highlight";
import { useFluidHover, useRegisterFluidHoverItem } from "@/hooks/use-fluid-hover";
import { useIsTouch } from "@/hooks/use-is-touch";
import { useRegionHeight } from "@/hooks/use-region-height";
import { fontWeights } from "@/lib/font-weight";
import { useIcon } from "@/lib/icon-context";
import { useShape } from "@/lib/shape-context";
import { useSize } from "@/lib/size-context";
import { spring } from "@/lib/springs";
import { cn } from "@/lib/utils";
import { activityControl } from "../activity";
import { chordLabel, IS_MAC, modHeld } from "../shortcuts";
import { Kbd } from "./kbd";
import { QUICK_TOOLTIP_DELAY, Tooltip } from "@/components/ui/tooltip";

const NONE: ReadonlySet<string> = new Set();
const SEND_KEY = chordLabel({ key: "Enter" });
const EDIT_KEY = chordLabel({ key: "Tab" });
const MARK_KEY = IS_MAC ? "⌘" : "Ctrl";

/** The prompts a gesture on row `index` sends or fills: the marked ones plus that row, in list order. Several become a Markdown list, so they render as separate rows. */
export function chosenText(prompts: readonly string[], marked: ReadonlySet<string>, index: number | null): string {
	const chosen = prompts.filter((text, i) => i === index || marked.has(text));
	return chosen.length === 1 ? chosen[0] : chosen.map(text => `- ${text}`).join("\n");
}

/** What a key does to the list: send or fill the marks plus row `index`, send every row, move the highlight to `to`, or clear both. */
export type SuggestionKey =
	| { kind: "send"; index: number | null }
	| { kind: "send-all" }
	| { kind: "fill"; index: number | null }
	| { kind: "move"; to: number | null }
	| { kind: "clear" };

type KeyPress = Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey"> & { nativeEvent: { isComposing: boolean } };

interface ListState {
	open: boolean;
	count: number;
	/** The highlighted row. */
	active: number | null;
	/** Whether any listed prompt is marked. */
	marked: boolean;
}

/**
 * The list's action for `event`, or null to leave the key to the composer. A digit takes Shift, since some layouts type
 * digits with it; 0 sends every row once there are two.
 */
export function suggestionKey(event: KeyPress, { open, count, active, marked }: ListState): SuggestionKey | null {
	if (!open || event.altKey || event.metaKey || event.ctrlKey || event.nativeEvent.isComposing) return null;
	const numbered = /^[1-9]$/.test(event.key) ? Number(event.key) - 1 : null;
	if (numbered !== null && numbered < count) return { kind: "send", index: numbered };
	if (event.key === "0" && count > 1) return { kind: "send-all" };
	if (event.shiftKey) return null;
	if (event.key === "ArrowDown") return { kind: "move", to: active === null ? 0 : Math.min(active + 1, count - 1) };
	if (event.key === "ArrowUp") return active === null ? null : { kind: "move", to: active === 0 ? null : active - 1 };
	if (active === null && !marked) return null;
	switch (event.key) {
		case "Enter":
			return { kind: "send", index: active };
		case "Tab":
			return { kind: "fill", index: active };
		case "Escape":
			return { kind: "clear" };
		default:
			return null;
	}
}

interface RowProps extends ComponentProps<"div"> {
	/** The key that sends the row. */
	sendKey: number;
	marked: boolean;
	label: string;
	/** Whether `children`, laid over the row's right end, show; the label then fades out under them. */
	covered?: boolean;
}

/**
 * A row's look, shared by the prompts and the hint under them: its key, its text, then `children` laid over the text's
 * right end, so the text runs the row's full width and only fades under them while they show.
 */
function Row({ sendKey, marked, label, covered = false, className, children, ...props }: RowProps) {
	const compactStep = useSize().variant === "compact";
	const overlayRef = useRef<HTMLSpanElement>(null);
	const [overlayWidth, setOverlayWidth] = useState(0);
	useEffect(() => {
		const overlay = overlayRef.current;
		if (!overlay) return;
		const observer = new ResizeObserver(() => setOverlayWidth(overlay.offsetWidth));
		observer.observe(overlay);
		return () => observer.disconnect();
	}, []);
	// ui-slop-ignore: a mask that fades the chips under the overlay.
	const fade = covered && overlayWidth > 0 ? `linear-gradient(to left, transparent ${overlayWidth}px, black ${overlayWidth + 24}px)` : undefined;
	return (
		<div
			{...props}
			className={cn(
				"relative flex cursor-pointer items-center gap-2",
				// Text size mirrors the composer's text field: the rows read as prompt candidates, not metadata.
				compactStep ? "h-7 px-2 text-[13px]" : "h-8 px-2.5 text-[14px]",
				"transition-colors duration-80",
				className,
			)}
			style={{ fontVariationSettings: fontWeights.normal }}
		>
			{/* The key that sends this row; filled while the row is marked. */}
			<Kbd
				aria-hidden="true"
				size={compactStep ? "sm" : "md"}
				className={cn("transition-colors duration-80", marked ? "bg-foreground text-background shadow-none dark:bg-foreground dark:shadow-none" : "text-current")}
			>
				{sendKey}
			</Kbd>
			{/* py-1/-my-1 keeps truncate's overflow:hidden from clipping ascenders/descenders outside the trimmed box. */}
			<span className="min-w-0 flex-1 truncate [text-box:trim-both_cap_alphabetic] py-1 -my-1" style={{ maskImage: fade }}>
				{label}
			</span>
			{children && (
				<span ref={overlayRef} className={cn("absolute inset-y-0 right-0 flex items-center gap-2", compactStep ? "pr-2" : "pr-2.5")}>
					{children}
				</span>
			)}
		</div>
	);
}

interface SuggestionRowProps {
	label: string;
	index: number;
	active: boolean;
	marked: boolean;
	optionId: string;
	registerItem: (index: number, element: HTMLElement | null) => void;
	/** Takes the row, or toggles its mark when `mark`. */
	onPick: (mark: boolean) => void;
	/** Puts the row, with the marked ones, in the composer to edit first. */
	onEdit: () => void;
}

/**
 * A suggested prompt in the listbox under the action bar. It registers itself with the fluid-hover system in an effect,
 * as `MenuItem` does, since an inline ref callback would re-register every render and keep the hook's measurement pass
 * from ever settling.
 */
function SuggestionRow({ label, index, active, marked, optionId, registerItem, onPick, onEdit }: SuggestionRowProps) {
	const PencilIcon = useIcon("pencil");
	const isTouch = useIsTouch();
	const ref = useRef<HTMLDivElement>(null);

	useRegisterFluidHoverItem(registerItem, index, ref);

	return (
		<Row
			{...activityControl("composer-suggestions.pick")}
			ref={ref}
			id={optionId}
			role="option"
			aria-selected={marked}
			onClick={event => onPick(modHeld(event))}
			sendKey={index + 1}
			marked={marked}
			label={label}
			className={active || marked ? "text-foreground" : "text-muted-foreground"}
			covered={active || isTouch}
		>
			{/* On the highlighted row: the keys that send, edit, or mark it, then the edit button. */}
			<span
				aria-hidden="true"
				className={cn(
					"flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground transition-opacity duration-80",
					active ? "opacity-100" : "opacity-0",
				)}
			>
				<Kbd size="sm">{SEND_KEY}</Kbd> send
				<Kbd size="sm">{EDIT_KEY}</Kbd> edit
				<Kbd size="sm">{MARK_KEY}</Kbd>click mark
			</span>
			<Tooltip content="Edit before sending" shortcut={[EDIT_KEY]} delayDuration={QUICK_TOOLTIP_DELAY}>
			<button
				{...activityControl("composer-suggestions.edit")}
				type="button"
				aria-label={`Edit: ${label}`}
				onMouseDown={event => event.preventDefault()}
				onClick={event => {
					event.stopPropagation();
					onEdit();
				}}
				className={cn(
					"flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-hover hover:text-foreground",
					"cursor-pointer outline-none transition-opacity duration-80",
					isTouch || active ? "opacity-100" : "opacity-0",
				)}
			>
				<PencilIcon size={13} className="icon-shapes:stroke-[2.5]" />
			</button>
			</Tooltip>
		</Row>
	);
}

interface SuggestionOptions {
	prompts: string[];
	draft: string;
	/** Sends `text` as the composer's draft would go. */
	onSend: (text: string) => void;
	/** Puts `text` in the composer to edit first. */
	onFill: (text: string) => void;
}

interface Suggestions {
	/** The list under the composer's action bar; nothing while there are no prompts. */
	list: ReactNode;
	/** The text field's `aria-activedescendant` while a row is highlighted. */
	activeId: string | undefined;
	/** Drops the highlight when the text field loses focus. */
	onBlur: FocusEventHandler<HTMLDivElement>;
	/** The composer's keys for the list; call it for a key no shortcut took. */
	onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
}

/**
 * Suggested prompts, listed under the composer's action bar while the draft is empty; docs/usage/composer.md describes the
 * keys and clicks. Marks join every send or fill, in list order; Esc, a send, a fill, and the list closing clear them.
 * Focus stays in the text field.
 */
export function useSuggestions({ prompts, draft, onSend, onFill }: SuggestionOptions): Suggestions {
	const open = prompts.length > 0 && draft === "";
	const listRef = useRef<HTMLDivElement>(null);
	const listId = useId();
	const [regionRef, regionHeight] = useRegionHeight();
	const hover = useFluidHover(listRef);
	const shape = useShape();
	const { activeIndex, setActiveIndex, handlers, registerItem, remeasure } = hover;
	const [marked, setMarked] = useState<ReadonlySet<string>>(NONE);

	// Rows stay registered while the list is closed, so their rects are from a hidden layout: measure again on open.
	useEffect(() => {
		if (open) remeasure();
		else {
			setActiveIndex(null);
			setMarked(NONE);
		}
	}, [open, remeasure, setActiveIndex]);

	const clear = (): void => {
		setActiveIndex(null);
		setMarked(NONE);
	};
	const toggleMark = (text: string): void =>
		setMarked(current => {
			const next = new Set(current);
			if (!next.delete(text)) next.add(text);
			return next;
		});
	const take = (index: number | null, deliver: (text: string) => void): void => {
		clear();
		deliver(chosenText(prompts, marked, index));
	};
	const sendAll = (): void => {
		clear();
		onSend(chosenText(prompts, new Set(prompts), null));
	};
	const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
		const action = suggestionKey(event, { open, count: prompts.length, active: activeIndex, marked: prompts.some(text => marked.has(text)) });
		if (!action) return;
		event.preventDefault();
		switch (action.kind) {
			case "send":
				return take(action.index, onSend);
			case "send-all":
				return sendAll();
			case "fill":
				return take(action.index, onFill);
			case "move":
				return setActiveIndex(action.to);
			case "clear":
				return clear();
			default: {
				const never: never = action;
				return never;
			}
		}
	};

	const list = prompts.length > 0 && (
		<AnimatePresence initial={false}>
			{open && (
				<motion.div
					key="suggestions"
					initial={{ height: 0, opacity: 0 }}
					animate={{ height: regionHeight ?? 0, opacity: 1 }}
					// Height-only exit: the region clips shut bottom-up under overflow-hidden, so the divider holds its place until the space closes.
					exit={{ height: 0 }}
					transition={{ ...spring.moderate, bounce: 0 }}
					// -mx-2 cancels the composer's padding so the divider runs its full width. -mt-1 cancels the composer's gap above
					// this region and the measured wrapper's mt-2 restores it inside the collapsible area, so the gap animates with the height.
					className="-mx-2 -mt-1 overflow-hidden"
				>
					<div ref={regionRef} className="mt-2 border-t border-border/60 px-1.5 pt-1.5">
						<div
							ref={listRef}
							role="listbox"
							id={listId}
							aria-label="Suggested prompts"
							aria-multiselectable="true"
							onMouseEnter={handlers.onMouseEnter}
							onMouseMove={handlers.onMouseMove}
							onMouseLeave={handlers.onMouseLeave}
							onClick={handlers.onClick}
							className="relative flex flex-col"
						>
							<FluidHoverHighlight hover={hover} className={shape.bg} />
							{prompts.map((text, index) => (
								<SuggestionRow
									key={`${text}-${index}`}
									label={text}
									index={index}
									active={index === activeIndex}
									marked={marked.has(text)}
									optionId={`${listId}-${index}`}
									registerItem={registerItem}
									// The composer's frame keeps the text field focused on a mousedown here, so marking never moves focus.
									onPick={mark => (mark ? toggleMark(text) : take(index, onSend))}
									onEdit={() => take(index, onFill)}
								/>
							))}
						</div>
						{/* 0's row, which sends every prompt. It stays out of the listbox and the fluid hover: it is a hint, not an
						option, and the hover's gap click would send the nearest prompt instead. */}
						{prompts.length > 1 && (
							<Row
								{...activityControl("composer-suggestions.send-all")}
								aria-hidden="true"
								onClick={sendAll}
								sendKey={0}
								marked={false}
								label="All of them"
								className="text-muted-foreground hover:text-foreground"
							/>
						)}
					</div>
				</motion.div>
			)}
		</AnimatePresence>
	);
	return {
		list,
		activeId: activeIndex === null ? undefined : `${listId}-${activeIndex}`,
		onBlur: () => setActiveIndex(null),
		onKeyDown,
	};
}
