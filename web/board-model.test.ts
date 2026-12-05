import { fromPartial } from "@total-typescript/shoehorn";
import { describe, expect, test } from "bun:test";
import type { AgentRow, HostStatus, RosterHost, UnreadTurn, UserRequest } from "../src/shared/sessions";
import { boardColumns } from "./board-model";

const host = (instanceId: string, status: HostStatus, { unread = null, requests = [], agents = [], turnWaits = false, startedAt = 0 }: { unread?: UnreadTurn | null; requests?: UserRequest[]; agents?: AgentRow[]; turnWaits?: boolean; startedAt?: number } = {}) =>
	fromPartial<RosterHost>({ instanceId, sessionId: `s-${instanceId}`, sessionName: instanceId, cwdDisplay: "~/code/webapp", status, unread, requests, agents, turnWaits, scheduledCheck: null, startedAt });
const ask: UserRequest = { id: "r1", title: "Which branch?", deadline: null, kind: "select", options: [], checkboxes: 0, checked: [] };
const columnsOf = (hosts: RosterHost[]) => boardColumns(hosts).map(({ label, cards }) => [label, cards.map(card => card.host.instanceId)]);

describe("boardColumns", () => {
	test("keeps every column in order, empty ones too, and puts each session in its status's column", () => {
		const hosts = [
			host("idle", "idle"),
			host("working", "working"),
			host("unread", "idle", { unread: { at: 5, reply: null } }),
			host("asks", "needs-input", { requests: [ask] }),
		];
		expect(columnsOf(hosts)).toEqual([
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
		expect(columns[3]).toEqual(["Waiting", ["parent"]]);
	});

	test("lists the turn unread longest first in To review, and the oldest session first elsewhere", () => {
		const hosts = [
			host("new-turn", "idle", { unread: { at: 20, reply: null }, startedAt: 1 }),
			host("old-turn", "idle", { unread: { at: 10, reply: null }, startedAt: 2 }),
			host("young", "working", { startedAt: 9 }),
			host("old", "working", { startedAt: 3 }),
		];
		const columns = columnsOf(hosts);
		expect(columns[1]).toEqual(["To review", ["old-turn", "new-turn"]]);
		expect(columns[2]).toEqual(["Working", ["old", "young"]]);
	});
});
