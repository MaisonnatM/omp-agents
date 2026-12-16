/** The suggested next prompts under a reply in the chat. Under the last one, a key in the composer or a click sends or fills them in, alone, several marked together, or all at once; under an earlier one, a click forks the session there. */
import { motion } from "framer-motion";
import { type FocusEventHandler, type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { FluidHoverHighlight } from "@/components/ui/fluid-hover-highlight";
import { useFluidHover, useRegisterFluidHoverItem } from "@/hooks/use-fluid-hover";
import { fontWeights } from "@/lib/font-weight";
import { useIcon } from "@/lib/icon-context";
import { useShape } from "@/lib/shape-context";
import { cn } from "@/lib/utils";
import { shipsWork } from "../../src/shared/transcript";
import { activityControl } from "../activity";
import { modHeld } from "../shortcuts";
import { Kbd } from "./kbd";
import { useCopy } from "../use-copy";
import { Tooltip } from "./ui/tooltip";

const NONE: ReadonlySet<string> = new Set();

/** The prompts a gesture on row `index` sends or fills: the marked ones plus that row, in list order. Several become a Markdown list, so they render as separate rows. */
export function chosenText(prompts: readonly string[], marked: ReadonlySet<string>, index: number | null): string {
	const chosen = prompts.filter((text, i) => i === index || marked.has(text));
	return chosen.length === 1 ? chosen[0] : chosen.map(text => `- ${text}`).join("\n");
}

/** Whether sending `chosen` must wait for a second press: it ships the work while the reply says something is not verified. */
export function confirmFirst(chosen: string, unverified: string | null): boolean {
	return unverified !== null && chosen.split("\n").some(shipsWork);
}

/** What a key does to the list: send or fill the marks plus row `index`, move the highlight to `to`, or clear both. */
export type SuggestionKey =
	| { kind: "send"; index: number | null }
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

/** The list's action for `event`, or null to leave the key to the composer. A digit takes Shift, since some layouts type digits with it. */
export function suggestionKey(event: KeyPress, { open, count, active, marked }: ListState): SuggestionKey | null {
	if (!open || event.altKey || event.metaKey || event.ctrlKey || event.nativeEvent.isComposing) return null;
	const numbered = /^[1-9]$/.test(event.key) ? Number(event.key) - 1 : null;
	if (numbered !== null && numbered < count) return { kind: "send", index: numbered };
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

interface SuggestionRowProps {
	label: string;
	index: number;
	active: boolean;
	marked: boolean;
	/** Its number key shows while it is highlighted or marked; off where no key picks it. */
	numbered: boolean;
	optionId: string;
	registerItem: (index: number, element: HTMLElement | null) => void;
	/** Puts the row, with the marked ones, in the composer, or toggles its mark when `mark`. */
	onPick: (mark: boolean) => void;
}

/**
 * A suggested prompt hanging under the reply, in its own bordered box: an arrow, its text, and its number key, which
 * shows while the row is highlighted or marked. Its tooltip opens only when the text is cut, so it never covers the
 * reply to repeat a prompt that already shows whole. It registers itself with the fluid-hover system in an effect, as
 * `MenuItem` does, since an inline ref callback would re-register every render and keep the hook's measurement pass from
 * ever settling.
 */
function SuggestionRow({ label, index, active, marked, numbered, optionId, registerItem, onPick }: SuggestionRowProps) {
	const CornerIcon = useIcon("corner-down-right");
	const ref = useRef<HTMLDivElement>(null);
	const shape = useShape();
	const [cut, setCut] = useState(false);
	const { copied, copy } = useCopy();
	useRegisterFluidHoverItem(registerItem, index, ref);
	return (
		<div
			{...activityControl("composer-suggestions.pick")}
			ref={ref}
			id={optionId}
			role="option"
			aria-selected={marked}
			onClick={event => onPick(modHeld(event))}
			onContextMenu={event => {
				event.preventDefault();
				void copy(label);
			}}
			className={cn(
				"relative flex min-h-9 cursor-pointer items-center gap-2 border px-3 py-1.5 text-sm transition-colors duration-100",
				shape.bg,
				// Full strength while highlighted or marked; 70% at rest keeps the prompts readable (4.5:1) yet quieter than the reply.
				active || marked ? "border-foreground/20 text-foreground" : "border-border text-foreground/70",
			)}
			style={{ fontVariationSettings: fontWeights.normal }}
		>
			<CornerIcon aria-hidden="true" size={14} className="shrink-0 opacity-60" />
			<Tooltip content={label} forceOpen={cut ? undefined : false}>
				<span onPointerEnter={event => setCut(event.currentTarget.scrollWidth > event.currentTarget.clientWidth)} className="min-w-0 flex-1 truncate">
					{label}
				</span>
			</Tooltip>
			{copied && <span className="shrink-0 text-xs text-muted-foreground">Copied</span>}
			{numbered && (
				<Kbd
					aria-hidden="true"
					size="sm"
					className={cn(
						"transition-opacity duration-100",
						marked ? "bg-foreground text-background shadow-none dark:bg-foreground dark:shadow-none" : "text-current",
						active || marked ? "opacity-100" : "opacity-0",
					)}
				>
					{index + 1}
				</Kbd>
			)}
		</div>
	);
}

interface SuggestionOptions {
	prompts: string[];
	/** The ideas beyond the next steps, listed under a Further heading; a click fills the composer, and no key reaches them. */
	further: string[];
	draft: string;
	/** What the reply says it did not verify; a prompt that ships the work then sends only on a second press. */
	unverified: string | null;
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
 * Suggested prompts, listed in the chat under the reply they end; docs/usage/composer.md describes the keys and clicks.
 * The composer's keys reach the list while its draft is empty. Marks join every send or fill, in list order; Esc, a
 * send, a fill, and a draft clear them. Focus stays in the text field.
 */
export function useSuggestions({ prompts, further, draft, unverified, onSend, onFill }: SuggestionOptions): Suggestions {
	const open = prompts.length > 0 && draft === "";
	const listRef = useRef<HTMLDivElement>(null);
	const listId = useId();
	const hover = useFluidHover(listRef);
	const shape = useShape();
	const { activeIndex, setActiveIndex, handlers, registerItem, remeasure } = hover;
	const [marked, setMarked] = useState<ReadonlySet<string>>(NONE);
	// The text a first press would have sent unverified work with; the same press again sends it.
	const [armed, setArmed] = useState<string | null>(null);

	// New prompts lay out new rows, so measure again; a draft takes the keys back from the list. Keyed by their text, since
	// the caller filters a new array on every render.
	const promptsKey = prompts.join("\n");
	useEffect(() => {
		if (promptsKey !== "") remeasure();
	}, [promptsKey, remeasure]);
	useEffect(() => {
		if (open) return;
		setActiveIndex(null);
		setMarked(NONE);
		setArmed(null);
	}, [open, setActiveIndex]);

	const clear = (): void => {
		setActiveIndex(null);
		setMarked(NONE);
		setArmed(null);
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
	const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
		const action = suggestionKey(event, { open, count: prompts.length, active: activeIndex, marked: prompts.some(text => marked.has(text)) });
		if (!action) return;
		event.preventDefault();
		switch (action.kind) {
			case "send": {
				const chosen = chosenText(prompts, marked, action.index);
				if (chosen !== armed && confirmFirst(chosen, unverified)) {
					setArmed(chosen);
					return setActiveIndex(action.index);
				}
				return take(action.index, onSend);
			}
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

	const furtherList = further.length > 0 && <PromptList prompts={further} label="Further ideas" disabled={false} onPick={onFill} />;
	const list = (prompts.length > 0 || further.length > 0) && (
		<PromptColumns
			further={furtherList}
			suggestions={prompts.length > 0 && (
		<motion.div
			initial={{ opacity: 0 }}
			animate={{ opacity: 1 }}
			transition={{ duration: 0.15 }}
			// A mousedown here keeps the composer's text field focused, so its keys still reach the list and marking never moves focus.
			onMouseDown={event => event.preventDefault()}
			ref={listRef}
			role="listbox"
			id={listId}
			aria-label="Suggested prompts"
			aria-multiselectable="true"
			onMouseEnter={handlers.onMouseEnter}
			onMouseMove={handlers.onMouseMove}
			onMouseLeave={handlers.onMouseLeave}
			// The rows start below the reply's text, never over its last block, and keep a gap between their borders.
			className="relative mt-1 flex flex-col gap-1.5"
		>
			<FluidHoverHighlight hover={hover} className={shape.bg} />
			{prompts.map((text, index) => (
				<SuggestionRow
					key={`${text}-${index}`}
					label={text}
					index={index}
					active={index === activeIndex}
					marked={marked.has(text)}
					numbered
					optionId={`${listId}-${index}`}
					registerItem={registerItem}
					onPick={mark => (mark ? toggleMark(text) : take(index, onFill))}
				/>
			))}
		</motion.div>
			)}
		/>
	);
	return {
		list,
		activeId: activeIndex === null ? undefined : `${listId}-${activeIndex}`,
		onBlur: () => setActiveIndex(null),
		onKeyDown,
	};
}

/**
 * The suggested prompts of a reply a later prompt already answered. A click forks the session at that reply, with the
 * prompt in the fork's composer to edit and send; no key reaches them, since the composer's keys belong to the last reply.
 */
export function PastSuggestions({ prompts, further, disabled, onPick }: { prompts: readonly string[]; further: readonly string[]; disabled: boolean; onPick: (text: string) => void }) {
	return (
		<PromptColumns
			suggestions={prompts.length > 0 && <PromptList prompts={prompts} label="Suggested prompts, each forks from this reply" disabled={disabled} onPick={onPick} />}
			further={further.length > 0 && <PromptList prompts={further} label="Further ideas, each forks from this reply" disabled={disabled} onPick={onPick} />}
		/>
	);
}

/** The suggestions on the left and the further ideas on the right, each under its heading; one list alone takes the full width, without a heading. Narrow panes stack them. */
function PromptColumns({ suggestions, further }: { suggestions: ReactNode; further: ReactNode }) {
	if (!suggestions || !further) return <>{suggestions || further}</>;
	return (
		<div className="@container">
		<div className="grid grid-cols-1 items-start gap-x-3 gap-y-2 @lg:grid-cols-2">
			<div className="min-w-0">
				<p className="mt-1 text-xs text-muted-foreground">Suggestions</p>
				{suggestions}
			</div>
			<div className="min-w-0">
				<p className="mt-1 text-xs text-muted-foreground">Further</p>
				{further}
			</div>
		</div>
		</div>
	);
}

/** Unnumbered prompt rows that no key reaches; a click hands the row's text to `onPick`. */
function PromptList({ prompts, label, disabled, onPick }: { prompts: readonly string[]; label: string; disabled: boolean; onPick: (text: string) => void }) {
	const listRef = useRef<HTMLDivElement>(null);
	const listId = useId();
	const hover = useFluidHover(listRef);
	const shape = useShape();
	return (
		<div
			ref={listRef}
			role="listbox"
			aria-label={label}
			aria-disabled={disabled || undefined}
			onMouseEnter={hover.handlers.onMouseEnter}
			onMouseMove={hover.handlers.onMouseMove}
			onMouseLeave={hover.handlers.onMouseLeave}
			className={cn("relative mt-1 flex flex-col gap-1.5", disabled && "pointer-events-none opacity-60")}
		>
			<FluidHoverHighlight hover={hover} className={shape.bg} />
			{prompts.map((text, index) => (
				<SuggestionRow
					key={`${text}-${index}`}
					label={text}
					index={index}
					active={index === hover.activeIndex}
					marked={false}
					numbered={false}
					optionId={`${listId}-${index}`}
					registerItem={hover.registerItem}
					onPick={() => onPick(text)}
				/>
			))}
		</div>
	);
}
