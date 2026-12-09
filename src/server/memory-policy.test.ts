import { describe, expect, test } from "bun:test";
import type { MemoryReading, Pressure } from "../shared/resources";
import { decide, type PolicyInput, type PolicyItem, type PolicySession, type PolicyStray, PRIVATE_NOTICE_MS, roomFor, type Stop, STRAY_GRACE_MS, STRAY_SETTLE_MS } from "./memory-policy";

const NOW = Date.parse("Fri Nov 27 12:00:00 2026");
const MIN = 60_000;
const MB = 1024 * 1024;

const reading = (pressure: Pressure): MemoryReading => ({ pressure, totalBytes: 16_384 * MB, availableBytes: 1024 * MB, swapUsedBytes: 0, swapOutBytesPerMin: 0, swapOutBytes: 0, calmTicks: 0, at: NOW });

/** A dashboard session idle and settled for `idleMin` minutes. */
const session = (instanceId: string, idleMin: number, extra: Partial<PolicySession> = {}): PolicySession => ({
	instanceId,
	title: `Session ${instanceId}`,
	sessionId: `s${instanceId}`,
	file: null,
	pid: 100,
	cwd: "/repo",
	status: "idle",
	waitsOnWork: false,
	stopsWhenIdle: true,
	private: false,
	idleSince: NOW - idleMin * MIN,
	settledSince: NOW - idleMin * MIN,
	memoryBytes: 300 * MB,
	...extra,
});

const item = (id: string, instanceIds: string[], mb: number): PolicyItem => ({ id, label: id, instanceIds, memoryBytes: mb * MB, startedAt: NOW - 60 * MIN, shared: false });

const stray = (instanceId: string, seenMin: number, reason: PolicyStray["reason"], mb = 500): PolicyStray => ({
	port: reason === "unattached" ? 4317 : 4400,
	instanceId,
	keeperPid: 900,
	private: false,
	startedAt: NOW - seenMin * MIN,
	reason,
	firstSeen: NOW - seenMin * MIN,
	memoryBytes: mb * MB,
	title: null,
});

const input = (pressure: Pressure | null, parts: Partial<PolicyInput>): PolicyInput => ({
	now: NOW,
	reading: pressure === null ? null : reading(pressure),
	settings: { stopIdleAfterMinutes: null, stopIdleSessionsAfterHours: null, discardIdleAfterMinutes: null },
	sessions: [],
	items: [],
	strays: [],
	load: null,
	heldForLoad: false,
	...parts,
});

/** What each stop ends, as `kind name because`. */
const named = (stops: Stop[]): string[] =>
	stops.map(stop => `${stop.kind} ${stop.kind === "item" ? stop.id : stop.kind === "session" ? stop.instanceId : stop.keeper.instanceId} ${stop.because}`);

