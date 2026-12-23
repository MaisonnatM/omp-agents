import { fromPartial } from "@total-typescript/shoehorn";
import { describe, expect, test } from "bun:test";
import type { LinkedPullRequest, PullRequestSummary, RepoPullRequests } from "../src/shared/github";
import type { ProgramRecord, ProgramState } from "../src/shared/program-status";
import type { HostStatus, PastSession, RosterHost, UnreadTurn, UserRequest } from "../src/shared/sessions";
import { decodeMarks, encodeMarks, filteredInbox, type InboxItem, inboxItems, inboxOptions, isUnread, keptMarks, NO_INBOX_FILTER, NO_MARKS, nextWake, placeOf, PROGRAMS_PLACE, SNOOZE_MS, shownItems, statusKey, statusName, stillOpen, stoppedSessions, withDone, withItemDone, withItemSnoozed, withSeen, withSnoozed } from "./inbox-model";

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
const names = (items: InboxItem[]): string[] => items.map(item => (item.kind === "session" ? item.host.instanceId : item.kind === "past" ? item.session.sessionId : item.kind === "program" ? item.record.id : `#${item.pr.number}`));
const record = (id: string, state: ProgramState, at: number, fields: Partial<ProgramRecord> = {}): ProgramRecord => ({ id, state, app: null, at, ...fields });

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
	test("puts sessions before pull requests: questions, bare waits, then finished turns, then your pull requests by move, newest first within each", () => {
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
		const items = inboxItems(hosts, list, [], seen({ "old-ask/ask/r1": 1, "new-ask/ask/r2": 2, "input/input": 3 }));
		expect(names(items)).toEqual(["new-ask", "old-ask", "input", "turn", "#20", "#10", "#25", "#30", "#40"]);
		expect(items.map(item => item.kind === "pull-request" && item.move).filter(Boolean)).toEqual(["review", "review", "merge", "fix-ci", "rebase"]);
	});

	test("folds a pull request whose session asks about it into that session's row, so it shows once", () => {
		const link = fromPartial<LinkedPullRequest>({ owner: "acme", repo: "webapp", number: 7 });
		const items = inboxItems([host("asks", "needs-input", { requests: [ask("r1")], pullRequests: [link] })], repos(pr(7)), [], seen({}));
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({ kind: "session", pr: { number: 7 } });
	});

	test("leaves out a pull request a live session works on, whatever that session does", () => {
		const link = fromPartial<LinkedPullRequest>({ owner: "acme", repo: "webapp", number: 7 });
		expect(names(inboxItems([host("works", "working", { pullRequests: [link] })], repos(pr(7, { checks: "failing" }), pr(8, { checks: "failing" })), [], seen({})))).toEqual(["#8"]);
	});

	test("keeps open a session you answered, refreshed, takes its row once it waits again, and lets go once it ends or for a pull request", () => {
		const [asked] = inboxItems([host("a", "needs-input", { requests: [ask("r1")] })], [], [], seen({})) as [InboxItem];
		const working = host("a", "working");
		expect(stillOpen(asked, [], [working])).toMatchObject({ key: asked.key, host: { status: "working" } });
		const again = inboxItems([host("a", "needs-input", { requests: [ask("r2")] })], [], [], seen({}));
		expect(stillOpen(asked, again, [working])).toBe(again[0]);
		expect(stillOpen(asked, [], [])).toBeNull();
		expect(stillOpen({ kind: "pull-request", key: "p", pr: pr(1), move: "review", since: 0 }, [], [working])).toBeNull();
	});

	test("keeps a finished turn read elsewhere as Finished, without its dot, until Done, and shows the next turn's end again", () => {
		const turn = { at: 60, reply: "Done." };
		const read = inboxItems([host("done", "idle", { lastTurn: turn })], [], [], seen({}));
		const [item] = read as [InboxItem];
		expect(item).toMatchObject({ kind: "session", key: "done/turn/60", wait: { kind: "turn", turn }, since: 60 });
		expect(isUnread(item, NO_MARKS)).toBe(false);
		expect(isUnread(inboxItems([host("done", "idle", { unread: turn })], [], [], seen({}))[0] as InboxItem, NO_MARKS)).toBe(true);
		const marks = withDone(NO_MARKS, item.key);
		expect(shownItems(read, keptMarks(marks, read, 0), 0)).toEqual([]);
		expect(inboxItems([host("done", "working", { lastTurn: turn })], [], [], seen({}))).toEqual([]);
		const next = inboxItems([host("done", "idle", { lastTurn: { at: 90, reply: "Again." } })], [], [], seen({}));
		expect(shownItems(next, marks, 0)).toEqual(next);
	});
});

