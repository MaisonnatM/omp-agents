import { afterEach, describe, expect, jest, test } from "bun:test";
import { fromPartial } from "@total-typescript/shoehorn";
import type { AgentRow, HostStatus, RosterHost, UserRequest } from "../shared/sessions";
import { SessionWaits } from "./session-waits";

afterEach(() => {
	jest.useRealTimers();
});

const host = (instanceId: string, status: HostStatus, { sessionName = `Session ${instanceId}`, requests = [], agents = [] }: { sessionName?: string | null; requests?: UserRequest[]; agents?: AgentRow[] } = {}) =>
	fromPartial<RosterHost>({ instanceId, sessionId: `s-${instanceId}`, sessionName, status, requests, agents, turnWaits: false, scheduledCheck: null });
const subagent = (status: AgentRow["status"]) => fromPartial<AgentRow>({ status });

/** Whether `promise` has settled yet: its value, its error's message, or `"pending"`. */
const state = (promise: Promise<string>) =>
	Promise.race([promise.catch((err: Error) => `error: ${err.message}`), Promise.resolve("pending")]);

/** Live sessions `i1`, which calls the tool, and `i2`, building; `replies` are their session files' last replies, by session id. */
function setup() {
	let hosts = [host("i1", "working"), host("i2", "working", { sessionName: "Build the importer" })];
	const replies: Record<string, string> = { "s-i2": "Pushed feat/importer; tests pass." };
	const waits = new SessionWaits({ hosts: () => hosts, reply: sessionId => replies[sessionId] ?? null, forkOf: sessionId => (sessionId === "s-i3" ? "s-i2" : null) });
	/** Session `caller`'s turn calls the tool as call `toolCallId`. */
	const call = (toolCallId: string, session: string, { caller = "i1", minutes = null, signal = new AbortController().signal }: { caller?: string; minutes?: number | null; signal?: AbortSignal } = {}) =>
		waits.join(caller).rpc.tools[0]!.execute({ session, timeout_minutes: minutes }, { toolCallId, signal });
	/** The live sessions' rows change to `rows`, as a roster update reports. */
	const rows = (...rows: RosterHost[]) => {
		hosts = rows;
		waits.check();
	};
	return { waits, call, rows };
}

