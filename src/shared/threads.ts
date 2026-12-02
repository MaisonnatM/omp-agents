/**
 * Threads: a thread is a side session started on one settled reply of another session, holding that session's history
 * through the reply. The server keeps each thread's link to its reply and tells every page how much each thread holds.
 */

/** Where thread session `sessionId` branched off: reply entry `anchorEntryId` of session `parentSessionId`. */
export interface ThreadLink {
	sessionId: string;
	parentSessionId: string;
	anchorEntryId: string;
}

/**
 * A thread as the pages show it under its reply. `replies` counts the prompts sent in the thread after the history it
 * copied. `lastActivityAt` is when its conversation last had a message, `null` while its file is not listed yet.
 */
export interface ThreadSummary extends ThreadLink {
	replies: number;
	lastActivityAt: number | null;
}

/** `links` with `link` added, or `links` itself when it already holds that thread. */
export function addThread(links: readonly ThreadLink[], link: ThreadLink): readonly ThreadLink[] {
	return links.some(known => known.sessionId === link.sessionId) ? links : [...links, link];
}
