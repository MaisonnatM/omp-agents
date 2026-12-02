/** What the page reads from the server's threads: each reply's threads, and the sessions the sidebar lists under a reply rather than as rows. */
import type { PastSession, RosterHost, View } from "../src/shared/sessions";
import type { ThreadLink, ThreadSummary } from "../src/shared/threads";

/** A thread with the live session that runs it, `null` while none does. */
export interface ShownThread extends ThreadSummary {
	instanceId: string | null;
}

/**
 * `threads` with the live session of each from `hosts`. While no thread starts or stops running, it returns `previous`,
 * so a roster change that leaves the threads as they were renders none of the transcripts.
 */
export function shownThreads(threads: readonly ThreadSummary[], hosts: readonly RosterHost[], previous: readonly ShownThread[] = []): readonly ShownThread[] {
	const shown = threads.map(thread => ({ ...thread, instanceId: hosts.find(host => host.sessionId === thread.sessionId)?.instanceId ?? null }));
	const same = shown.length === previous.length && shown.every((thread, i) => JSON.stringify(thread) === JSON.stringify(previous[i]));
	return same ? previous : shown;
}

/**
 * The threads started on one reply, as its chip shows them: how many, the prompts sent in them all told, when the last
 * of them had a message, `null` while none is listed yet, and the view the chip opens, the newest thread, live while it runs.
 */
export interface ReplyThreads {
	count: number;
	replies: number;
	lastActivityAt: number | null;
	open: View;
}

const viewOf = (thread: ShownThread): View =>
	thread.instanceId === null ? { kind: "past", sessionId: thread.sessionId } : { kind: "live", instanceId: thread.instanceId, agentId: null };

const sameThreads = (a: ReplyThreads, b: ReplyThreads): boolean =>
	a.count === b.count && a.replies === b.replies && a.lastActivityAt === b.lastActivityAt && JSON.stringify(a.open) === JSON.stringify(b.open);

/**
 * The threads of session `parentSessionId` by the entry of the reply each started on. A reply whose threads did not change
 * keeps its object from `previous`, so only the rows whose threads changed render again.
 */
export function threadsByReply(threads: readonly ShownThread[], parentSessionId: string | null, previous: ReadonlyMap<string, ReplyThreads> = new Map()): ReadonlyMap<string, ReplyThreads> {
	const byReply = new Map<string, ReplyThreads>();
	if (parentSessionId === null) return byReply;
	// The server lists the threads in the order they started, so the last one of a reply is its newest.
	for (const thread of threads) {
		if (thread.parentSessionId !== parentSessionId) continue;
		const known = byReply.get(thread.anchorEntryId);
		const last = Math.max(known?.lastActivityAt ?? -Infinity, thread.lastActivityAt ?? -Infinity);
		byReply.set(thread.anchorEntryId, {
			count: (known?.count ?? 0) + 1,
			replies: (known?.replies ?? 0) + thread.replies,
			lastActivityAt: Number.isFinite(last) ? last : null,
			open: viewOf(thread),
		});
	}
	for (const [entryId, entry] of byReply) {
		const kept = previous.get(entryId);
		if (kept && sameThreads(kept, entry)) byReply.set(entryId, kept);
	}
	return byReply;
}

/**
 * `hosts` and `past` without the threads whose parent session they list, since those show under the reply they started
 * on. A thread whose parent session they do not list, ended and gone or in a hidden workspace, stays a row of its own.
 */
export function withoutThreads(hosts: RosterHost[], past: PastSession[], threads: readonly ThreadLink[]): { hosts: RosterHost[]; past: PastSession[] } {
	if (threads.length === 0) return { hosts, past };
	const listed = new Set([...hosts, ...past].map(row => row.sessionId));
	const parentOf = new Map(threads.map(thread => [thread.sessionId, thread.parentSessionId]));
	const own = (row: RosterHost | PastSession): boolean => !listed.has(parentOf.get(row.sessionId) ?? "");
	return { hosts: hosts.filter(own), past: past.filter(own) };
}
