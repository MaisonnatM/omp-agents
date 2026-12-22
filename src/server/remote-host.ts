/**
 * A paired machine's roster row as this server takes it from the machine's socket: every field checked for its kind, the
 * row rebuilt from those fields alone, and anything else dropped. The machine greeted with this server's own build, so
 * the nested values, such as a question or a subagent, have this build's shape and are checked only for being an
 * object, an array, or `null` where the type allows it.
 */
import { isObject } from "../json";
import type { HostStatus, RosterHost } from "../shared/sessions";

type Row = Record<string, unknown>;

const STATUSES: readonly HostStatus[] = ["working", "idle", "needs-input", "unknown"];

const isString = (value: unknown): value is string => typeof value === "string";
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isBoolean = (value: unknown): value is boolean => typeof value === "boolean";
const isStatus = (value: unknown): value is HostStatus => STATUSES.some(status => status === value);

/** The nested value of this build's shape: an object, which the type names. */
const held = <T>(value: unknown): value is T => isObject(value);
const heldList = <T>(value: unknown): value is T[] => Array.isArray(value) && value.every(isObject);
const stringList = (value: unknown): value is string[] => Array.isArray(value) && value.every(isString);

/** A field of the wrong kind, which drops the row. */
class Invalid extends Error {}

/** `value` when `check` holds, else the row is dropped. */
function need<T>(value: unknown, check: (value: unknown) => value is T): T {
	if (!check(value)) throw new Invalid();
	return value;
}

/** `value` when it is `null` or `check` holds, else the row is dropped. */
const needOrNull = <T>(value: unknown, check: (value: unknown) => value is T): T | null => (value === null ? null : need(value, check));

/** The machine's row `value` with `machine: null`, the remote's own, or `null` when any field is missing, of the wrong kind, or the row comes from a machine of the remote's own. */
export function parseRemoteHost(value: unknown): RosterHost | null {
	if (!isObject(value) || value.machine !== null) return null;
	try {
		return parseRow(value);
	} catch (err) {
		if (err instanceof Invalid) return null;
		throw err;
	}
}

function parseRow(row: Row): RosterHost {
	const checked = {
		instanceId: need(row.instanceId, isString),
		pid: need(row.pid, isNumber),
		sessionId: need(row.sessionId, isString),
		sessionName: needOrNull(row.sessionName, isString),
		cwd: need(row.cwd, isString),
		cwdDisplay: need(row.cwdDisplay, isString),
		model: needOrNull(row.model, isString),
		thinkingLevel: needOrNull(row.thinkingLevel, isString),
		context: needOrNull(row.context, held<NonNullable<RosterHost["context"]>>),
		startedAt: need(row.startedAt, isNumber),
		status: need(row.status, isStatus),
		control: need(row.control, held<RosterHost["control"]>),
		agents: need(row.agents, heldList<RosterHost["agents"][number]>),
		requests: need(row.requests, heldList<RosterHost["requests"][number]>),
		queue: need(row.queue, held<RosterHost["queue"]>),
		unread: needOrNull(row.unread, held<NonNullable<RosterHost["unread"]>>),
		lastTurn: needOrNull(row.lastTurn, held<NonNullable<RosterHost["lastTurn"]>>),
		turnWaits: need(row.turnWaits, isBoolean),
		activity: needOrNull(row.activity, isString),
		turnStartedAt: needOrNull(row.turnStartedAt, isNumber),
		scheduledCheck: needOrNull(row.scheduledCheck, held<NonNullable<RosterHost["scheduledCheck"]>>),
		machine: null,
		pullRequests: need(row.pullRequests, heldList<RosterHost["pullRequests"][number]>),
		ship: needOrNull(row.ship, held<NonNullable<RosterHost["ship"]>>),
		// A machine on a dashboard from before land runs sends no land field.
		land: needOrNull(row.land ?? null, held<NonNullable<RosterHost["land"]>>),
		issues: need(row.issues, stringList),
		arenas: need(row.arenas, heldList<RosterHost["arenas"][number]>),
		worktree: needOrNull(row.worktree, isString),
		branch: needOrNull(row.branch, held<NonNullable<RosterHost["branch"]>>),
		workspace: needOrNull(row.workspace, held<NonNullable<RosterHost["workspace"]>>),
		gone: need(row.gone, isBoolean),
	};
	if (row.source === "terminal") return { ...checked, source: "terminal", participants: need(row.participants, isNumber), relayConnected: need(row.relayConnected, isBoolean) };
	if (row.source !== "dashboard") throw new Invalid();
	type Dashboard = Extract<RosterHost, { source: "dashboard" }>;
	return {
		...checked,
		source: "dashboard",
		thinkingLevels: need(row.thinkingLevels, stringList),
		switching: need(row.switching, isBoolean),
		fast: needOrNull(row.fast, held<NonNullable<Dashboard["fast"]>>),
		compaction: need(row.compaction, held<Dashboard["compaction"]>),
		advisor: needOrNull(row.advisor, held<NonNullable<Dashboard["advisor"]>>),
		goal: need(row.goal, held<Dashboard["goal"]>),
		// A machine on a dashboard from before loops sends no loop field.
		loop: needOrNull(row.loop ?? null, held<NonNullable<Dashboard["loop"]>>),
		private: need(row.private, isBoolean),
		...(row.firstPrompt === undefined ? {} : { firstPrompt: need(row.firstPrompt, isString) }),
	};
}
