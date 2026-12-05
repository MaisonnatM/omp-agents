/**
 * The Board page: every running session of every Workspace at a glance, as a card in the column of its status, from
 * what asks you on the left to what rests on the right. The columns share the page's width, and scroll sideways once
 * too narrow to read. A card opens its session as a sidebar row does.
 */
import { IconExclamationCircle } from "central-icons";
import { useMemo } from "react";
import type { RosterHost } from "../../../src/shared/sessions";
import { workspaceName } from "../../../src/shared/workspaces";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { activityControl } from "../../activity";
import { type BoardColumn, boardColumns } from "../../board-model";
import { modeOf } from "../../labels";
import { PAGE_ICON } from "../../page-icons";
import { workspaceOf } from "../../sessions";
import { Age } from "../age";
import { CountPill } from "../count-pill";
import { useDashboardActions } from "../dashboard-context";
import { Callout } from "../integrations/integration-row";
import { PageFrame } from "../list-page";
import { HostStatus, ROW_END, RowLine, RowTooltip, useHostFacts } from "../session-row";

interface BoardPageProps {
	/** Every running session, of every Workspace. */
	hosts: RosterHost[];
	/** The page reaches the server; until it first does, it knows no session. */
	connected: boolean;
	/** Why the server could not read the session registry, `null` when it could. */
	rosterError: string | null;
}

export function BoardPage({ hosts, connected, rosterError }: BoardPageProps) {
	const columns = useMemo(() => boardColumns(hosts), [hosts]);
	const error = rosterError && (
		<Callout tone="warning" icon={IconExclamationCircle}>
			Registry error: {rosterError}
		</Callout>
	);
	const count = `${hosts.length} running ${hosts.length === 1 ? "session" : "sessions"}`;
	return (
		<PageFrame title="Board" meta={connected ? count : `Not connected · ${count}`}>
			{hosts.length === 0 ? (
				<Empty className="mx-auto max-w-lg px-6 py-16">
					<EmptyHeader>
						<EmptyMedia variant="icon">
							<PAGE_ICON.board />
						</EmptyMedia>
						<EmptyTitle>{connected ? "No sessions are running" : "Loading"}</EmptyTitle>
						<EmptyDescription>{connected ? "Every running session of every Workspace shows here, in the column of its status." : "Reading your running sessions."}</EmptyDescription>
					</EmptyHeader>
					{error}
				</Empty>
			) : (
				<div className="flex h-full flex-col gap-3 p-6 max-phone:p-3">
					{error}
					<div className="flex min-h-0 flex-1 gap-3 overflow-x-auto">
						{columns.map(column => (
							<Column key={column.key} column={column} />
						))}
					</div>
				</div>
			)}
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
			{cards.length === 0 ? <p className="px-1 text-xs text-muted-foreground">None</p> : cards.map(card => <Card key={card.host.instanceId} {...card} />)}
		</section>
	);
}

/** A session's card: its row's line, with the time its column sorts by, then its Workspace and what it does while it works. */
function Card({ host, since }: BoardColumn["cards"][number]) {
	const { open } = useDashboardActions();
	const { view, label, status, activity, details } = useHostFacts(host);
	return (
		<RowTooltip details={details} split={false} side="bottom">
			<button
				{...activityControl("board.open")}
				type="button"
				onClick={event => open(view, modeOf(event))}
				className="flex w-full flex-col gap-1 rounded-lg border border-border bg-card p-2 text-left text-sm transition-colors hover:bg-hover/50"
			>
				<RowLine dot={<HostStatus host={host} status={status} />} label={label} facts={null} end={<Age at={since} compact className={ROW_END} />} />
				<span className="truncate text-xs text-muted-foreground">{workspaceName(workspaceOf(host).cwdDisplay)}</span>
				{activity && <span className="truncate text-xs text-muted-foreground">{activity}</span>}
			</button>
		</RowTooltip>
	);
}
