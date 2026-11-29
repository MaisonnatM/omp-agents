/** The order a picker lists its choices in: what was chosen when it opened comes first, and stays there while it is open. */
import { useState } from "react";

/** What was chosen when a list opened, taken once its choices are in and dropped when it closes, so a choice ticked while it is open keeps its place until it reopens. */
export function useChosenOnOpen(open: boolean, chosen: readonly string[] | null): ReadonlySet<string> | null {
	const [pinned, setPinned] = useState<ReadonlySet<string> | null>(null);
	if (!open && pinned !== null) setPinned(null);
	if (open && pinned === null && chosen !== null) setPinned(new Set(chosen));
	return pinned;
}

/** `items` with the `pinned` ones first, each part in its own order. */
export function chosenFirst<T>(items: T[], pinned: ReadonlySet<string> | null, value: (item: T) => string): T[] {
	if (pinned === null || pinned.size === 0) return items;
	return items.toSorted((a, b) => Number(pinned.has(value(b))) - Number(pinned.has(value(a))));
}
