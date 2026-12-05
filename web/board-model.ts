/** The Board page's columns: every running session, grouped by what its dot says of it. */
import type { RosterHost } from "../src/shared/sessions";
import { type RowStatus, rowStatusOf } from "./attention";

/** A column of the Board, the {@link RowStatus}es it holds, and the sessions in it, each with its status. */
export interface BoardColumn {
	key: "asks" | "review" | "working" | "waiting" | "idle";
	label: string;
	cards: { host: RosterHost; status: RowStatus }[];
}

/** The columns in their order, left to right: what needs you first, then what runs, then what rests. */
const COLUMNS: readonly { key: BoardColumn["key"]; label: string; statuses: readonly RowStatus[] }[] = [
	{ key: "asks", label: "Asks you", statuses: ["needs-input"] },
	{ key: "review", label: "To review", statuses: ["unread"] },
	{ key: "working", label: "Working", statuses: ["working"] },
	{ key: "waiting", label: "Waiting", statuses: ["awaiting-subagents", "awaiting-scheduled"] },
	{ key: "idle", label: "Idle", statuses: ["read", "unknown"] },
];

/** When `host` began to wait in its column: a turn you have not read, from its end; anything else, from the session's start. */
const sinceOf = (host: RosterHost, status: RowStatus): number => (status === "unread" && host.unread ? host.unread.at : host.startedAt);

/** Every column of the Board, in order, an empty one included, each holding its sessions from `hosts`, the one waiting longest first. */
export function boardColumns(hosts: readonly RosterHost[]): BoardColumn[] {
	const columns = COLUMNS.map(({ key, label }): BoardColumn => ({ key, label, cards: [] }));
	for (const host of hosts) {
		const status = rowStatusOf(host);
		columns[COLUMNS.findIndex(column => column.statuses.includes(status))]!.cards.push({ host, status });
	}
	for (const column of columns) column.cards.sort((a, b) => sinceOf(a.host, a.status) - sinceOf(b.host, b.status));
	return columns;
}
