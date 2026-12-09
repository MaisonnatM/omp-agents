/**
 * The memory policy: which automatic stops a sample makes, what stops next if memory pressure rises, and whether
 * unattended work may start, under memory pressure or CPU load. Pure, and the only file that applies a threshold or the ladder's order;
 * `SessionProcessWatch` reads the clocks, the keepers, and the memory, and applies what {@link decide} answers.
 */
import type { KeptProcess } from "../keeper-link";
import type { PrivateDeleting } from "../shared/notices";
import type { ProcessSettings } from "../shared/processes";
import { type AutoStop, type LadderEntry, LOAD_HOLD_PER_CORE, LOAD_RELEASE_PER_CORE, type LoadReading, type MemoryReading, type Owner, type Pressure, type StrayReason } from "../shared/resources";
import type { WatchedSession } from "./session-processes";

/** How long an omp no server lists runs before it is ended, whatever the pressure: long enough for a server restart to attach to it. */
export const STRAY_GRACE_MS = 10 * 60_000;
/** How long a stray must have been seen before pressure ends it early: a session's keeper is unlisted while the session starts or attaches. */
export const STRAY_SETTLE_MS = 60_000;
/** How long before a private session's idle stop deletes it the user is told. */
export const PRIVATE_NOTICE_MS = 5 * 60_000;
/** How long every session a process serves must have been idle before pressure stops it. */
const IDLE_PROCESS_MS = 5 * 60_000;
/** The share of the computer's memory the live sessions and their processes may hold before a start discards idle sessions or waits. */
export const ADMIT_MEMORY_SHARE = 0.8;

/** A live session with its clocks and omp's memory. */
export interface PolicySession extends WatchedSession {
	/** Since when it has been idle; now while it is anything else. */
	idleSince: number;
	/** Since when it has been idle and waiting on no subagent or scheduled check; now while it is anything else. */
	settledSince: number;
	memoryBytes: number;
}

/** A job or service of live sessions, which the idle stop and rung 2 stop. */
export interface PolicyItem {
	id: string;
	label: string;
	/** The live sessions it serves: its own session, or every session of its project for a shared service. */
	instanceIds: string[];
	memoryBytes: number;
	startedAt: number;
	shared: boolean;
}

/** An omp no server of this port lists, with why, since when this server has seen it, its keeper's tree's memory, and its session's title. */
export interface PolicyStray extends KeptProcess {
	reason: StrayReason;
	firstSeen: number;
	memoryBytes: number;
	/** The title of the session file its omp holds open, as the Past list names it; `null` when none was found. */
	title: string | null;
}

export interface PolicyInput {
	now: number;
	/** `null` before the first reading, which counts as `unknown`. */
	reading: MemoryReading | null;
	settings: ProcessSettings;
	sessions: readonly PolicySession[];
	items: readonly PolicyItem[];
	strays: readonly PolicyStray[];
	/** The last load reading; `null` before the first, which holds nothing. */
	load: LoadReading | null;
	/** The last decision held unattended work for load, which holds it until the load per core falls under {@link LOAD_RELEASE_PER_CORE}. */
	heldForLoad: boolean;
}

/** One automatic stop, with the owner and memory the stop log records. */
export type Stop = { owner: Owner; memoryBytes: number; because: AutoStop["because"] } & (
	| { kind: "item"; id: string }
	| { kind: "session"; instanceId: string }
	| { kind: "stray"; keeper: KeptProcess }
);

export interface Decision {
	pressure: Pressure;
	/** What to stop now: the idle stops and stray grace first, then the whole ladder under pressure. */
	stops: Stop[];
	/** What pressure stops next, in order: strays, then idle jobs and services. */
	ladder: LadderEntry[];
	/** When the idle stop ends each job or service, by its id; `null` while a session it serves is busy or the idle stop is off. */
	stopsAt: ReadonlyMap<string, number | null>;
	/** The private sessions whose idle stop deletes them within {@link PRIVATE_NOTICE_MS}, which the bell names. */
	warnings: PrivateDeleting[];
	/** Why unattended work waits; `null` when it may start. */
	holdsUnattended: string | null;
	/** It holds unattended work for load, whatever the pressure; the next sample's {@link PolicyInput.heldForLoad}. */
	heldForLoad: boolean;
}

const sessionOwner = (session: PolicySession): Owner => ({ kind: "session", instanceId: session.instanceId, title: session.title, private: session.private });
const itemOwner = (item: PolicyItem): Owner => ({ kind: "process", id: item.id, instanceId: item.instanceIds[0] ?? "", label: item.label });
export const strayOwner = (stray: PolicyStray): Owner => ({ kind: "stray", keeperId: stray.instanceId, port: stray.port, reason: stray.reason, startedAt: stray.startedAt, title: stray.title });

