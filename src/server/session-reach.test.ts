import { expect, test } from "bun:test";
import { fromPartial } from "@total-typescript/shoehorn";
import type { LiveSession } from "../live-session";
import { newSessionRequest } from "../shared/sessions";
import type { LiveSessions } from "./live-sessions";
import { RoomWaits } from "./session-process-watch";
import { sessionReach } from "./session-reach";
import type { OwnedStarter, Starter } from "./start";

const SHORT = "Sessions hold over 80% of memory and none is idle enough to discard, so new work waits until some ends.";
const RETRY_MS = 5;

/** A dashboard whose memory answers `room` in turn, the last answer repeating, and whose starter sends the first prompt as `start.ts` does. */
function dashboard(room: (string | null)[]) {
	const answers = [...room];
	const sent: string[] = [];
	const stopping = new AbortController();
	// Resolves when the session wakes: its row changes once as it falls asleep, then once as it wakes.
	const { promise: woke, resolve } = Promise.withResolvers<void>();
	let changes = 0;
	const roomWaits = new RoomWaits(async () => (answers.length > 1 ? answers.shift() : answers[0]) ?? null, stopping.signal, () => ++changes === 2 && resolve(), RETRY_MS);
	const session = fromPartial<LiveSession>({ instanceId: "i1", sessionId: "s1", cwd: "/work/app" });
	const start: Starter = async (_request, deliverFirst) => {
		const send = (): void => void sent.push("Fix the bug");
		if (deliverFirst) deliverFirst(session, "Fix the bug", send);
		else send();
		return { ok: true, instanceId: "i1", workspace: "/work/app", prompt: "Fix the bug" };
	};
	const starter = Object.assign(start, { ownersOf: async () => [], followUp: async () => ({ ok: false as const, error: "unused" }) }) as OwnedStarter;
	const reach = sessionReach({
		starter,
		sessions: fromPartial<LiveSessions>({ get: () => session, bySessionId: () => session }),
		files: { pathOf: () => null },
		roomWaits,
		worktrees: { start: task => task() },
	});
	return { reach, roomWaits, sent, stopping, woke };
}

test("a new session started while memory is short starts at once, asleep, holding its first prompt", async () => {
	const { reach, roomWaits, sent, stopping, woke } = dashboard([SHORT]);
	expect(await reach.start(newSessionRequest("/work/app", "Fix the bug"))).toMatchObject({ ok: true, instanceId: "i1" });
	expect(roomWaits.asleep("i1")).toMatchObject({ reason: SHORT, prompt: "Fix the bug" });
	expect(roomWaits.waiting()).toEqual([expect.objectContaining({ kind: "session" })]);
	expect(sent).toEqual([]);
	stopping.abort();
	await woke;
	// A stopping server drops the held prompt unsent.
	expect(sent).toEqual([]);
	expect(roomWaits.asleep("i1")).toBeNull();
});

test("an asleep session sends its first prompt once the next session fits, and wakes", async () => {
	const { reach, roomWaits, sent, woke } = dashboard([SHORT, SHORT, null]);
	await reach.start(newSessionRequest("/work/app", "Fix the bug"));
	expect(sent).toEqual([]);
	await woke;
	expect(sent).toEqual(["Fix the bug"]);
	expect(roomWaits.asleep("i1")).toBeNull();
	expect(roomWaits.waiting()).toEqual([]);
});

test("Wake now sends the held first prompt at once, exactly once", async () => {
	const { reach, roomWaits, sent, stopping } = dashboard([SHORT]);
	await reach.start(newSessionRequest("/work/app", "Fix the bug"));
	roomWaits.wake("i1");
	roomWaits.wake("i1");
	expect(sent).toEqual(["Fix the bug"]);
	expect(roomWaits.asleep("i1")).toBeNull();
	expect(roomWaits.waiting()).toEqual([]);
	stopping.abort();
});

test("a new session that fits sends its first prompt at once", async () => {
	const { reach, roomWaits, sent } = dashboard([null]);
	await reach.start(newSessionRequest("/work/app", "Fix the bug"));
	expect(sent).toEqual(["Fix the bug"]);
	expect(roomWaits.asleep("i1")).toBeNull();
});
