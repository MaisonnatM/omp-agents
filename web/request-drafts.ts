/**
 * The answer being given to each question a session waits on, shared by every card that shows the question: the one above
 * the composer and the one in the image viewer. A draft lives while a card of its question is on the page.
 */
import { useCallback, useId, useState, useSyncExternalStore } from "react";
import type { AskQuestion, AskReply } from "../src/shared/sessions";

export interface RequestDraft {
	/** The question of an `ask` request it is at, by index. */
	step: number;
	/** The answers to an `ask` request's questions so far, in question order. */
	replies: AskReply[];
	/** The text field shows in place of the rows. */
	typing: boolean;
	/** What the text field holds, `null` until the user edits it. */
	text: string | null;
	/** The row picked last in a request that is no `ask`. */
	picked: number | null;
	/** The answer is on its way, so no card takes another. */
	sent: boolean;
}

export interface RequestDraftHandle {
	draft: RequestDraft;
	/** The draft now, which another card may have changed since this one rendered. */
	read: () => RequestDraft;
	change: (changed: Partial<RequestDraft>) => void;
}

const drafts = new Map<string, RequestDraft>();
const cards = new Map<string, Set<() => void>>();

/** The draft `key` names, or this card's own without one, empty for `questions` until the user answers. The key is fixed for the card's life. */
export function useRequestDraft(key: string | undefined, questions: readonly AskQuestion[]): RequestDraftHandle {
	const own = useId();
	const slot = key ?? own;
	const [empty] = useState<RequestDraft>(() => ({ step: 0, replies: questions.map(({ id }) => ({ id, selected: [], custom: null })), typing: false, text: null, picked: null, sent: false }));
	const read = useCallback(() => drafts.get(slot) ?? empty, [slot, empty]);
	const subscribe = useCallback(
		(onChange: () => void) => {
			const mounted = cards.get(slot) ?? new Set();
			cards.set(slot, mounted.add(onChange));
			return () => {
				mounted.delete(onChange);
				if (mounted.size > 0) return;
				cards.delete(slot);
				drafts.delete(slot);
			};
		},
		[slot],
	);
	const draft = useSyncExternalStore(subscribe, read, read);
	const change = (changed: Partial<RequestDraft>): void => {
		// An answer that fails after its last card left changes nothing.
		const mounted = cards.get(slot);
		if (!mounted) return;
		drafts.set(slot, { ...read(), ...changed });
		for (const onChange of mounted) onChange();
	};
	return { draft, read, change };
}
