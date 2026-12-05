/**
 * The Board page: every running session of every Workspace at a glance, as a card in the column of its status, from
 * what asks you on the left to what rests on the right. The columns share the page's width, and scroll sideways once
 * too narrow to read. A card opens its session as a sidebar row does.
 */
import { useMemo } from "react";
import type { RosterHost, View } from "../../../src/shared/sessions";
import { workspaceName } from "../../../src/shared/workspaces";
import { type BoardColumn, boardColumns } from "../../board-model";
import { hostLabel, modeOf } from "../../labels";
import { workspaceOf } from "../../sessions";
import { Age } from "../age";
import { CountPill } from "../count-pill";
import { useDashboardActions } from "../dashboard-context";
import { PageFrame } from "../list-page";
import { ROW_END } from "../session-row";
import { StatusDot } from "../status-dot";

export function BoardPage({ hosts }: { hosts: RosterHost[] }) {
	const columns = useMemo(() => boardColumns(hosts), [hosts]);
	return (
		<PageFrame title="Board" meta={`${hosts.length} running ${hosts.length === 1 ? "session" : "sessions"}`}>
			<div className="flex h-full gap-3 overflow-x-auto p-6 max-phone:p-3">
				{columns.map(column => (
					<Column key={column.key} column={column} />
				))}
			</div>
		</PageFrame>
	);
}

function Column({ column: { label, cards } }: { column: BoardColumn }) {
	return (
		<section aria-label={`${label}, ${cards.length}`} className="flex min-w-44 flex-1 basis-0 flex-col gap-2">
			<h3 className="flex items-center gap-2 px-1 text-sm font-medium">
				{label}
				<CountPill count={cards.length} />
			</h3>
			{cards.length === 0 ? <p className="px-1 text-xs text-muted-foreground">None</p> : cards.map(({ host, status }) => <Card key={host.instanceId} host={host} status={status} />)}
		</section>
	);
}

function Card({ host, status }: BoardColumn["cards"][number]) {
	const { open } = useDashboardActions();
	const view: View = { kind: "live", instanceId: host.instanceId, agentId: null };
	const activity = status === "working" ? host.activity : null;
	return (
		<button
			type="button"
			onClick={event => open(view, modeOf(event))}
			className="flex w-full flex-col gap-1 rounded-lg border border-border bg-card p-2 text-left text-sm transition-colors hover:bg-hover/50"
		>
			<span className="flex min-w-0 items-baseline gap-2">
				<span className="contents *:self-center">
					<StatusDot status={status} />
				</span>
				<span className="truncate text-foreground">{hostLabel(host)}</span>
				<Age at={host.turnStartedAt ?? host.startedAt} compact className={ROW_END} />
			</span>
			<span className="truncate text-xs text-muted-foreground">{workspaceName(workspaceOf(host).cwdDisplay)}</span>
			{activity && <span className="truncate text-xs text-muted-foreground">{activity}</span>}
		</button>
	);
}
