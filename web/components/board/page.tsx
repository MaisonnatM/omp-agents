/**
 * The Board page: every running session of every Workspace at a glance, as a card in the column of its status, from
 * what asks you on the left to what rests on the right. The columns share the page's width, and scroll sideways once
 * too narrow to read. A card opens its session as a sidebar row does.
 */
import { useMemo } from "react";
import { workspaceName } from "../../../src/shared/workspaces";
import { type BoardColumn, boardColumns } from "../../board-model";
import { plural } from "../../labels";
import { PAGE_ICON } from "../../page-icons";
import { workspaceOf } from "../../sessions";
import { Age } from "../age";
import { CountPill } from "../count-pill";
import { RunningSessionsPage, type RunningSessionsProps, SessionCardButton } from "../running-sessions-page";
import { ROW_END } from "../session-row";

export function BoardPage({ hosts, connected, rosterError }: RunningSessionsProps) {
	const columns = useMemo(() => boardColumns(hosts), [hosts]);
	return (
		<RunningSessionsPage
			title="Board"
			meta={plural(hosts.length, "running conversation", "running conversations")}
			connected={connected}
			rosterError={rosterError}
			icon={PAGE_ICON.board}
			empty={hosts.length === 0 ? { title: "No conversations are running", description: "Every running conversation of every Workspace shows here, in the column of its status." } : null}
			className="h-full"
		>
			<div className="flex min-h-0 flex-1 gap-3 overflow-x-auto">
				{columns.map(column => (
					<Column key={column.key} column={column} />
				))}
			</div>
		</RunningSessionsPage>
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

/** A session's card: its row's line, with the time its column sorts by, then its Workspace; what it does while it works shows in its tooltip, as on its sidebar row. */
function Card({ host, since }: BoardColumn["cards"][number]) {
	return (
		<SessionCardButton host={host} control="board.open" facts={null} end={<Age at={since} compact className={ROW_END} />} className="gap-1 p-2">
			<span className="truncate text-xs text-muted-foreground">{workspaceName(workspaceOf(host).cwdDisplay)}</span>
		</SessionCardButton>
	);
}
