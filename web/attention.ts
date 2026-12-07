/** Which live sessions need you, and the alerts they raise, for the desktop app's Dock badge and the session notifications. */
import type { SessionAlert } from "../src/shared/desktop-bridge";
import { awaitsScheduled, awaitsSubagents, hashForSession, type RosterHost, type Stop, stopOf, type UnreadTurn, type View } from "../src/shared/sessions";
import type { DashboardState } from "./dashboard-state";
import { hostLabel } from "./labels";

/** What a session waits on you for now: its {@link Stop}, its ended turn only while you have not looked at it since; `null` while it does not need you. */
export type Wait = Exclude<Stop, { kind: "turn-ended" }> | { kind: "turn"; turn: UnreadTurn };

export function waitOf(host: RosterHost): Wait | null {
	const stop = stopOf(host);
	if (stop && stop.kind !== "turn-ended") return stop;
	// An unread turn counts even while omp has not said it is idle, as for a terminal session that reports no busy state.
	return host.unread && !awaitsSubagents(host) && !awaitsScheduled(host) ? { kind: "turn", turn: host.unread } : null;
}

/** Whether live session `host` needs you: it asks you something, or it ended a turn you have not looked at since and waits on no subagent or scheduled check. */
export const needsYou = (host: RosterHost): boolean => waitOf(host) !== null;

/** What `wait` is about, named across roster pushes: the question's id, the turn's end time, or a bare `input`. */
export function waitKey(wait: Wait): string {
	if (wait.kind === "ask") return `ask/${wait.request.id}`;
	return wait.kind === "turn" ? `turn/${wait.turn.at}` : "input";
}

/**
 * What a live session's dot says of it wherever it shows: whether it needs you, from `waitOf`, before its raw status.
 * `unread` is a finished turn you have not looked at, `read` one you have, and `working` a turn in progress; a session
 * waiting on its subagents or on a scheduled check, from `awaitsSubagents` and `awaitsScheduled`, needs nothing from you,
 * and neither does an `asleep` one, which holds its first prompt until memory frees up.
 */
export type RowStatus = "needs-input" | "unread" | "read" | "working" | "awaiting-subagents" | "awaiting-scheduled" | "asleep" | "unknown";

/** `host`'s {@link RowStatus}: asleep before anything, since it has not started its first turn, then a question, then a turn you have not read, then what it waits on, then whether it still works. */
export function rowStatusOf(host: RosterHost): RowStatus {
	if (host.asleep) return "asleep";
	const wait = waitOf(host);
	if (wait) return wait.kind === "turn" ? "unread" : "needs-input";
	if (awaitsSubagents(host)) return "awaiting-subagents";
	if (awaitsScheduled(host)) return "awaiting-scheduled";
	return host.status === "idle" ? "read" : host.status;
}

/** The statuses a group of sessions shows on its label, most urgent first: a question, then a turn you have not read, then a turn in progress. */
export type Rollup = Extract<RowStatus, "needs-input" | "unread" | "working">;
const ROLLUP: readonly Rollup[] = ["needs-input", "unread", "working"];

/** What a {@link Rollup} dot says of its group, in its tooltip and to a screen reader. */
export const ROLLUP_LABELS: Record<Rollup, string> = {
	"needs-input": "A session asks you something",
	unread: "A session finished a turn you have not read",
	working: "A session is working",
};

/** What a group of live sessions shows on its label: how many wait on you, and its most urgent {@link Rollup}, `null` when none asks, waits unread, or works. */
export interface GroupAttention {
	waiting: number;
	rollup: Rollup | null;
}

export function groupAttention(hosts: readonly RosterHost[]): GroupAttention {
	const statuses = hosts.map(rowStatusOf);
	// `needsYou` holds exactly when the row's status is a question or an unread turn.
	const waiting = statuses.filter(status => status === "needs-input" || status === "unread").length;
	return { waiting, rollup: ROLLUP.find(status => statuses.includes(status)) ?? null };
}