describe("marks", () => {
	const items = inboxItems([host("asks", "needs-input", { requests: [ask("r1")] })], repos(pr(1, { role: "reviewer" })), [], seen({}));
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
		const next = inboxItems([host("asks", "needs-input", { requests: [ask("r2")] })], [], [], seen({}));
		expect(shownItems(next, marks, 0)).toEqual(next);
		expect(keptMarks(marks, next, 0)).toEqual(NO_MARKS);
		expect(keptMarks(marks, items, 0)).toBe(marks);
	});

	test("a question keeps the time it was first seen until it stops waiting", () => {
		const marks = withSeen(NO_MARKS, items, 5);
		expect(marks.seen).toEqual({ [question.key]: 5 });
		expect(withSeen(marks, items, 9)).toBe(marks);
		expect(inboxItems([host("asks", "needs-input", { requests: [ask("r1")] })], [], [], key => marks.seen[key] ?? 9)[0]?.since).toBe(5);
		expect(keptMarks(marks, [review], 0).seen).toEqual({});
	});

	test("marks survive the browser's storage, and anything unreadable reads as none", () => {
		const marks = withSeen(withSnoozed(withDone(NO_MARKS, question.key), review.key, 5), items, 3);
		expect(decodeMarks(encodeMarks(marks))).toEqual(marks);
		expect(decodeMarks("not json")).toEqual(NO_MARKS);
		expect(decodeMarks(JSON.stringify({ done: [1], snoozed: { a: "soon" }, seen: { b: null } }))).toEqual(NO_MARKS);
	});
});

describe("stopped sessions", () => {
	const turn = { at: 60, reply: "Done." };
	const running = host("a", "idle", { unread: turn });
	const stopped = (sessionId: string, at: number | null): PastSession =>
		fromPartial<PastSession>({ sessionId, cwdDisplay: "~/code/webapp", workspace: null, ended: "discard", interrupted: false, request: at === null ? null : { at, text: "Pick a name." } });
	const live = inboxItems([running], [], [], seen({}));
	const left = inboxItems([], [], [], seen({}), [stopped("s-a", 50), stopped("s-b", null)]);

	test("a session that stops with a request stays listed until Done, and one that asks nothing does not list", () => {
		expect(names(left)).toEqual(["s-a"]);
		expect([...stoppedSessions(left)]).toEqual(["s-a"]);
		expect(shownItems(left, withItemDone(NO_MARKS, left[0]!, 70), 80)).toEqual([]);
	});

	test("it ranks with the questions, over a finished turn", () => {
		expect(names(inboxItems([host("b", "idle", { unread: { at: 90, reply: "Done." } })], [], [], seen({}), [stopped("s-a", 50)]))).toEqual(["s-a", "b"]);
	});

	test("Done on the running session holds once it stops, through the storage and other lists, until it asks again", () => {
		const marks = decodeMarks(encodeMarks(keptMarks(withItemDone(NO_MARKS, live[0]!, 70), [], 71)));
		expect(shownItems(left, marks, 80)).toEqual([]);
		const again = inboxItems([], [], [], seen({}), [stopped("s-a", 90)]);
		expect(shownItems(again, marks, 100)).toEqual(again);
	});

	test("a snooze on the running session holds once it stops, for its hour, and not for a later request", () => {
		const marks = keptMarks(withItemSnoozed(NO_MARKS, live[0]!, 70), [], 71);
		expect(shownItems(left, marks, 80)).toEqual([]);
		expect(shownItems(left, marks, 80, true)).toEqual(left);
		expect(shownItems(left, marks, 70 + SNOOZE_MS)).toEqual(left);
		const again = inboxItems([], [], [], seen({}), [stopped("s-a", 90)]);
		expect(shownItems(again, marks, 100)).toEqual(again);
	});

	test("the reader follows a session as it stops and as you resume it", () => {
		expect(stillOpen(live[0]!, left, [])).toBe(left[0]!);
		expect(stillOpen(left[0]!, live, [running])).toBe(live[0]!);
		expect(stillOpen(left[0]!, [], [host("a", "working")])).toMatchObject({ kind: "session", host: { instanceId: "a" } });
	});
});

