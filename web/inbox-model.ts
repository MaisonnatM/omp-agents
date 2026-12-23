/**
 * The Inbox: the live sessions that wait on you, the stopped ones that left you a request, the pull requests whose move is yours, and the programs outside the
 * dashboard that are blocked, failed, or done, in the order you answer them, less the ones you marked done or snoozed.
 */
import { isNumber, isObject, isTexts, parseJson } from "../src/json";
import { prKey, type PullRequestSummary, type RepoPullRequests } from "../src/shared/github";
import type { ProgramRecord, ProgramState } from "../src/shared/program-status";
import { agentOn, type MoveId, moveOf, YOUR_MOVES } from "../src/shared/moves";
import { redChecksOf, sharedChecksIn } from "../src/shared/red-on-main";
import { type LeftRequest, type PastSession, type RosterHost, stopOf, worksOn } from "../src/shared/sessions";
import { workspaceName } from "../src/shared/workspaces";
import { type Wait, waitKey, waitOf } from "./attention";
import type { FilterOption } from "./list-filter";
import { groupOf, MOVES } from "./pull-requests-model";

/**
 * One thing waiting on you. A session carries the pull request it asks you about, whose move is **Answer**, so that
 * pull request shows once, in the session's row. `key` names the item and what it waits on, so a new question or
 * another move on the same pull request is a new item. A program names its record and its state, so it shows again
 * once it moves to another one. A `past` item is a session interrupted or stopped while idle that still asks you for
 * something. `since` is when it started waiting, in ms since the epoch.
 */
export type InboxItem =
	| { kind: "session"; key: string; host: RosterHost; wait: Wait; pr: PullRequestSummary | null; since: number }
	| { kind: "past"; key: string; session: PastSession & { request: LeftRequest }; since: number }
	| { kind: "pull-request"; key: string; pr: PullRequestSummary; move: MoveId; since: number }
	| { kind: "program"; key: string; record: ProgramRecord & { state: ProgramWait }; since: number };

/** The states a program reports that the Inbox lists: it waits on you, it failed, or it finished. */
export type ProgramWait = Extract<ProgramState, "blocked" | "error" | "done">;

const isProgramWait = (record: ProgramRecord): record is ProgramRecord & { state: ProgramWait } => record.state === "blocked" || record.state === "error" || record.state === "done";

/**
 * What this browser keeps of the Inbox, each by item key: the items you opened, which lose their unread dot, the ones
 * you marked done, the ones you snoozed, with when each snooze ends, and when each question or bare wait was first
 * seen, which the roster does not carry, all in ms since the epoch. `settled` says when you last marked a session done, by
 * session id, so the request of a turn you handled while the session ran stays out once the session stops.
 */
export interface InboxMarks {
	opened: readonly string[];
	done: readonly string[];
	snoozed: Readonly<Record<string, number>>;
	seen: Readonly<Record<string, number>>;
	settled: Readonly<Record<string, number>>;
}

export const NO_MARKS: InboxMarks = { opened: [], done: [], snoozed: {}, seen: {}, settled: {} };

/** The most sessions `settled` keeps; it forgets the oldest past that. */
const SETTLED_KEPT = 500;

/** The `snoozed` key of session `sessionId`, which holds across its stop, when its item takes another key. */
const SESSION_SNOOZE = "session:";
const sessionSnooze = (sessionId: string): string => `${SESSION_SNOOZE}${sessionId}`;

/** The id of the session `item` is about, live or stopped; `null` for a pull request or a program. */
export const sessionIdOf = (item: InboxItem): string | null => (item.kind === "session" ? item.host.sessionId : item.kind === "past" ? item.session.sessionId : null);

/** The ids of the stopped sessions among `items`. */
export const stoppedSessions = (items: readonly InboxItem[]): ReadonlySet<string> => new Set(items.flatMap(item => (item.kind === "past" ? item.session.sessionId : [])));

/** How long Snooze hides an item. */
export const SNOOZE_MS = 60 * 60 * 1000;

/** What an item waits on: its session's wait, its pull request's move, or its program's state. */
export type InboxStatus = Wait["kind"] | MoveId | ProgramWait;

/** The ranks, lowest first: questions and blocked or failed programs, then your pull requests by move, then bare waits, then finished turns and programs. */
const RANKS: readonly InboxStatus[] = ["ask", "blocked", "error", ...YOUR_MOVES, "input", "turn", "done"];

