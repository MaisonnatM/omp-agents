import { fromPartial } from "@total-typescript/shoehorn";
import { describe, expect, test } from "bun:test";
import type { LinkedPullRequest, PullRequestSummary, RepoPullRequests } from "../src/shared/github";
import type { HostStatus, RosterHost, UnreadTurn, UserRequest } from "../src/shared/sessions";
import { decodeMarks, encodeMarks, filteredInbox, type InboxItem, inboxItems, inboxOptions, isUnread, keptMarks, NO_INBOX_FILTER, NO_MARKS, nextWake, SNOOZE_MS, shownItems, statusKey, statusName, stillOpen, withDone, withSeen, withSnoozed } from "./inbox-model";

const host = (
	instanceId: string,
	status: HostStatus,
	{ unread = null, lastTurn = unread, requests = [], pullRequests = [] }: { unread?: UnreadTurn | null; lastTurn?: UnreadTurn | null; requests?: UserRequest[]; pullRequests?: LinkedPullRequest[] } = {},
) => fromPartial<RosterHost>({ instanceId, sessionId: `s-${instanceId}`, sessionName: instanceId, cwdDisplay: "~/code/webapp", status, unread, lastTurn, requests, pullRequests, agents: [], turnWaits: false, scheduledCheck: null });
const ask = (id: string): UserRequest => ({ id, title: `Question ${id}`, deadline: null, kind: "select", options: [], checkboxes: 0, checked: [] });
const pr = (number: number, fields: Partial<PullRequestSummary> = {}): PullRequestSummary =>
	fromPartial<PullRequestSummary>({ owner: "acme", repo: "webapp", number, title: `PR ${number}`, role: "author", state: "open", review: "review-required", checks: "passing", conflicts: false, unresolved: { count: 0, exact: true, bots: 0 }, updatedAt: number, ...fields });
const repos = (...pullRequests: PullRequestSummary[]): RepoPullRequests[] => [{ owner: "acme", repo: "webapp", cwds: ["/code/webapp"], pullRequests }];
const seen = (at: Record<string, number>) => (key: string) => at[key] ?? 0;
const names = (items: InboxItem[]): string[] => items.map(item => (item.kind === "session" ? item.host.instanceId : `#${item.pr.number}`));

describe("Inbox filter", () => {
	const items: InboxItem[] = [
		{ kind: "pull-request", key: "a", pr: pr(1, { repo: "webapp" }), move: "review", since: 0 },
		{ kind: "pull-request", key: "b", pr: pr(2, { repo: "api" }), move: "merge", since: 0 },
		{ kind: "pull-request", key: "c", pr: pr(3, { repo: "webapp" }), move: "review", since: 0 },
	];

	test("keeps the items holding any checked value of every field, and all of them with nothing checked", () => {
		expect(names(filteredInbox(items, NO_INBOX_FILTER, NO_MARKS))).toEqual(["#1", "#2", "#3"]);
		expect(names(filteredInbox(items, { ...NO_INBOX_FILTER, statuses: new Set(["review", "merge"]), places: new Set(["webapp"]) }, NO_MARKS))).toEqual(["#1", "#3"]);
		expect(names(filteredInbox(items, { ...NO_INBOX_FILTER, kinds: new Set(["session"]) }, NO_MARKS))).toEqual([]);
		expect(names(filteredInbox(items, { ...NO_INBOX_FILTER, reads: new Set(["read"]) }, { ...NO_MARKS, opened: ["b"] }))).toEqual(["#2"]);
	});

	test("lists every value given, even with no item, then the others items or checks hold, with counts", () => {
		expect(inboxOptions(items, ["merge", "fix-ci"], new Set(["answer"]), statusKey, statusName)).toEqual([
			{ key: "merge", label: "Merge", count: 1 },
			{ key: "fix-ci", label: "Fix CI", count: 0 },
			{ key: "review", label: "Review", count: 2 },
			{ key: "answer", label: "Answer", count: 0 },
		]);
	});
});

