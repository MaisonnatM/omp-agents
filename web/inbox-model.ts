/** The Inbox: the live sessions that wait on you and the pull requests whose move is yours, in the order you answer them, less the ones you marked done or snoozed. */
import { isNumber, isObject, isTexts, parseJson } from "../src/json";
import { prKey, type PullRequestSummary, type RepoPullRequests } from "../src/shared/github";
import { agentOn, type MoveId, moveOf, YOUR_MOVES } from "../src/shared/moves";
import { type RosterHost, stopOf, worksOn } from "../src/shared/sessions";
import { workspaceName } from "../src/shared/workspaces";
import { type Wait, waitKey, waitOf } from "./attention";
import type { FilterOption } from "./list-filter";
import { groupOf, MOVES } from "./pull-requests-model";

/**
 * One thing waiting on you. A session carries the pull request it asks you about, whose move is **Answer**, so that
 * pull request shows once, in the session's row. `key` names the item and what it waits on, so a new question or
 * another move on the same pull request is a new item. `since` is when it started waiting, in ms since the epoch.
 */
export type InboxItem =
	| { kind: "session"; key: string; host: RosterHost; wait: Wait; pr: PullRequestSummary | null; since: number }
	| { kind: "pull-request"; key: string; pr: PullRequestSummary; move: MoveId; since: number };

/**
 * What this browser keeps of the Inbox, each by item key: the items you opened, which lose their unread dot, the ones
 * you marked done, the ones you snoozed, with when each snooze ends, and when each question or bare wait was first
 * seen, which the roster does not carry, all in ms since the epoch.
 */
export interface InboxMarks {
	opened: readonly string[];
	done: readonly string[];
	snoozed: Readonly<Record<string, number>>;
	seen: Readonly<Record<string, number>>;
}

export const NO_MARKS: InboxMarks = { opened: [], done: [], snoozed: {}, seen: {} };

/** How long Snooze hides an item. */
export const SNOOZE_MS = 60 * 60 * 1000;

/** The ranks, lowest first: questions, then your pull requests by move, then bare waits, then finished turns. */
const RANKS: readonly string[] = ["ask", ...YOUR_MOVES, "input", "turn"];

/** Every status **Filter** offers, in rank order, so the menu lists each one even while no item holds it. */
export const EVERY_STATUS = RANKS as readonly (Wait["kind"] | MoveId)[];

/** What `item` waits on: its session's wait, or its pull request's move; the value **Status** filters by. */
export const statusKey = (item: InboxItem): Wait["kind"] | MoveId => (item.kind === "pull-request" ? item.move : item.wait.kind);

const WAIT_LABELS: Record<string, string> = { ask: "Asks you", input: "Waiting for you", turn: "Finished" };

/** The word for status `key`: what a session waits on, or a pull request's move. */
export const statusName = (key: string): string => WAIT_LABELS[key] ?? MOVES[key as MoveId]?.label ?? key;

/** The status word of `item`'s badge. */
export const statusLabel = (item: InboxItem): string => statusName(statusKey(item));

/** Where `item` lives: its session's Workspace, or its pull request's repository. */
export const placeOf = (item: InboxItem): string => (item.kind === "session" ? workspaceName((item.host.workspace ?? item.host).cwdDisplay) : item.pr.repo);

const rankOf = (item: InboxItem): number => RANKS.indexOf(statusKey(item));

/** What `host` waits on you for in the Inbox: its {@link Wait}, else its last ended turn, read or not, while it still sits idle on it. */
function inboxWait(host: RosterHost): Wait | null {
	const wait = waitOf(host);
	if (wait) return wait;
	return host.lastTurn && stopOf(host)?.kind === "turn-ended" ? { kind: "turn", turn: host.lastTurn } : null;
}

/**
 * Every item waiting on you among `hosts`, the live sessions, and `repos`, the pull request list, in rank order, newest
 * first within a rank. A pull request is yours when it sits in **Your move**, as its list shows it, and no live session
 * works on it: that session's own row speaks for it. A finished turn stays
 * once read, until Done or the next turn. `seenAt` says when a question or a bare wait was first seen, which the roster
 * does not carry; a finished turn knows its own time.
 */
