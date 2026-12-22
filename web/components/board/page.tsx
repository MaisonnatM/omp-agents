/**
 * The Board page: every running session of every Workspace at a glance, as a card in the column of its status, from
 * what asks you on the left to what rests on the right. The columns that hold cards share the page's width, an empty one
 * keeps only its name's, and they scroll sideways once too narrow to read; on a phone they stack, without the empty ones.
 * A card says what its session asks, does, or last replied, and opens it as a sidebar row does.
 */
import { useMemo } from "react";
import { workspaceName } from "../../../src/shared/workspaces";
import { cn } from "@/lib/utils";
import { type BoardColumn, boardColumns, cardText } from "../../board-model";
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
			meta={plural(hosts.length, "running session", "running sessions")}
			connected={connected}
			rosterError={rosterError}
			icon={PAGE_ICON.board}
			empty={hosts.length === 0 ? { title: "No sessions are running", description: "Every running session of every Workspace shows here, in the column of its status." } : null}
			className="h-full pb-0 max-phone:pb-6"
		>
			<div className="flex min-h-0 flex-1 items-start gap-4 overflow-x-auto max-phone:flex-col max-phone:items-stretch max-phone:gap-5 max-phone:overflow-x-visible">
				{columns.map(column => (
					<Column key={column.key} column={column} />
				))}
			</div>
		</RunningSessionsPage>
	);
}

function Column({ column: { label, cards } }: { column: BoardColumn }) {
	return (
		<section
			aria-label={`${label}, ${cards.length}`}
			className={cn("flex flex-col gap-2 pb-6 max-phone:pb-0", cards.length === 0 ? "w-28 shrink-0 max-phone:hidden" : "min-w-50 max-w-lg flex-1 basis-0 max-phone:max-w-none max-phone:min-w-0 max-phone:flex-none")}
		>
			<h3 className="flex items-center gap-2 px-1 text-sm font-medium">
				{label}
				<CountPill count={cards.length} />
			</h3>
			{cards.length === 0 ? <p className="px-1 text-xs text-muted-foreground">None</p> : cards.map(card => <Card key={card.host.instanceId} {...card} />)}
		</section>
	);
}

/** A session's card: its row's line, with the time its column sorts by, then what it says, darker while it waits on you, then its Workspace. */
function Card({ host, status, since }: BoardColumn["cards"][number]) {
	const text = cardText(host, status);
	const yours = status === "needs-input" || status === "unread";
	return (
		<SessionCardButton host={host} control="board.open" facts={null} end={<Age at={since} compact className={ROW_END} />} className="gap-1.5 p-3">
			{text && <span className={cn("line-clamp-3 text-xs/4.5 text-pretty break-words", yours ? "text-foreground/80" : "text-muted-foreground")}>{text}</span>}
			<span className="truncate text-xs text-muted-foreground">{workspaceName(workspaceOf(host).cwdDisplay)}</span>
		</SessionCardButton>
	);
}
