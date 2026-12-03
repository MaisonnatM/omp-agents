/** The Inbox: the live sessions that wait on you and the pull requests whose move is yours, in the order you answer them, less the ones you marked done or snoozed. */
import { isNumber, isObject, isTexts, parseJson } from "../src/json";
import { prKey, type PullRequestSummary, type RepoPullRequests } from "../src/shared/github";
import { agentOn, type MoveId, moveOf } from "../src/shared/moves";
import { type RosterHost, worksOn } from "../src/shared/sessions";
import { type Wait, waitOf } from "./attention";
import { groupOf, MOVES } from "./pull-requests-model";

/**
 * One thing waiting on you. A session carries the pull request it asks you about, whose move is **Answer**, so that
 * pull request shows once, in the session's row. `key` names the item and what it waits on, so a new question or
 * another move on the same pull request is a new item. `since` is when it started waiting, in ms since the epoch.
 */
export type InboxItem =
	| { kind: "session"; key: string; host: RosterHost; wait: Wait; pr: PullRequestSummary | null; since: number }
	| { kind: "pull-request"; key: string; pr: PullRequestSummary; move: MoveId; cwd: string; since: number };

/**
 * What this browser keeps of the Inbox, each by item key: the items you opened, which lose their unread dot, the ones
 * you marked done, and the ones you snoozed, with when each snooze ends, in ms since the epoch.
 */
export interface InboxMarks {
	opened: readonly string[];
	done: readonly string[];
	snoozed: Readonly<Record<string, number>>;
}

export const NO_MARKS: InboxMarks = { opened: [], done: [], snoozed: {} };

/** How long Snooze hides an item. */
export const SNOOZE_MS = 60 * 60 * 1000;

const MOVE_IDS = Object.keys(MOVES) as MoveId[];

/** An item's rank, lowest first: questions, then your pull requests by move, then bare waits, then finished turns. */
function rankOf(item: InboxItem): number {
	if (item.kind === "pull-request") return 1 + MOVE_IDS.indexOf(item.move);
	if (item.wait.kind === "ask") return 0;
	return item.wait.kind === "input" ? 100 : 101;
}

function sessionKey(host: RosterHost, wait: Wait): string {
	if (wait.kind === "ask") return `${host.instanceId}/ask/${wait.request.id}`;
	if (wait.kind === "turn") return `${host.instanceId}/turn/${wait.turn.at}`;
	return `${host.instanceId}/input`;
}

/**
 * Every item waiting on you among `hosts`, the live sessions, and `repos`, the pull request list, in rank order, newest
 * first within a rank. A pull request is yours when it sits in **Your move**, as its list shows it. `seenAt` says when
 * a question or a bare wait was first seen, which the roster does not carry; a finished turn knows its own time.
 */
export function inboxItems(hosts: RosterHost[], repos: readonly RepoPullRequests[], seenAt: (key: string) => number): InboxItem[] {
	const agent = agentOn(hosts);
	const items: InboxItem[] = [];
	const answers: PullRequestSummary[] = [];
	for (const repo of repos) {
		const cwd = repo.cwds[0];
		if ("error" in repo || cwd === undefined) continue;
		for (const pr of repo.pullRequests) {
			const move = moveOf(pr, agent(pr));
			if (move === "answer") answers.push(pr);
			else if (groupOf(pr, move) === "Your move") items.push({ kind: "pull-request", key: `${prKey(pr)}/${move}`, pr, move, cwd, since: pr.updatedAt });
		}
	}
	for (const host of hosts) {
		const wait = waitOf(host);
		if (!wait) continue;
		const key = sessionKey(host, wait);
		const pr = answers.find(answer => worksOn(host, { kind: "pull-request", pr: answer })) ?? null;
		items.push({ kind: "session", key, host, wait, pr, since: wait.kind === "turn" ? wait.turn.at : seenAt(key) });
	}
	return items.sort((a, b) => rankOf(a) - rankOf(b) || b.since - a.since);
}

/** `items` less the ones `marks` marks done or snoozes past `now`. */
export const shownItems = (items: readonly InboxItem[], { done, snoozed }: InboxMarks, now: number): InboxItem[] =>
	items.filter(({ key }) => !done.includes(key) && !((snoozed[key] ?? 0) > now));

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
	const same = opened.length === marks.opened.length && done.length === marks.done.length && Object.keys(snoozed).length === Object.keys(marks.snoozed).length;
	return same ? marks : { opened, done, snoozed };
}

/** `marks` once `key` is opened. */
export const withOpened = (marks: InboxMarks, key: string): InboxMarks => (marks.opened.includes(key) ? marks : { ...marks, opened: [...marks.opened, key] });

/** `marks` once `key` is done. */
export const withDone = (marks: InboxMarks, key: string): InboxMarks => (marks.done.includes(key) ? marks : { ...marks, done: [...marks.done, key] });

/** `marks` once `key` is snoozed from `now` for {@link SNOOZE_MS}. */
export const withSnoozed = (marks: InboxMarks, key: string, now: number): InboxMarks => ({ ...marks, snoozed: { ...marks.snoozed, [key]: now + SNOOZE_MS } });

/** What the browser keeps of {@link InboxMarks}, no mark for what is missing or unreadable. */
export function decodeMarks(raw: string | null): InboxMarks {
	const stored = parseJson(raw ?? "null");
	if (!isObject(stored)) return NO_MARKS;
	const { opened, done, snoozed } = stored;
	const until = isObject(snoozed) ? Object.entries(snoozed).filter((entry): entry is [string, number] => isNumber(entry[1])) : [];
	return { opened: isTexts(opened) ? opened : [], done: isTexts(done) ? done : [], snoozed: Object.fromEntries(until) };
}

export const encodeMarks = (marks: InboxMarks): string => JSON.stringify(marks);