export function inboxItems(hosts: RosterHost[], repos: readonly RepoPullRequests[], seenAt: (key: string) => number): InboxItem[] {
	const agent = agentOn(hosts);
	const items: InboxItem[] = [];
	const answers: PullRequestSummary[] = [];
	for (const repo of repos) {
		if ("error" in repo) continue;
		for (const pr of repo.pullRequests) {
			const move = moveOf(pr, agent(pr));
			if (move === "answer") answers.push(pr);
			else if (groupOf(pr, move) === "Your move" && !hosts.some(host => worksOn(host, { kind: "pull-request", pr })))
				items.push({ kind: "pull-request", key: `${prKey(pr)}/${move}`, pr, move, since: pr.updatedAt });
		}
	}
	for (const host of hosts) {
		const wait = inboxWait(host);
		if (!wait) continue;
		const key = `${host.instanceId}/${waitKey(wait)}`;
		const pr = answers.find(answer => worksOn(host, { kind: "pull-request", pr: answer })) ?? null;
		items.push({ kind: "session", key, host, wait, pr, since: wait.kind === "turn" ? wait.turn.at : seenAt(key) });
	}
	return items.sort((a, b) => rankOf(a) - rankOf(b) || b.since - a.since);
}

/** `items` less the ones `marks` marks done or, unless `withSnoozed`, snoozes past `now`. */
export const shownItems = (items: readonly InboxItem[], { done, snoozed }: InboxMarks, now: number, withSnoozed = false): InboxItem[] =>
	items.filter(({ key }) => !done.includes(key) && (withSnoozed || !((snoozed[key] ?? 0) > now)));

/**
 * What the reader keeps open once `last`, the item it showed, left `listed` on its own: a session you just answered stays
 * open, refreshed from `hosts`, so replying does not move you to another item, and takes its row again once it waits once
 * more; `null` for a pull request or a session that ended, which hand over to the next item.
 */
export function stillOpen(last: InboxItem | null, listed: readonly InboxItem[], hosts: readonly RosterHost[]): InboxItem | null {
	if (last?.kind !== "session") return null;
	const id = last.host.instanceId;
	const host = hosts.find(live => live.instanceId === id);
	if (!host) return null;
	return listed.find(item => item.kind === "session" && item.host.instanceId === id) ?? { ...last, host };
}

/** What the Inbox's **Display** shows, as Linear's does: the snoozed items too, and the unread items first. */
export interface InboxDisplay {
	snoozed: boolean;
	unreadFirst: boolean;
}

export const DEFAULT_INBOX_DISPLAY: InboxDisplay = { snoozed: false, unreadFirst: false };

export function decodeInboxDisplay(raw: string | null): InboxDisplay {
	const value = parseJson(raw ?? "");
	return isObject(value) ? { snoozed: value.snoozed === true, unreadFirst: value.unreadFirst === true } : DEFAULT_INBOX_DISPLAY;
}

/** `items` with the unread ones first, each part in its order. */
export const unreadFirst = (items: readonly InboxItem[], marks: InboxMarks): InboxItem[] => [...items.filter(item => isUnread(item, marks)), ...items.filter(item => !isUnread(item, marks))];

/** Whether `item` shows its unread dot: you have not opened it here and, for a finished turn, no look elsewhere read it. */
export const isUnread = (item: InboxItem, { opened }: InboxMarks): boolean =>
	!opened.includes(item.key) && !(item.kind === "session" && item.wait.kind === "turn" && item.host.unread?.at !== item.wait.turn.at);

/** When the first snooze of `marks` ends after `now`, which shows its item again; `null` with none running. */
export const nextWake = ({ snoozed }: InboxMarks, now: number): number | null =>
	Object.values(snoozed).reduce<number | null>((soonest, until) => (until > now && (soonest === null || until < soonest) ? until : soonest), null);

/**
 * `marks` keeping only the keys of `items`, all of them waiting now, and the snoozes running after `now`, the same
 * object when none drops. An item that changed what it waits on drops its key, so it shows again, unread, once it
 * waits once more.
 */
export function keptMarks(marks: InboxMarks, items: readonly InboxItem[], now: number): InboxMarks {
	const keys = new Set(items.map(item => item.key));
	const opened = marks.opened.filter(key => keys.has(key));
	const done = marks.done.filter(key => keys.has(key));
	const snoozed = Object.fromEntries(Object.entries(marks.snoozed).filter(([key, until]) => until > now && keys.has(key)));
	const seen = Object.fromEntries(Object.entries(marks.seen).filter(([key]) => keys.has(key)));
	const same =
		opened.length === marks.opened.length &&
		done.length === marks.done.length &&
		Object.keys(snoozed).length === Object.keys(marks.snoozed).length &&
		Object.keys(seen).length === Object.keys(marks.seen).length;
	return same ? marks : { opened, done, snoozed, seen };
}