describe("inboxItems", () => {
	test("puts questions first, then your pull requests by move, then bare waits, then finished turns, newest first within each", () => {
		const hosts = [
			host("turn", "idle", { unread: { at: 60, reply: "Done." } }),
			host("input", "needs-input"),
			host("old-ask", "needs-input", { requests: [ask("r1")] }),
			host("new-ask", "needs-input", { requests: [ask("r2")] }),
			host("works", "working"),
		];
		const list = repos(
			pr(40, { conflicts: true }),
			pr(30, { checks: "failing" }),
			pr(25, { review: "none" }),
			pr(10, { role: "reviewer" }),
			pr(20, { role: "reviewer" }),
			pr(50),
		);
		const items = inboxItems(hosts, list, seen({ "old-ask/ask/r1": 1, "new-ask/ask/r2": 2, "input/input": 3 }));
		expect(names(items)).toEqual(["new-ask", "old-ask", "#20", "#10", "#25", "#30", "#40", "input", "turn"]);
		expect(items.map(item => item.kind === "pull-request" && item.move).filter(Boolean)).toEqual(["review", "review", "merge", "fix-ci", "rebase"]);
	});

	test("folds a pull request whose session asks about it into that session's row, so it shows once", () => {
		const link = fromPartial<LinkedPullRequest>({ owner: "acme", repo: "webapp", number: 7 });
		const items = inboxItems([host("asks", "needs-input", { requests: [ask("r1")], pullRequests: [link] })], repos(pr(7)), seen({}));
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({ kind: "session", pr: { number: 7 } });
	});

	test("leaves out a pull request a live session works on, whatever that session does", () => {
		const link = fromPartial<LinkedPullRequest>({ owner: "acme", repo: "webapp", number: 7 });
		expect(names(inboxItems([host("works", "working", { pullRequests: [link] })], repos(pr(7, { checks: "failing" }), pr(8, { checks: "failing" })), seen({})))).toEqual(["#8"]);
	});

	test("keeps open a session you answered, refreshed, takes its row once it waits again, and lets go once it ends or for a pull request", () => {
		const [asked] = inboxItems([host("a", "needs-input", { requests: [ask("r1")] })], [], seen({})) as [InboxItem];
		const working = host("a", "working");
		expect(stillOpen(asked, [], [working])).toMatchObject({ key: asked.key, host: { status: "working" } });
		const again = inboxItems([host("a", "needs-input", { requests: [ask("r2")] })], [], seen({}));
		expect(stillOpen(asked, again, [working])).toBe(again[0]);
		expect(stillOpen(asked, [], [])).toBeNull();
		expect(stillOpen({ kind: "pull-request", key: "p", pr: pr(1), move: "review", since: 0 }, [], [working])).toBeNull();
	});

	test("keeps a finished turn read elsewhere as Finished, without its dot, until Done, and shows the next turn's end again", () => {
		const turn = { at: 60, reply: "Done." };
		const read = inboxItems([host("done", "idle", { lastTurn: turn })], [], seen({}));
		const [item] = read as [InboxItem];
		expect(item).toMatchObject({ kind: "session", key: "done/turn/60", wait: { kind: "turn", turn }, since: 60 });
		expect(isUnread(item, NO_MARKS)).toBe(false);
		expect(isUnread(inboxItems([host("done", "idle", { unread: turn })], [], seen({}))[0] as InboxItem, NO_MARKS)).toBe(true);
		const marks = withDone(NO_MARKS, item.key);
		expect(shownItems(read, keptMarks(marks, read, 0), 0)).toEqual([]);
		expect(inboxItems([host("done", "working", { lastTurn: turn })], [], seen({}))).toEqual([]);
		const next = inboxItems([host("done", "idle", { lastTurn: { at: 90, reply: "Again." } })], [], seen({}));
		expect(shownItems(next, marks, 0)).toEqual(next);
	});
});

describe("marks", () => {
	const items = inboxItems([host("asks", "needs-input", { requests: [ask("r1")] })], repos(pr(1, { role: "reviewer" })), seen({}));
	const [question, review] = items as [InboxItem, InboxItem];

	test("a snooze hides its item for an hour, then it shows again", () => {
		const marks = withSnoozed(NO_MARKS, review.key, 0);
		expect(shownItems(items, marks, SNOOZE_MS - 1)).toEqual([question]);
		expect(nextWake(marks, 0)).toBe(SNOOZE_MS);
		expect(shownItems(items, marks, SNOOZE_MS)).toEqual(items);
	});

	test("done hides an item until it waits on something else, as a new question", () => {
		const marks = withDone(NO_MARKS, question.key);
		expect(shownItems(items, marks, 0)).toEqual([review]);
		const next = inboxItems([host("asks", "needs-input", { requests: [ask("r2")] })], [], seen({}));
		expect(shownItems(next, marks, 0)).toEqual(next);
		expect(keptMarks(marks, next, 0)).toEqual(NO_MARKS);
		expect(keptMarks(marks, items, 0)).toBe(marks);
	});

	test("a question keeps the time it was first seen until it stops waiting", () => {
		const marks = withSeen(NO_MARKS, items, 5);
		expect(marks.seen).toEqual({ [question.key]: 5 });
		expect(withSeen(marks, items, 9)).toBe(marks);
		expect(inboxItems([host("asks", "needs-input", { requests: [ask("r1")] })], [], key => marks.seen[key] ?? 9)[0]?.since).toBe(5);
		expect(keptMarks(marks, [review], 0).seen).toEqual({});
	});

	test("marks survive the browser's storage, and anything unreadable reads as none", () => {
		const marks = withSeen(withSnoozed(withDone(NO_MARKS, question.key), review.key, 5), items, 3);
		expect(decodeMarks(encodeMarks(marks))).toEqual(marks);
		expect(decodeMarks("not json")).toEqual(NO_MARKS);
		expect(decodeMarks(JSON.stringify({ done: [1], snoozed: { a: "soon" }, seen: { b: null } }))).toEqual(NO_MARKS);
	});
});