describe("the wait_for_session tool", () => {
	test("waits on a session on another computer, answering with its last turn's reply, and ends saying so when that computer goes offline", async () => {
		const { call, rows } = setup();
		const remote = (status: HostStatus, lastSeenAt: string | null = null, reply: string | null = null) =>
			fromPartial<RosterHost>({ ...host("windows~r1", status), sessionId: "s-win", machine: { id: "windows", name: "Windows", lastSeenAt }, lastTurn: reply === null ? null : { at: 1, reply } });
		rows(host("i1", "working"), remote("working"));
		const wait = call("c1", "s-win");
		expect(await state(wait)).toBe("pending");
		rows(host("i1", "working"), remote("idle", null, "ok DESKTOP-M9PAF8O"));
		expect(await wait).toBe('"Session windows~r1" (id s-win) ended its turn and waits for the user.\n\nIts last reply:\n\nok DESKTOP-M9PAF8O');
		rows(host("i1", "working"), remote("working"));
		const offline = call("c2", "s-win");
		rows(host("i1", "working"), remote("working", "2026-12-15T10:00:00.000Z"));
		expect(await offline).toBe('"Session windows~r1" (id s-win) runs on Windows, which went offline, so this wait cannot see it stop; call wait_for_session again once Windows is back online.');
	});

	test("answers once the session's turn ends, with its last reply", async () => {
		const { call, rows } = setup();
		const wait = call("c1", "s-i2");
		expect(await state(wait)).toBe("pending");
		rows(host("i1", "working"), host("i2", "idle", { sessionName: "Build the importer" }));
		expect(await wait).toBe('"Build the importer" (id s-i2) ended its turn and waits for the user.\n\nIts last reply:\n\nPushed feat/importer; tests pass.');
	});

	test("finds the session by its exact title too, and answers at once when it already waits for the user", async () => {
		const { call, rows } = setup();
		rows(host("i1", "working"), host("i2", "idle", { sessionName: "Build the importer" }));
		expect(await call("c1", "build the importer")).toStartWith('"Build the importer" (id s-i2) ended its turn and waits for the user.');
	});

	test("finds the session by a unique start of its id of at least 8 characters, and lists the sessions an ambiguous one names", async () => {
		const { call, rows } = setup();
		rows(host("i1", "working"), fromPartial<RosterHost>({ ...host("i2", "idle"), sessionId: "abcdefgh-1" }), fromPartial<RosterHost>({ ...host("i3", "working"), sessionId: "abcdefgh-2" }));
		expect(await call("c1", "abcdefgh-1")).toStartWith('"Session i2" (id abcdefgh-1) ended its turn');
		expect(call("c3", "abcdefgh")).rejects.toThrow(/2 running sessions have an id starting with "abcdefgh".*\n- abcdefgh-1: .*\n- abcdefgh-2: /);
		expect(call("c4", "abcdefg")).rejects.toThrow(/No running session/);
	});

	test("answers when the session asks the user a question, with the question", async () => {
		const { call, rows } = setup();
		const wait = call("c1", "s-i2");
		const ask: UserRequest = { id: "r1", title: "Which branch?", deadline: null, kind: "ask", questions: [fromPartial({ question: "Which branch should I push?" })] };
		rows(host("i1", "working"), host("i2", "needs-input", { sessionName: "Build the importer", requests: [ask] }));
		expect(await wait).toBe(
			'"Build the importer" (id s-i2) waits on the user\'s answer, which the user gives in the dashboard; call wait_for_session again to wait until it stops again.\n\nIts question:\n\nWhich branch should I push?\n\nIts last reply:\n\nPushed feat/importer; tests pass.',
		);
	});

	test("keeps waiting while the session only waits on a subagent that runs, and answers once it stops", async () => {
		const { call, rows } = setup();
		const wait = call("c1", "s-i2");
		rows(host("i1", "working"), host("i2", "idle", { sessionName: "Build the importer", agents: [subagent("running")] }));
		expect(await state(wait)).toBe("pending");
		rows(host("i1", "working"), host("i2", "idle", { sessionName: "Build the importer", agents: [subagent("idle")] }));
		expect(await wait).toStartWith('"Build the importer" (id s-i2) ended its turn');
	});

	test("answers when the session no longer runs, with the last reply its file holds", async () => {
		const { call, rows } = setup();
		const wait = call("c1", "s-i2");
		rows(host("i1", "working"));
		expect(await wait).toBe('"Build the importer" (id s-i2) no longer runs: it ended or its omp exited.\n\nIts last reply:\n\nPushed feat/importer; tests pass.');
	});

	test("stops waiting after its time limit", async () => {
		jest.useFakeTimers();
		const { call } = setup();
		const wait = call("c1", "s-i2", { minutes: 1 });
		jest.advanceTimersByTime(59_000);
		expect(await state(wait)).toBe("pending");
		jest.advanceTimersByTime(1_000);
		expect(await wait).toBe('Stopped waiting after 1 minutes: "Build the importer" (id s-i2) has not stopped for the user yet. Call wait_for_session again to keep waiting.');
	});

	test("refuses a session that is not running and a time limit out of range", async () => {
		const { call } = setup();
		await expect(call("c1", "s-gone")).rejects.toThrow('No running session has the id or title "s-gone"');
		await expect(call("c2", "s-i2", { minutes: 241 })).rejects.toThrow("timeout_minutes must be above 0 and at most 240");
	});

	test("lists each running session a shared title names, with the session it forks, where it works, and its last activity", async () => {
		const { call, rows } = setup();
		const idle = fromPartial<RosterHost>({ ...host("i3", "idle", { sessionName: "Fix" }), cwdDisplay: "~/code/app", branch: fromPartial({ name: "fix-login" }), lastTurn: { at: Date.parse("2026-12-10T08:37:00Z"), reply: null } });
		rows(host("i1", "working", { sessionName: "Fix" }), fromPartial<RosterHost>({ ...host("i2", "working", { sessionName: "Fix" }), cwdDisplay: "~/code/app" }), idle);
		await expect(call("c1", "fix")).rejects.toThrow('2 running sessions are titled "fix"; pass one\'s id instead:\n- s-i2: ~/code/app, working now\n- s-i3: fork of s-i2, ~/code/app on fix-login, idle since 2026-12-10T08:37:00.000Z');
	});

	test("finds the one other session of a title it shares with the caller", async () => {
		const { call, rows } = setup();
		rows(host("i1", "working", { sessionName: "Fix" }), host("i2", "idle", { sessionName: "Fix" }));
		expect(await call("c1", "Fix")).toStartWith('"Fix" (id s-i2) ended its turn and waits for the user.');
	});

	test("refuses to wait on its own session", async () => {
		const { call } = setup();
		await expect(call("c1", "s-i1")).rejects.toThrow("A session cannot wait on itself.");
	});

	test("stops when the calling turn is interrupted or its session exits", async () => {
		const { waits, call } = setup();
		const interrupt = new AbortController();
		const interrupted = call("c1", "s-i2", { signal: interrupt.signal });
		interrupt.abort();
		await expect(interrupted).rejects.toThrow("The wait was stopped.");
		const orphaned = call("c2", "s-i2");
		waits.exited("i1");
		await expect(orphaned).rejects.toThrow("This session ended.");
	});
});