describe("program items", () => {
	test("lists blocked, failed, and done programs, not working or idle ones, with the questions and the finished turns, newest first within each", () => {
		const hosts = [host("asks", "needs-input", { requests: [ask("r1")] }), host("turn", "idle", { unread: { at: 60, reply: "Done." } })];
		const programs = [record("build", "working", 90), record("quiet", "idle", 91), record("old", "done", 40), record("ship", "done", 70), record("deploy", "blocked", 50, { kind: "question" }), record("lint", "error", 80)];
		const items = inboxItems(hosts, [], programs, seen({ "asks/ask/r1": 1 }));
		expect(names(items)).toEqual(["asks", "deploy", "lint", "turn", "ship", "old"]);
		expect(items.filter(item => item.kind === "program").map(item => [statusKey(item), placeOf(item), item.since])).toEqual([
			["blocked", PROGRAMS_PLACE, 50],
			["error", PROGRAMS_PLACE, 80],
			["turn", PROGRAMS_PLACE, 70],
			["turn", PROGRAMS_PLACE, 40],
		]);
		expect(names(filteredInbox(items, { ...NO_INBOX_FILTER, kinds: new Set(["program"]) }, NO_MARKS))).toEqual(["deploy", "lint", "ship", "old"]);
	});

	test("Status lists Finished once, and picking it keeps a finished turn and a finished program; Type still tells them apart", () => {
		const items = inboxItems([host("turn", "idle", { unread: { at: 60, reply: "Done." } })], [], [record("ship", "done", 70)], seen({}));
		const finished = inboxOptions(items, [], new Set(), statusKey, statusName).filter(option => option.label === "Finished");
		expect(finished.map(option => [option.key, option.count])).toEqual([["turn", 2]]);
		expect(names(filteredInbox(items, { ...NO_INBOX_FILTER, statuses: new Set(["turn"]) }, NO_MARKS))).toEqual(["turn", "ship"]);
		expect(names(filteredInbox(items, { ...NO_INBOX_FILTER, kinds: new Set(["program"]) }, NO_MARKS))).toEqual(["ship"]);
	});

	test("Done hides a program through new reports of the same state, until it reports another, which shows unread", () => {
		const [blocked] = inboxItems([], [], [record("deploy", "blocked", 5)], seen({})) as [InboxItem];
		const marks = withDone(withSnoozed(NO_MARKS, blocked.key, 0), blocked.key);
		expect(shownItems(inboxItems([], [], [record("deploy", "blocked", 9)], seen({})), marks, 0)).toEqual([]);
		const done = inboxItems([], [], [record("deploy", "done", 12)], seen({}));
		const kept = keptMarks({ ...marks, opened: [blocked.key] }, done, 0);
		expect(kept).toEqual(NO_MARKS);
		expect(shownItems(done, kept, 0)).toEqual(done);
		expect(isUnread(done[0] as InboxItem, kept)).toBe(true);
	});
});

test("a paired machine's session lives under its machine's name, before its workspace", () => {
	const remote = fromPartial<RosterHost>({ ...host("studio~one", "idle"), workspace: null, machine: { id: "studio", name: "Studio Mac", lastSeenAt: null } });
	expect(placeOf({ kind: "session", key: "k", host: remote, wait: { kind: "turn" }, since: 0 } as InboxItem)).toBe("Studio Mac · webapp");
	expect(placeOf({ kind: "session", key: "k", host: { ...remote, machine: null }, wait: { kind: "turn" }, since: 0 } as InboxItem)).toBe("webapp");
});