/** Every status **Filter** offers, in rank order, so the menu lists each one even while no item holds it; a finished program shares the finished turn's `turn`. */
export const EVERY_STATUS: readonly InboxStatus[] = RANKS.filter((key) => key !== "done");

/** What `item` waits on before finished programs fold into `turn`: the key it ranks by. */
function rankKey(item: InboxItem): InboxStatus {
	switch (item.kind) {
		case "session":
			return item.wait.kind;
		case "past":
			return "ask";
		case "pull-request":
			return item.move;
		case "program":
			return item.record.state;
		default: {
			const unhandled: never = item;
			return unhandled;
		}
	}
}

/** What `item` waits on, the value **Status** filters by: a finished program reads as a finished turn, so Finished is one option. */
export function statusKey(item: InboxItem): InboxStatus {
	const key = rankKey(item);
	return key === "done" ? "turn" : key;
}

const WAIT_LABELS: Record<string, string> = { ask: "Asks you", input: "Waiting for you", turn: "Finished", blocked: "Blocked", error: "Failed", done: "Finished" };

/** The word for status `key`: what a session waits on, a pull request's move, or a program's state. */
export const statusName = (key: string): string => WAIT_LABELS[key] ?? MOVES[key as MoveId]?.label ?? key;

/** The status word of `item`'s badge. */
export const statusLabel = (item: InboxItem): string => statusName(statusKey(item));

/** Where a program outside the dashboard lives, as **Workspace or repository** lists it. */
export const PROGRAMS_PLACE = "Other programs";

/** Where `item` lives: its session's Workspace, after its machine's name on a paired machine, its pull request's repository, or {@link PROGRAMS_PLACE} for a program. */
export function placeOf(item: InboxItem): string {
	switch (item.kind) {
		case "session": {
			const workspace = workspaceName((item.host.workspace ?? item.host).cwdDisplay);
			return item.host.machine ? `${item.host.machine.name} · ${workspace}` : workspace;
		}
		case "past":
			return workspaceName((item.session.workspace ?? item.session).cwdDisplay);
		case "pull-request":
			return item.pr.repo;
		case "program":
			return PROGRAMS_PLACE;
		default: {
			const unhandled: never = item;
			return unhandled;
		}
	}
}

const rankOf = (item: InboxItem): number => RANKS.indexOf(rankKey(item));

/** What `host` waits on you for in the Inbox: its {@link Wait}, else its last ended turn, read or not, while it still sits idle on it. */
function inboxWait(host: RosterHost): Wait | null {
	const wait = waitOf(host);
	if (wait) return wait;
	return host.lastTurn && stopOf(host)?.kind === "turn-ended" ? { kind: "turn", turn: host.lastTurn } : null;
}

/**
 * Every item waiting on you among `hosts`, the live sessions, `repos`, the pull request list, and `programs`, the
 * records programs outside the dashboard report: sessions and programs before pull requests, each in rank order, newest
 * first within a rank. A pull request is yours
 * when it sits in **Your move**, as its list shows it, and no live session works on it: that session's own row speaks
 * for it. A finished turn stays once read, until Done or the next turn. A program shows while it is blocked, failed, or
 * done, dated by its last report. `seenAt` says when a question or a bare wait was first seen, which the roster does
 * not carry; a finished turn knows its own time. A session of `past` shows, among the questions, while it holds a request.
 */