describe("decide", () => {
	test("under normal pressure only the idle stops run, on the settings' timers, and unattended work may start", () => {
		const decision = decide(
			input("normal", {
				settings: { stopIdleAfterMinutes: 30, stopIdleSessionsAfterHours: 24, discardIdleAfterMinutes: null },
				sessions: [session("a", 31), session("b", 24 * 60), session("c", 0, { status: "working" })],
				items: [item("dev", ["a"], 100), item("api", ["c"], 100), item("shared", ["a", "c"], 100)],
			}),
		);
		expect(named(decision.stops)).toEqual(["item dev idle", "session b idle"]);
		expect(decision.stopsAt.get("dev")).toBe(NOW - MIN);
		expect(decision.stopsAt.get("api")).toBeNull();
		expect(decision.stopsAt.get("shared")).toBeNull();
		expect(decision.holdsUnattended).toBeNull();
		// Pressure never ends a session, so the ladder lists none.
		expect(decision.ladder).toEqual([]);
	});

	test("warn stops every settled stray and idle process at once, and no session", () => {
		const parts: Partial<PolicyInput> = {
			sessions: [session("a", 30), session("b", 25), session("p", 120, { private: true })],
			items: [item("small", ["a"], 50), item("big", ["b"], 400)],
			strays: [stray("k1", 2, "orphan-port", 200), stray("k2", 3, "unattached", 600), stray("fresh", 0, "unattached", 900), stray("other", 9, "foreign-live", 900)],
		};
		const decision = decide(input("warn", parts));
		expect(decision.ladder.map(entry => [entry.rung, entry.owner.kind === "stray" ? entry.owner.keeperId : entry.owner.kind === "session" ? entry.owner.instanceId : entry.owner.kind === "process" ? entry.owner.id : ""])).toEqual([
			[0, "k2"],
			[0, "k1"],
			[2, "big"],
			[2, "small"],
		]);
		expect(named(decision.stops)).toEqual(["stray k2 warn", "stray k1 warn", "item big warn", "item small warn"]);
		expect(decision.holdsUnattended).toBe("Memory is under pressure, so unattended work waits until it eases.");
	});

	test("a load of two per core holds unattended work under normal pressure until it falls under one and a half, and stops nothing", () => {
		const load = (average: number) => ({ average, cores: 12, at: NOW });
		const busy = "The computer is busy, so unattended work waits until its load eases.";
		const idle = { settings: { stopIdleAfterMinutes: 30, stopIdleSessionsAfterHours: 24, discardIdleAfterMinutes: null }, sessions: [session("a", 10)], items: [item("dev", ["a"], 100)] };
		expect(decide(input("normal", { ...idle, load: load(23.9) })).holdsUnattended).toBeNull();
		const held = decide(input("normal", { ...idle, load: load(24) }));
		expect(held).toMatchObject({ holdsUnattended: busy, heldForLoad: true, stops: [] });
		expect(decide(input("normal", { load: load(18), heldForLoad: true })).holdsUnattended).toBe(busy);
		expect(decide(input("normal", { load: load(17.9), heldForLoad: true })).holdsUnattended).toBeNull();
		// Memory's reason wins while both hold, and the load hold carries on under it.
		expect(decide(input("warn", { load: load(30) }))).toMatchObject({ holdsUnattended: "Memory is under pressure, so unattended work waits until it eases.", heldForLoad: true });
	});

	test("pressure never ends a session, private or not, however long it has been settled", () => {
		for (const pressure of ["warn", "critical"] as const) {
			const decision = decide(input(pressure, { sessions: [session("p", 600, { private: true }), session("a", 600)] }));
			expect(decision.ladder).toEqual([]);
			expect(decision.stops).toEqual([]);
		}
	});

	test("a busy session, one asking a question, one waiting on its work, and their processes never stop under pressure", () => {
		const decision = decide(
			input("critical", {
				sessions: [session("w", 60, { status: "working" }), session("q", 60, { status: "needs-input" }), session("s", 60, { waitsOnWork: true }), session("t", 60, { stopsWhenIdle: false })],
				items: [item("w-dev", ["w"], 100), item("q-dev", ["q"], 100), item("s-dev", ["s"], 100)],
			}),
		);
		expect(decision.ladder).toEqual([]);
		expect(decision.stops).toEqual([]);
	});

	test("a session waiting on its own background job keeps its processes through the idle stop and pressure, and their clock starts when the wait ends", () => {
		const parts: Partial<PolicyInput> = {
			settings: { stopIdleAfterMinutes: 30, stopIdleSessionsAfterHours: null, discardIdleAfterMinutes: null },
			// "e" went idle an hour ago, and its job ended two minutes ago.
			sessions: [session("a", 60), session("s", 60, { waitsOnWork: true }), session("e", 60, { settledSince: NOW - 2 * MIN })],
			items: [item("dev", ["a"], 100), item("waiter", ["s"], 4), item("probe", ["e"], 4)],
		};
		const normal = decide(input("normal", parts));
		expect(named(normal.stops)).toEqual(["item dev idle"]);
		expect(normal.stopsAt.get("waiter")).toBeNull();
		expect(normal.stopsAt.get("probe")).toBe(NOW + 28 * MIN);
		const pressureOnly = { ...parts, settings: { stopIdleAfterMinutes: null, stopIdleSessionsAfterHours: null, discardIdleAfterMinutes: null } };
		for (const pressure of ["warn", "critical"] as const) expect(named(decide(input(pressure, pressureOnly)).stops)).toEqual([`item dev ${pressure}`]);
	});

	test("a stray ends after the grace whatever the pressure, another live server's never, and unknown pressure stops nothing else and holds unattended work", () => {
		const decision = decide(
			input(null, {
				sessions: [session("a", 60)],
				strays: [stray("old", STRAY_GRACE_MS / MIN, "orphan-port"), stray("young", STRAY_SETTLE_MS / MIN, "unattached"), stray("other", 60, "foreign-live")],
			}),
		);
		expect(decision.pressure).toBe("unknown");
		expect(named(decision.stops)).toEqual(["stray old stray"]);
		expect(decision.ladder.map(entry => entry.rung)).toEqual([0]);
		expect(decision.holdsUnattended).toBe("Memory pressure could not be read, so unattended work waits until it can.");
	});

	test("a private session ends at the idle session stop's hours like any other, named in the warnings the last five minutes before", () => {
		const hours = { stopIdleAfterMinutes: null, stopIdleSessionsAfterHours: 2, discardIdleAfterMinutes: null };
		const at = (idleMin: number) => decide(input("normal", { settings: hours, sessions: [session("p", idleMin, { private: true }), session("a", idleMin)] }));
		expect(at(120 - PRIVATE_NOTICE_MS / MIN - 1).warnings).toEqual([]);
		expect(at(120 - PRIVATE_NOTICE_MS / MIN).warnings).toEqual([{ sessionId: "sp", title: "Session p", deletesAt: NOW + PRIVATE_NOTICE_MS }]);
		expect(named(at(120).stops)).toEqual(["session p idle", "session a idle"]);
		expect(at(120).warnings).toEqual([]);
	});

	test("an idle session is discarded the setting's minutes after it settled, but never one busy, asking, waiting on its work, serving a job or service, private, or started in a terminal", () => {
		const discard = { stopIdleAfterMinutes: null, stopIdleSessionsAfterHours: null, discardIdleAfterMinutes: 20 };
		const decision = decide(
			input("normal", {
				settings: discard,
				sessions: [
					session("young", 19),
					session("a", 20),
					session("old", 90),
					session("w", 90, { status: "working" }),
					session("q", 90, { status: "needs-input" }),
					session("s", 90, { waitsOnWork: true }),
					session("j", 90),
					session("v", 90),
					session("p", 90, { private: true }),
					session("t", 90, { stopsWhenIdle: false }),
				],
				items: [item("dev", ["j"], 100), item("browser", ["v", "w"], 100)],
			}),
		);
		expect(named(decision.stops)).toEqual(["session old discard", "session a discard"]);
	});

	test("the idle session stop ends a session the discard would also take, once", () => {
		const decision = decide(input("normal", { settings: { stopIdleAfterMinutes: null, stopIdleSessionsAfterHours: 1, discardIdleAfterMinutes: 20 }, sessions: [session("a", 60)] }));
		expect(named(decision.stops)).toEqual(["session a idle"]);
	});

	test("sessions over 80% of memory hold unattended work under normal pressure", () => {
		expect(decide(input("normal", { sessions: [session("a", 0, { memoryBytes: 13_200 * MB })] })).holdsUnattended).toBe("Sessions hold over 80% of memory and none is idle enough to discard, so new work waits until some ends.");
		expect(decide(input("normal", { sessions: [session("a", 0, { memoryBytes: 13_000 * MB })] })).holdsUnattended).toBeNull();
	});
});

