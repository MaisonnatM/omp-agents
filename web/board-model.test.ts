import { fromPartial } from "@total-typescript/shoehorn";
import { describe, expect, test } from "bun:test";
import type { AgentRow, HostStatus, RosterHost, UnreadTurn, UserRequest } from "../src/shared/sessions";
import { boardColumns, cardText } from "./board-model";

const host = (
	instanceId: string,
	status: HostStatus,
	{ unread = null, requests = [], agents = [], turnWaits = false, startedAt = 0, turnStartedAt = null }: { unread?: UnreadTurn | null; requests?: UserRequest[]; agents?: AgentRow[]; turnWaits?: boolean; startedAt?: number; turnStartedAt?: number | null } = {},
) => fromPartial<RosterHost>({ instanceId, sessionId: `s-${instanceId}`, sessionName: instanceId, cwdDisplay: "~/code/webapp", status, unread, requests, agents, turnWaits, scheduledCheck: null, startedAt, turnStartedAt });
const ask: UserRequest = { id: "r1", title: "Which branch?", deadline: null, kind: "select", options: [], checkboxes: 0, checked: [] };
const columnsOf = (hosts: RosterHost[]) => boardColumns(hosts).map(({ label, cards }) => [label, cards.map(card => [card.host.instanceId, card.since])]);

test("cardText says the question, the work under way, or the last reply without its Markdown marks", () => {
	const turn = { at: 5, reply: "**Merged** `main`, see [the log](https://x.test)" };
	expect(cardText(host("a", "needs-input", { requests: [ask], unread: turn }), "needs-input")).toBe("Which branch?");
	expect(cardText(fromPartial<RosterHost>({ activity: "Running tests", unread: null, requests: [] }), "working")).toBe("Running tests");
	expect(cardText(host("b", "idle", { unread: turn }), "unread")).toBe("Merged main, see the log");
	expect(cardText(fromPartial<RosterHost>({ unread: null, lastTurn: turn, requests: [] }), "read")).toBe("Merged main, see the log");
	expect(cardText(fromPartial<RosterHost>({ unread: null, lastTurn: null, requests: [] }), "read")).toBeNull();
});

describe("boardColumns", () => {
	test("keeps every column in order, empty ones too, and puts each session in its status's column", () => {
		const hosts = [
			host("idle", "idle"),
			host("working", "working"),
			host("unread", "idle", { unread: { at: 5, reply: null } }),
			host("asks", "needs-input", { requests: [ask] }),
		];
		expect(boardColumns(hosts).map(({ label, cards }) => [label, cards.map(card => card.host.instanceId)])).toEqual([
			["Asks you", ["asks"]],
			["To review", ["unread"]],
			["Working", ["working"]],
			["Waiting", []],
			["Idle", ["idle"]],
		]);
	});

	test("puts a session whose turn only waits on a running subagent in Waiting, not Working", () => {
		const columns = columnsOf([host("parent", "working", { turnWaits: true, agents: [fromPartial<AgentRow>({ status: "running" })] })]);
		expect(columns[2]).toEqual(["Working", []]);
		expect(columns[3]).toEqual(["Waiting", [["parent", 0]]]);
	});

	test("sorts each column by the time its card shows, earliest first: a turn's end, a question's session start, a working turn's start", () => {
		const hosts = [
			host("new-turn", "idle", { unread: { at: 20, reply: null }, startedAt: 1 }),
			host("old-turn", "idle", { unread: { at: 10, reply: null }, startedAt: 2 }),
			host("new-ask", "needs-input", { requests: [ask], startedAt: 8 }),
			host("old-ask", "needs-input", { requests: [ask], startedAt: 4 }),
			host("long-turn", "working", { startedAt: 9, turnStartedAt: 11 }),
			host("short-turn", "working", { startedAt: 3, turnStartedAt: 15 }),
		];
		const columns = columnsOf(hosts);
		expect(columns[0]).toEqual(["Asks you", [["old-ask", 4], ["new-ask", 8]]]);
		expect(columns[1]).toEqual(["To review", [["old-turn", 10], ["new-turn", 20]]]);
		expect(columns[2]).toEqual(["Working", [["long-turn", 11], ["short-turn", 15]]]);
	});
});