export function inboxItems(hosts: RosterHost[], repos: readonly RepoPullRequests[], programs: readonly ProgramRecord[], seenAt: (key: string) => number, past: readonly PastSession[] = []): InboxItem[] {
	const agent = agentOn(hosts);
	const items: InboxItem[] = [];
	const answers: PullRequestSummary[] = [];
	for (const repo of repos) {
		if ("error" in repo) continue;
		const red = redChecksOf(repo.pullRequests);
		for (const pr of repo.pullRequests) {
			const move = moveOf(pr, agent(pr), sharedChecksIn(red, pr));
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
	for (const session of past) {
		const { request } = session;
		if (request) items.push({ kind: "past", key: `past:${session.sessionId}/${request.at}`, session: { ...session, request }, since: request.at });
	}
	for (const record of programs) if (isProgramWait(record)) items.push({ kind: "program", key: `program:${record.id}/${record.state}`, record, since: record.at });
	return items.sort((a, b) => Number(a.kind === "pull-request") - Number(b.kind === "pull-request") || rankOf(a) - rankOf(b) || b.since - a.since);
}

/** `items` less the ones `marks` marks done or, unless `withSnoozed`, snoozes past `now`. */
export const shownItems = (items: readonly InboxItem[], { done, snoozed, settled }: InboxMarks, now: number, withSnoozed = false): InboxItem[] =>
	items.filter(item => {
		if (done.includes(item.key)) return false;
		if (item.kind === "past" && (settled[item.session.sessionId] ?? 0) >= item.since) return false;
		if (withSnoozed) return true;
		if ((snoozed[item.key] ?? 0) > now) return false;
		// A snooze you set while the session ran holds for the request it had then, not for a later one.
		const until = item.kind === "past" ? (snoozed[sessionSnooze(item.session.sessionId)] ?? 0) : 0;
		return !(until > now && until - SNOOZE_MS >= item.since);
	});

/**
 * What the reader keeps open once `last`, the item it showed, left `listed` on its own: a session you just answered stays
 * open, refreshed from `hosts`, so replying does not move you to another item, and takes its row again once it waits once
 * more; a stopped session you resume goes on as its live one, and a live one that stops as its request. `null` for a pull
 * request or a session that ended, which hand over to the next item.
 */
export function stillOpen(last: InboxItem | null, listed: readonly InboxItem[], hosts: readonly RosterHost[]): InboxItem | null {
	if (last?.kind === "past") {
		const { sessionId } = last.session;
		const running = hosts.find(live => live.sessionId === sessionId);
		return listed.find(item => sessionIdOf(item) === sessionId) ?? (running ? { kind: "session", key: last.key, host: running, wait: { kind: "input" }, pr: null, since: last.since } : last);
	}
	if (last?.kind !== "session") return null;
	const id = last.host.instanceId;
	const host = hosts.find(live => live.instanceId === id);
	if (!host) return listed.find(item => item.kind === "past" && item.session.sessionId === last.host.sessionId) ?? null;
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
	const snoozed = Object.fromEntries(Object.entries(marks.snoozed).filter(([key, until]) => until > now && (keys.has(key) || key.startsWith(SESSION_SNOOZE))));
	const seen = Object.fromEntries(Object.entries(marks.seen).filter(([key]) => keys.has(key)));
	const same =
		opened.length === marks.opened.length &&
		done.length === marks.done.length &&
		Object.keys(snoozed).length === Object.keys(marks.snoozed).length &&
		Object.keys(seen).length === Object.keys(marks.seen).length;
	return same ? marks : { opened, done, snoozed, seen, settled: marks.settled };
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

/** `marks` once you mark `item` done at `now`, its session too, so the same request stays out once the session stops. */
export function withItemDone(marks: InboxMarks, item: InboxItem, now: number): InboxMarks {
	const done = withDone(marks, item.key);
	const sessionId = sessionIdOf(item);
	if (sessionId === null) return done;
	const { [sessionId]: _before, ...others } = marks.settled;
	return { ...done, settled: Object.fromEntries([...Object.entries(others), [sessionId, now] as const].slice(-SETTLED_KEPT)) };
}

/** `marks` once you snooze `item` at `now`, its session too, so the snooze holds once the session stops. */
export function withItemSnoozed(marks: InboxMarks, item: InboxItem, now: number): InboxMarks {
	const snoozed = withSnoozed(marks, item.key, now);
	const sessionId = sessionIdOf(item);
	return sessionId === null ? snoozed : withSnoozed(snoozed, sessionSnooze(sessionId), now);
}

/** The `key → ms` entries of a stored record, without the ones that are not numbers. */
const timesOf = (value: unknown): Record<string, number> =>
	Object.fromEntries(isObject(value) ? Object.entries(value).filter((entry): entry is [string, number] => isNumber(entry[1])) : []);

/** What the browser keeps of {@link InboxMarks}, no mark for what is missing or unreadable. */
export function decodeMarks(raw: string | null): InboxMarks {
	const stored = parseJson(raw ?? "null");
	if (!isObject(stored)) return NO_MARKS;
	const { opened, done, snoozed, seen, settled } = stored;
	return { opened: isTexts(opened) ? opened : [], done: isTexts(done) ? done : [], snoozed: timesOf(snoozed), seen: timesOf(seen), settled: timesOf(settled) };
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