const itemStop = (item: PolicyItem, because: AutoStop["because"]): Stop => ({ kind: "item", id: item.id, owner: itemOwner(item), memoryBytes: item.memoryBytes, because });
const sessionStop = (session: PolicySession, because: AutoStop["because"]): Stop => ({ kind: "session", instanceId: session.instanceId, owner: sessionOwner(session), memoryBytes: session.memoryBytes, because });
const strayStop = (stray: PolicyStray, because: AutoStop["because"]): Stop => {
	const { reason: _reason, firstSeen: _firstSeen, memoryBytes, ...keeper } = stray;
	return { kind: "stray", keeper, owner: strayOwner(stray), memoryBytes, because };
};

const keyOf = (stop: Pick<Stop, "kind"> & ({ id: string } | { instanceId: string } | { keeper: KeptProcess })): string =>
	"id" in stop ? `item ${stop.id}` : "keeper" in stop ? `stray ${stop.keeper.port} ${stop.keeper.instanceId}` : `session ${stop.instanceId}`;

const WAITS: Record<Exclude<Pressure, "normal">, string> = {
	warn: "Memory is under pressure, so unattended work waits until it eases.",
	critical: "Memory pressure is critical, so unattended work waits until it eases.",
	unknown: "Memory pressure could not be read, so unattended work waits until it can.",
};

const LOAD_WAIT = "The computer is busy, so unattended work waits until its load eases.";

const FULL_WAIT = `Sessions hold over ${ADMIT_MEMORY_SHARE * 100}% of memory and none is idle enough to discard, so new work waits until some ends.`;

const PRESSURE_WAIT = "Memory is under pressure and no session is idle enough to discard, so new sessions wait until it eases.";

/** What the live sessions and their jobs and services hold. */
const committedOf = (input: PolicyInput): number => input.sessions.reduce((sum, session) => sum + session.memoryBytes, 0) + input.items.reduce((sum, item) => sum + item.memoryBytes, 0);

/** Whether the live sessions and their processes hold more than {@link ADMIT_MEMORY_SHARE} of the computer's memory. */
const overCommitted = (input: PolicyInput, committed = committedOf(input)): boolean => input.reading !== null && committed > input.reading.totalBytes * ADMIT_MEMORY_SHARE;

/**
 * The sessions a discard may end, oldest settled first: one this server started, not private (its end would delete it),
 * idle with no subagent or scheduled check it waits on, and serving no job or service. A question it waits on keeps it
 * `needs-input`, so it is never idle.
 */
function discardable(input: PolicyInput): PolicySession[] {
	const serving = new Set(input.items.flatMap(item => item.instanceIds));
	return input.sessions
		.filter(session => session.stopsWhenIdle && !session.private && session.status === "idle" && !session.waitsOnWork && !serving.has(session.instanceId))
		.toSorted((a, b) => a.settledSince - b.settledSince);
}

/** Since when `session` has been idle and waiting on nothing: a wait on its work, such as its own background job, restarts the clock. */
const quietSince = (session: PolicySession): number => Math.max(session.idleSince, session.settledSince);

/** When the idle stop ends `item`: the setting's minutes after it started or the last session it serves went quiet; `null` while one of them is busy or waits on its work. */
function idleStopAt(item: PolicyItem, sessions: ReadonlyMap<string, PolicySession>, timeoutMs: number): number | null {
	const serves = item.instanceIds.flatMap(id => sessions.get(id) ?? []);
	if (serves.some(session => session.status !== "idle" || session.waitsOnWork)) return null;
	return Math.max(item.startedAt, ...serves.map(quietSince)) + timeoutMs;
}

/** What pressure at `level` may stop, cheapest loss first, as stops that pressure names. */
function ladderOf(input: PolicyInput, level: "warn" | "critical", sessions: ReadonlyMap<string, PolicySession>): { entry: LadderEntry; stop: Stop }[] {
	const { now } = input;
	const because: Pressure = level;
	const strays = input.strays
		.filter(stray => stray.reason !== "foreign-live" && now - stray.firstSeen >= STRAY_SETTLE_MS)
		.toSorted((a, b) => b.memoryBytes - a.memoryBytes)
		.map(stray => ({ entry: { owner: strayOwner(stray), rung: 0 as const, memoryBytes: stray.memoryBytes }, stop: strayStop(stray, because) }));
	// Rung 1, MCP servers idle in settled sessions, waits on omp starting them lazily.
	const items = input.items
		.filter(item => {
			const serves = item.instanceIds.flatMap(id => sessions.get(id) ?? []);
			return serves.length > 0 && serves.every(session => session.status === "idle" && !session.waitsOnWork && now - quietSince(session) >= IDLE_PROCESS_MS);
		})
		.toSorted((a, b) => b.memoryBytes - a.memoryBytes)
		.map(item => ({ entry: { owner: itemOwner(item), rung: 2 as const, memoryBytes: item.memoryBytes }, stop: itemStop(item, because) }));
	return [...strays, ...items];
}

