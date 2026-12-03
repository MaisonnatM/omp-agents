import { useRef } from "react";

/**
 * A live list in the order it had when `epoch` last changed, so a row never moves under the pointer on a live update.
 * Rows still present keep their place, rows that left drop out, and new rows go at the end in the order `items` gives them.
 * A new `epoch`, such as the page opening again or another workspace, takes `items`' own order.
 */
export function useStableOrder<T>(items: readonly T[], keyOf: (item: T) => string, epoch: unknown): readonly T[] {
	const held = useRef<{ epoch: unknown; order: string[] } | null>(null);
	if (!held.current || !Object.is(held.current.epoch, epoch)) {
		held.current = { epoch, order: items.map(keyOf) };
		return items;
	}
	const byKey = new Map(items.map(item => [keyOf(item), item] as const));
	const kept = held.current.order.filter(key => byKey.has(key));
	const known = new Set(kept);
	const fresh = items.filter(item => !known.has(keyOf(item)));
	held.current.order = [...kept, ...fresh.map(keyOf)];
	return [...kept.map(key => byKey.get(key) as T), ...fresh];
}