describe("roomFor", () => {
	const full = "Sessions hold over 80% of memory and none is idle enough to discard, so new work waits until some ends.";
	const big = (instanceId: string, idleMin: number, extra: Partial<PolicySession> = {}) => session(instanceId, idleMin, { memoryBytes: 5_000 * MB, ...extra });

	test("over 80% of memory, a new session discards the oldest idle sessions until the rest fit, and starts", () => {
		const room = roomFor(input("normal", { sessions: [big("new", 2), big("old", 30), big("w", 60, { status: "working" })] }));
		expect(named(room.discard)).toEqual(["session old discard"]);
		expect(room.waits).toBeNull();
	});

	test("over 80% of memory with no session it may discard, a new session waits", () => {
		const room = roomFor(input("normal", { sessions: [big("w", 60, { status: "working" }), big("q", 60, { status: "needs-input" }), big("j", 60)], items: [item("dev", ["j"], 100)] }));
		expect(room).toEqual({ discard: [], waits: full });
	});

	test("under pressure, a new session discards every session idle five minutes, at least the oldest, and waits only with none to discard", () => {
		const pressured = roomFor(input("warn", { sessions: [session("a", 30), session("b", 6), session("c", 2), session("d", 1)] }));
		expect(named(pressured.discard)).toEqual(["session a discard", "session b discard"]);
		expect(pressured.waits).toBeNull();
		expect(named(roomFor(input("critical", { sessions: [session("c", 2), session("d", 1)] })).discard)).toEqual(["session c discard"]);
		expect(roomFor(input("critical", { sessions: [session("w", 60, { status: "working" })] }))).toEqual({
			discard: [],
			waits: "Memory is under pressure and no session is idle enough to discard, so new sessions wait until it eases.",
		});
	});

	test("under normal pressure and memory, or memory that cannot be read, a new session discards nothing and starts", () => {
		expect(roomFor(input("normal", { sessions: [session("a", 600)] }))).toEqual({ discard: [], waits: null });
		expect(roomFor(input(null, { sessions: [session("a", 600)] }))).toEqual({ discard: [], waits: null });
	});
});
