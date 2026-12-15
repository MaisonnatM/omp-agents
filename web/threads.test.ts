import { fromPartial } from "@total-typescript/shoehorn";
import { describe, expect, test } from "bun:test";
import type { PastSession, RosterHost } from "../src/shared/sessions";
import { type ShownThread, shownThreads, threadsByReply, withoutThreads } from "./threads";

const thread = (sessionId: string, parentSessionId: string, anchorEntryId: string, replies: number, lastActivityAt: number | null, instanceId: string | null = null): ShownThread => ({
	sessionId,
	parentSessionId,
	anchorEntryId,
	replies,
	lastActivityAt,
	instanceId,
});

describe("shownThreads", () => {
	const host = (sessionId: string, instanceId: string) => fromPartial<RosterHost>({ sessionId, instanceId });
	const { instanceId: _, ...summary } = thread("t1", "p", "a1", 1, 100);

	test("a thread runs in the live session the roster lists for it, and in none once it leaves", () => {
		const running = shownThreads([summary], [host("other", "i0"), host("t1", "i1")]);
		expect(running[0]?.instanceId).toBe("i1");
		expect(shownThreads([summary], [], running)[0]?.instanceId).toBeNull();
	});

	test("a roster change that leaves every thread as it was keeps the list it had", () => {
		const before = shownThreads([summary], [host("t1", "i1")]);
		expect(shownThreads([summary], [host("t1", "i1"), host("new", "i2")], before)).toBe(before);
	});
});

describe("threadsByReply", () => {
	const threads = [thread("t1", "p", "a1", 1, 100, "i1"), thread("t2", "p", "a1", 2, null), thread("t3", "p", "a2", 0, null, "i3"), thread("t4", "other", "a1", 5, 900)];

	test("each reply of the session holds its threads, their replies all told, their latest activity, and opens its newest thread", () => {
		const byReply = threadsByReply(threads, "p");
		expect(byReply.get("a1")).toEqual({ count: 2, replies: 3, lastActivityAt: 100, open: { kind: "past", sessionId: "t2" } });
		expect(byReply.get("a2")).toEqual({ count: 1, replies: 0, lastActivityAt: null, open: { kind: "live", instanceId: "i3", agentId: null } });
		expect(byReply.size).toBe(2);
	});

	test("a session not known yet has no threads", () => {
		expect(threadsByReply(threads, null).size).toBe(0);
	});

	test("a reply whose threads did not change keeps its object, and one whose thread got a reply gets a new one", () => {
		const before = threadsByReply(threads, "p");
		const after = threadsByReply(threads.with(2, thread("t3", "p", "a2", 1, 300, "i3")), "p", before);
		expect(after.get("a1")).toBe(before.get("a1")!);
		expect(after.get("a2")).toEqual({ count: 1, replies: 1, lastActivityAt: 300, open: { kind: "live", instanceId: "i3", agentId: null } });
	});
});

describe("withoutThreads", () => {
	const host = (sessionId: string) => fromPartial<RosterHost>({ sessionId });
	const past = (sessionId: string) => fromPartial<PastSession>({ sessionId });
	const links = [thread("live-thread", "parent", "a1", 0, null), thread("past-thread", "parent", "a2", 1, null), thread("orphan", "gone", "a1", 1, null)];

	test("a thread whose parent is listed leaves the rows, live or past, and one whose parent is not stays", () => {
		const rows = withoutThreads([host("parent"), host("live-thread"), host("orphan")], [past("past-thread"), past("other")], links);
		expect(rows.hosts.map(row => row.sessionId)).toEqual(["parent", "orphan"]);
		expect(rows.past.map(row => row.sessionId)).toEqual(["other"]);
	});

	test("a running thread whose parent ended lists under it, not as a row", () => {
		expect(withoutThreads([host("live-thread")], [past("parent")], links).hosts).toEqual([]);
	});
});