/** `marks` once every question and bare wait of `items` it has not seen yet is seen at `now`, the same object when none is new. */
export function withSeen(marks: InboxMarks, items: readonly InboxItem[], now: number): InboxMarks {
	const fresh = items.filter(item => item.kind === "session" && item.wait.kind !== "turn" && marks.seen[item.key] === undefined);
	return fresh.length === 0 ? marks : { ...marks, seen: { ...marks.seen, ...Object.fromEntries(fresh.map(item => [item.key, now])) } };
}

/** `marks` once `key` is opened. */
export const withOpened = (marks: InboxMarks, key: string): InboxMarks => (marks.opened.includes(key) ? marks : { ...marks, opened: [...marks.opened, key] });

/** `marks` once `key` is done. */
export const withDone = (marks: InboxMarks, key: string): InboxMarks => (marks.done.includes(key) ? marks : { ...marks, done: [...marks.done, key] });

/** `marks` once `key` is snoozed from `now` for {@link SNOOZE_MS}. */
export const withSnoozed = (marks: InboxMarks, key: string, now: number): InboxMarks => ({ ...marks, snoozed: { ...marks.snoozed, [key]: now + SNOOZE_MS } });

/** The `key → ms` entries of a stored record, without the ones that are not numbers. */
const timesOf = (value: unknown): Record<string, number> =>
	Object.fromEntries(isObject(value) ? Object.entries(value).filter((entry): entry is [string, number] => isNumber(entry[1])) : []);

/** What the browser keeps of {@link InboxMarks}, no mark for what is missing or unreadable. */
export function decodeMarks(raw: string | null): InboxMarks {
	const stored = parseJson(raw ?? "null");
	if (!isObject(stored)) return NO_MARKS;
	const { opened, done, snoozed, seen } = stored;
	return { opened: isTexts(opened) ? opened : [], done: isTexts(done) ? done : [], snoozed: timesOf(snoozed), seen: timesOf(seen) };
}

export const encodeMarks = (marks: InboxMarks): string => JSON.stringify(marks);

/** Whether an item is unread or read, the values **Read** filters by. */
export type ReadState = "unread" | "read";

/** What the Inbox's **Filter** keeps, a set per field; an empty set keeps every value. */
export interface InboxFilter {
	kinds: ReadonlySet<InboxItem["kind"]>;
	statuses: ReadonlySet<string>;
	places: ReadonlySet<string>;
	reads: ReadonlySet<ReadState>;
}

export const NO_INBOX_FILTER: InboxFilter = { kinds: new Set(), statuses: new Set(), places: new Set(), reads: new Set() };

/** Whether `filter` leaves anything out. */
export const filtersInbox = ({ kinds, statuses, places, reads }: InboxFilter): boolean => kinds.size + statuses.size + places.size + reads.size > 0;

const keeps = <T>(checked: ReadonlySet<T>, value: T): boolean => checked.size === 0 || checked.has(value);

/** The items of `items` that `filter` keeps, in their order; `marks` say which are unread. */
export const filteredInbox = (items: readonly InboxItem[], filter: InboxFilter, marks: InboxMarks): InboxItem[] =>
	items.filter(
		item =>
			keeps(filter.kinds, item.kind) &&
			keeps(filter.statuses, statusKey(item)) &&
			keeps(filter.places, placeOf(item)) &&
			keeps(filter.reads, isUnread(item, marks) ? "unread" : "read"),
	);

/**
 * Every value of a **Filter** field, as Linear lists them: `every` first in its order, even with no item, then any other
 * value an item or `checked` holds, each with how many of `items` hold it.
 */
export function inboxOptions<K extends string>(items: readonly InboxItem[], every: readonly K[], checked: ReadonlySet<K>, keyOf: (item: InboxItem) => K, labelOf: (key: K) => string): FilterOption<K>[] {
	const counts = new Map<K, number>(every.map(key => [key, 0]));
	for (const item of items) {
		const key = keyOf(item);
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	for (const key of checked) if (!counts.has(key)) counts.set(key, 0);
	return [...counts].map(([key, count]) => ({ key, label: labelOf(key), count }));
}