/**
 * The stops, the ladder, and the admission of one sample. Whatever the pressure, the idle stops run on the settings'
 * timers, a private session included, with a notice {@link PRIVATE_NOTICE_MS} before; and an omp no live server lists is
 * ended after {@link STRAY_GRACE_MS}. Under warn or critical, every stray and idle job or service on the ladder stops at
 * once, so they never hold unattended work; pressure never ends a session, since its user would lose track of it. Under
 * unknown, the ladder stops nothing. Only normal pressure admits unattended work, and only while the one-minute load stays
 * under {@link LOAD_HOLD_PER_CORE} per core, or once held, until it falls under {@link LOAD_RELEASE_PER_CORE}; load stops nothing.
 */
export function decide(input: PolicyInput): Decision {
	const { now, settings } = input;
	const pressure = input.reading?.pressure ?? "unknown";
	const sessions = new Map(input.sessions.map(session => [session.instanceId, session]));
	const stops: Stop[] = [];
	const stopsAt = new Map<string, number | null>();
	const minutes = settings.stopIdleAfterMinutes;
	for (const item of input.items) {
		const at = minutes === null ? null : idleStopAt(item, sessions, minutes * 60_000);
		stopsAt.set(item.id, at);
		if (at !== null && at <= now) stops.push(itemStop(item, "idle"));
	}
	const warnings: Decision["warnings"] = [];
	const hours = settings.stopIdleSessionsAfterHours;
	if (hours !== null) {
		for (const session of input.sessions) {
			if (!session.stopsWhenIdle) continue;
			const deletesAt = session.settledSince + hours * 3_600_000;
			if (deletesAt <= now) stops.push(sessionStop(session, "idle"));
			else if (session.private && deletesAt - PRIVATE_NOTICE_MS <= now) warnings.push({ sessionId: session.sessionId, title: session.title, deletesAt });
		}
	}
	const discardMinutes = settings.discardIdleAfterMinutes;
	if (discardMinutes !== null) {
		const ending = new Set(stops.map(keyOf));
		for (const session of discardable(input)) {
			if (now - session.settledSince >= discardMinutes * 60_000 && !ending.has(keyOf({ kind: "session", instanceId: session.instanceId }))) stops.push(sessionStop(session, "discard"));
		}
	}
	for (const stray of input.strays) if (stray.reason !== "foreign-live" && now - stray.firstSeen >= STRAY_GRACE_MS) stops.push(strayStop(stray, "stray"));

	const stopping = new Set(stops.map(keyOf));
	const ladder = ladderOf(input, pressure === "critical" ? "critical" : "warn", sessions).filter(({ stop }) => !stopping.has(keyOf(stop)));
	if (pressure === "warn" || pressure === "critical") stops.push(...ladder.map(({ stop }) => stop));
	const perCore = input.load ? input.load.average / input.load.cores : 0;
	const heldForLoad = perCore >= (input.heldForLoad ? LOAD_RELEASE_PER_CORE : LOAD_HOLD_PER_CORE);
	const holdsUnattended = pressure !== "normal" ? WAITS[pressure] : overCommitted(input) ? FULL_WAIT : heldForLoad ? LOAD_WAIT : null;
	return { pressure, stops, ladder: ladder.map(({ entry }) => entry), stopsAt, warnings, holdsUnattended, heldForLoad };
}

/** What a start does first: the idle sessions it discards, and why it then waits; `null` when it may start. */
export interface Room {
	discard: Stop[];
	waits: string | null;
}

/**
 * Makes room for a new session. With the live sessions and their processes over {@link ADMIT_MEMORY_SHARE} of memory,
 * it discards {@link discardable} sessions, oldest settled first, until they fit; under warn or critical pressure, it
 * discards every one settled for {@link IDLE_PROCESS_MS}, and at least one. The start waits while the sessions still do
 * not fit, or while pressure stays with nothing to discard. Pressure that cannot be read holds no start the user makes.
 */
export function roomFor(input: PolicyInput): Room {
	const pressure = input.reading?.pressure ?? "unknown";
	const pressured = pressure === "warn" || pressure === "critical";
	let committed = committedOf(input);
	const discard: Stop[] = [];
	for (const session of discardable(input)) {
		const needed = overCommitted(input, committed) || (pressured && (discard.length === 0 || input.now - session.settledSince >= IDLE_PROCESS_MS));
		if (!needed) break;
		discard.push(sessionStop(session, "discard"));
		committed -= session.memoryBytes;
	}
	const waits = overCommitted(input, committed) ? FULL_WAIT : pressured && discard.length === 0 ? PRESSURE_WAIT : null;
	return { discard, waits };
}