/** A session's {@link Wait} as an alert tells it. A question and a turn carry a key that names them across roster pushes; the bare wait has none. */
type Moment = { kind: "ask" | "turn"; key: string; body: string } | { kind: "input"; body: string };

function momentOf(host: RosterHost): Moment | null {
	const wait = waitOf(host);
	if (!wait) return null;
	switch (wait.kind) {
		case "ask": {
			const { request } = wait;
			return { kind: "ask", key: waitKey(wait), body: request.kind === "confirm" ? `${request.title}\n${request.message}` : request.title };
		}
		case "input":
			return { kind: "input", body: "Waits for your input." };
		case "turn":
			return { kind: "turn", key: waitKey(wait), body: wait.turn.reply ?? "Finished its turn." };
		default: {
			const unhandled: never = wait;
			return unhandled;
		}
	}
}

/**
 * What the page knows of one live session. `wait` is the episode it is in: `null` while it does not need you, `"input"`
 * while the episode showed only a wait with no question, and `"told"` once it showed a question or a turn. `heard` holds
 * the keys of the questions and turns found or raised, which stay heard while the session lives.
 */
interface Watch {
	wait: "input" | "told" | null;
	heard: ReadonlySet<string>;
}

/** The live sessions this page has seen, by instance id. */
export type Attention = ReadonlyMap<string, Watch>;

/** Whether `moment` of a session the page has seen as `seen` raises an alert. */
function raises(seen: Watch, moment: Moment): boolean {
	switch (moment.kind) {
		case "input":
			return seen.wait === null;
		case "ask":
			// A question that details the bare wait already raised or found is the same episode.
			return seen.wait !== "input" && !seen.heard.has(moment.key);
		case "turn":
			return !seen.heard.has(moment.key);
		default: {
			const unhandled: never = moment;
			return unhandled;
		}
	}
}

/** One alert `attend` raises, and whether a finished turn raised it rather than a question or a wait. */
export interface Raised {
	alert: SessionAlert;
	turn: boolean;
}

/**
 * The alerts that `hosts`, the sessions on the roster now, raise after `before`, and what the page knows from now on.
 * A session the page sees for the first time raises nothing, so what already waited when the page loaded, or before a
 * terminal session joined, stays quiet; a session that came to need you since the page saw it not needing you raises.
 */
export function attend(before: Attention, hosts: readonly RosterHost[]): { raise: Raised[]; attention: Attention } {
	const raise: Raised[] = [];
	const attention = new Map<string, Watch>();
	for (const host of hosts) {
		const seen = before.get(host.instanceId);
		const moment = momentOf(host);
		const heard = seen?.heard ?? new Set<string>();
		if (!moment) {
			attention.set(host.instanceId, { wait: null, heard });
			continue;
		}
		if (seen && raises(seen, moment)) raise.push({ alert: { hash: hashForSession(host.sessionId), title: hostLabel(host), body: moment.body }, turn: moment.kind === "turn" });
		if (moment.kind === "input") attention.set(host.instanceId, { wait: seen?.wait ?? "input", heard });
		else attention.set(host.instanceId, { wait: "told", heard: heard.has(moment.key) ? heard : new Set([...heard, moment.key]) });
	}
	return { raise, attention };
}

/**
 * The views on screen: only the focused pane while it is maximized, and none under a page or a `#session/<id>` link,
 * which opens its session over the panes it replaces.
 */
export function shownViews({ cover, layout }: Pick<DashboardState, "cover" | "layout">): View[] {
	if (cover) return [];
	return layout.maximized ? layout.panes.slice(layout.focus, layout.focus + 1) : layout.panes;
}

/** The live sessions among `shown`, the views on screen, that ended a turn you had not seen: showing them in a focused window reads it. */
export function unreadShown(hosts: readonly RosterHost[], shown: readonly View[]): string[] {
	const ids = new Set(shown.flatMap(view => (view.kind === "live" && view.agentId === null ? [view.instanceId] : [])));
	return hosts.filter(host => host.unread !== null && ids.has(host.instanceId)).map(host => host.instanceId);
}
