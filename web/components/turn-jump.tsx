/** Jumps to a transcript's messages and steps between its turns with ⌃⌥↑ and ⌃⌥↓. */
import { useReducedMotion } from "framer-motion";
import { createContext, memo, type RefObject, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useShortcuts } from "../shortcuts";
import type { OutlineTurn } from "../transcript-view";
import { useMessageScroller } from "./ui/message-scroller";
import { PaneFocused } from "./find-bar";

/** The transcript's own top padding, kept above the message so it does not sit under the viewport's edge fade. */
const SCROLL_GAP = 12;

/** How far below the viewport's top edge a prompt may sit and still count as the turn being read. */
const READING_LINE = 96;

const VIEWPORT = '[data-slot="message-scroller-viewport"]';

/** Gestures that mean the reader scrolls the transcript themselves, which ends a jump's pin. */
const READER_SCROLL = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/** The transcript viewport around `inside`, which sits in the same `MessageScroller`. */
export const viewportOf = (inside: HTMLElement | null): HTMLElement | null =>
	inside?.closest('[data-slot="message-scroller"]')?.querySelector<HTMLElement>(VIEWPORT) ?? null;

export const messageIn = (viewport: HTMLElement, id: string): HTMLElement | null =>
	viewport.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(id)}"]`);

/**
 * Mounts the transcript's rows from message `id` on: a transcript opens with only its latest rows, and mounts older ones
 * as the reader scrolls up or jumps to one. Outside a transcript it does nothing.
 */
export const MountMessage = createContext<(id: string) => void>(() => {});

/**
 * Calls `then` with message `id` in `viewport`. A row the transcript has not mounted yet mounts first, the scroller lands
 * on it at once, which also stops it following the end as the rows mounted with it lay out, and `then` waits two frames,
 * until the scroller has kept the reader's place above the new rows.
 */
export function useMessageJump(): (viewport: HTMLElement, id: string, then: (message: HTMLElement, scroll: boolean) => void) => void {
	const mount = useContext(MountMessage);
	const { scrollToMessage: land } = useMessageScroller();
	return useCallback((viewport, id, then) => {
		const message = messageIn(viewport, id);
		if (message) return then(message, true);
		mount(id);
		requestAnimationFrame(() =>
			requestAnimationFrame(() => {
				const mounted = messageIn(viewport, id);
				if (mounted && land(id, { align: "start", behavior: "auto", scrollMargin: SCROLL_GAP })) then(mounted, false);
			}),
		);
	}, [mount, land]);
}

/** Scrolls `viewport` alone to `message`, since `scrollIntoView` would also scroll the pane's clipped ancestors. */
export function scrollToMessage(viewport: HTMLElement, message: HTMLElement, reduceMotion: boolean): void {
	const top = viewport.scrollTop + message.getBoundingClientRect().top - viewport.getBoundingClientRect().top - SCROLL_GAP;
	viewport.scrollTo({ top, behavior: reduceMotion ? "auto" : "smooth" });
}

/** The turn whose prompt last crossed the reading line. */
function readingTurn(turns: readonly OutlineTurn[], viewport: HTMLElement): string | null {
	const line = viewport.getBoundingClientRect().top + READING_LINE;
	let current: string | null = turns[0]?.id ?? null;
	for (const turn of turns) {
		const message = messageIn(viewport, turn.id);
		if (!message) continue;
		if (message.getBoundingClientRect().top > line) break;
		current = turn.id;
	}
	return current;
}

/**
 * Follows the transcript's scroll and names the turn being read. A jump pins its turn until the reader scrolls, since
 * the last turns can sit below the reading line even at the transcript's end. The listeners follow the turns' ids, not
 * each streamed token: the scroll handler reads the latest `turns`. `jump` keeps its identity, so the memoized lines do.
 */
function useReadingTurn(turns: readonly OutlineTurn[], rail: RefObject<HTMLElement | null>): { current: string | null; jump: (id: string) => void } {
	const [current, setCurrent] = useState<string | null>(null);
	const pinned = useRef<string | null>(null);
	const latest = useRef(turns);
	latest.current = turns;
	const reduceMotion = useReducedMotion() ?? false;
	const reach = useMessageJump();
	const key = useMemo(() => turns.map(turn => turn.id).join("\n"), [turns]);
	useEffect(() => {
		const viewport = viewportOf(rail.current);
		if (!viewport) return;
		let frame = 0;
		const update = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() => setCurrent(pinned.current ?? readingTurn(latest.current, viewport)));
		};
		const unpin = () => {
			pinned.current = null;
		};
		update();
		viewport.addEventListener("scroll", update, { passive: true });
		for (const type of READER_SCROLL) viewport.addEventListener(type, unpin, { passive: true });
		return () => {
			cancelAnimationFrame(frame);
			viewport.removeEventListener("scroll", update);
			for (const type of READER_SCROLL) viewport.removeEventListener(type, unpin);
		};
	}, [key, rail]);
	const jump = useCallback((id: string) => {
		const viewport = viewportOf(rail.current);
		if (!viewport) return;
		reach(viewport, id, (message, scroll) => {
			pinned.current = id;
			setCurrent(id);
			if (scroll) scrollToMessage(viewport, message, reduceMotion);
		});
	}, [rail, reduceMotion, reach]);
	return { current, jump };
}

/**
 * Steps the focused pane's transcript to the previous or next turn's prompt, from the turn being read. It renders only
 * an empty marker, which finds the transcript's viewport.
 */
export const TurnShortcuts = memo(function TurnShortcuts({ turns }: { turns: readonly OutlineTurn[] }) {
	const marker = useRef<HTMLSpanElement>(null);
	const { current, jump } = useReadingTurn(turns, marker);
	const paneFocused = useContext(PaneFocused);
	const at = turns.findIndex(turn => turn.id === current);
	const step = (by: -1 | 1): false | void => {
		const target = turns[at + by];
		if (!paneFocused || !target) return false;
		jump(target.id);
	};
	useShortcuts({ previousTurn: () => step(-1), nextTurn: () => step(1) });
	return <span ref={marker} hidden />;
});
