/** Summary's conversations as data: threads and top-level comments in one list, the stored filter, and the paging. */
import { isBotAuthor, type PullRequestComment, type PullRequestDetail, type PullRequestEvent, type PullRequestThread } from "../src/shared/github";

interface CommentFilter {
	bots: boolean;
	resolved: boolean;
}

export type ConversationItem =
	| { kind: "thread"; id: string; at: number; thread: PullRequestThread; comments: PullRequestComment[] }
	| { kind: "event"; id: string; at: number; event: PullRequestEvent; comments: PullRequestComment[] };

export function decodeCommentFilter(raw: string | null): CommentFilter {
	try {
		const value = JSON.parse(raw ?? "null");
		if (typeof value?.bots === "boolean" && typeof value?.resolved === "boolean") return { bots: value.bots, resolved: value.resolved };
	} catch {}
	return { bots: false, resolved: false };
}

export function conversationItems(detail: Pick<PullRequestDetail, "threads" | "conversation">): ConversationItem[] {
	return [
		...detail.threads.flatMap((thread): ConversationItem[] => thread.comments.length ? [{ kind: "thread", id: thread.id, at: thread.comments[0]!.at, thread, comments: thread.comments }] : []),
		...detail.conversation.filter(event => event.body.trim() || event.review).map((event, index): ConversationItem => ({ kind: "event", id: event.url ?? `event:${index}`, at: event.at, event, comments: [event] })),
	].toSorted((a, b) => b.at - a.at);
}

export function filterConversations(items: ConversationItem[], filter: CommentFilter): ConversationItem[] {
	return items.filter(item => {
		const finished = item.kind === "thread" ? item.thread.resolved || item.thread.dismissed : item.event.review === "dismissed";
		if (!filter.resolved && finished) return false;
		return filter.bots || item.comments.some(comment => !isBotAuthor(comment.author));
	});
}

export function pageConversations(items: ConversationItem[], count: number, order: "newest" | "oldest"): { visible: ConversationItem[]; hidden: number } {
	const recent = items.slice(0, count);
	return { visible: order === "oldest" ? recent.toReversed() : recent, hidden: Math.max(0, items.length - recent.length) };
}

/** Where a conversation sorts in the Comments tab: an open review thread, then a top-level comment or review, then a resolved or dismissed one. */
const openness = (item: ConversationItem): number => (item.kind === "thread" ? (item.thread.resolved || item.thread.dismissed ? 2 : 0) : item.event.review === "dismissed" ? 2 : 1);

/** `items` with the open review threads first, then the conversation's comments, then the resolved or dismissed, each group in its given order. */
export const openFirst = (items: ConversationItem[]): ConversationItem[] => items.toSorted((a, b) => openness(a) - openness(b));

/** The `count` newest conversations `filter` keeps, newest first, with how many older ones it kept and how many it hid. */
export function latestConversations(detail: Pick<PullRequestDetail, "threads" | "conversation">, filter: CommentFilter, count: number): { visible: ConversationItem[]; older: number; filtered: number } {
	const all = conversationItems(detail);
	const kept = filterConversations(all, filter);
	const { visible, hidden } = pageConversations(kept, count, "newest");
	return { visible, older: hidden, filtered: all.length - kept.length };
}
