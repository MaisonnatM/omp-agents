/** The Board page's columns: every running session, grouped by what its dot says of it. */
import type { RosterHost } from "../src/shared/sessions";
import { type RowStatus, rowStatusOf } from "./attention";
import { plainLine } from "./plain-line";

type ColumnKey = "asks" | "review" | "working" | "waiting" | "idle";

/** A column of the Board, and the sessions in it, each with its status and the time its card shows and its column sorts by. */
export interface BoardColumn {
	key: ColumnKey;
	label: string;
	cards: { host: RosterHost; status: RowStatus; since: number }[];
}

/** The columns in their order, left to right: what needs you first, then what runs, then what rests. */
const COLUMNS: readonly { key: ColumnKey; label: string }[] = [
	{ key: "asks", label: "Asks you" },
	{ key: "review", label: "To review" },
	{ key: "working", label: "Working" },
	{ key: "waiting", label: "Waiting" },
	{ key: "idle", label: "Idle" },
];

/** The column each status puts a session in. */
const COLUMN_OF: Record<RowStatus, ColumnKey> = {
	"needs-input": "asks",
	unread: "review",
	working: "working",
	"awaiting-subagents": "waiting",
	"awaiting-scheduled": "waiting",
	read: "idle",
	unknown: "idle",
};

/**
 * The time a card shows: a turn you have not read, from its end; a working session, from its turn's start; anything
 * else from the session's start, a question included, since the roster carries no time it was asked.
 */
function sinceOf(host: RosterHost, status: RowStatus): number {
	if (status === "unread" && host.unread) return host.unread.at;
	if (status === "working") return host.turnStartedAt ?? host.startedAt;
	return host.startedAt;
}

/** What a card says under its name: the question a session asks, what a working one does, else the first line of its last reply; `null` when it has none. */
export function cardText(host: RosterHost, status: RowStatus): string | null {
	const text = status === "needs-input" ? host.requests[0]?.title : status === "working" ? host.activity : (host.unread?.reply ?? host.lastTurn?.reply);
	return text ? plainLine(text) || null : null;
}

/** Every column of the Board, in order, an empty one included, each holding its sessions from `hosts`, the earliest `since` first. */
export function boardColumns(hosts: readonly RosterHost[]): BoardColumn[] {
	const columns = new Map(COLUMNS.map(({ key, label }): [ColumnKey, BoardColumn] => [key, { key, label, cards: [] }]));
	for (const host of hosts) {
		const status = rowStatusOf(host);
		columns.get(COLUMN_OF[status])?.cards.push({ host, status, since: sinceOf(host, status) });
	}
	const ordered = [...columns.values()];
	for (const column of ordered) column.cards.sort((a, b) => a.since - b.since);
	return ordered;
}
