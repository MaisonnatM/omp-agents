/**
 * The Pipeline page: every running session with a /ship run or a land run, as a card holding the row of its stages, the
 * furthest first. A bracket under the row joins each stage the run went back from to the stage it went back to. A card
 * opens its session as a sidebar row does.
 */
import { type CSSProperties, useMemo } from "react";
import { SHIP_LABEL, type ShipWork } from "../../../src/shared/sessions";
import { workspaceName } from "../../../src/shared/workspaces";
import { Badge, type BadgeColor } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { plural } from "../../labels";
import { PAGE_ICON } from "../../page-icons";
import { type CurrentTone, type PipelineCard, type PipelineReturn, pipelineOf, spanOf } from "../../pipeline-model";
import { workspaceOf } from "../../sessions";
import { Age } from "../age";
import { RunningSessionsPage, type RunningSessionsProps, SessionCardButton } from "../running-sessions-page";
import { ROW_END } from "../session-row";

export function PipelinePage({ hosts, connected, rosterError }: RunningSessionsProps) {
	const { cards, idle } = useMemo(() => pipelineOf(hosts), [hosts]);
	return (
		<RunningSessionsPage
			title="Pipeline"
			meta={`${plural(hosts.length, "running session", "running sessions")} · ${cards.length} shipping or landing`}
			connected={connected}
			rosterError={rosterError}
			icon={PAGE_ICON.pipeline}
			empty={cards.length === 0 ? { title: "No session is shipping or landing", description: "Every running session with a /ship run or a land run shows here, with the stage it is at and each time it went back." } : null}
		>
			{cards.map(card => (
				<Card key={card.host.instanceId} card={card} />
			))}
			{idle > 0 && <p className="px-1 text-xs text-muted-foreground">{plural(idle, "running session is", "running sessions are")} not shipping or landing.</p>}
		</RunningSessionsPage>
	);
}

/** The work pill's color: red for failing CI, which blocks the merge, else orange. */
const WORK_COLOR: Record<ShipWork, BadgeColor> = { rebase: "orange", fix_comments: "orange", fix_ci: "red", reply_needed: "orange" };

/** How a stage looks once passed, still ahead, and as the current one by its tone. */
const DONE = "border-border bg-muted text-foreground";
const FUTURE = "border-border bg-card text-muted-foreground/60";
const CURRENT: Record<CurrentTone, string> = {
	working: "border-info/50 bg-info-surface text-info-foreground font-medium",
	work: "border-warning/50 bg-warning-surface text-warning-foreground font-medium",
	merged: "border-success/50 bg-success/10 text-success-foreground font-medium",
};

/** The room on either side of a stage, half the room between two. */
const GUTTER_PX = 3;
/**
 * The stages and the brackets share a grid of two columns per stage, so a stage's middle is a grid line a bracket can
 * end on; the row's negative margin takes back the gutter at its edges.
 */
const halfColumns = (stages: number): CSSProperties => ({ display: "grid", gridTemplateColumns: `repeat(${stages * 2}, minmax(0, 1fr))`, marginInline: -GUTTER_PX });
const STAGE_GUTTER: CSSProperties = { marginInline: GUTTER_PX };
/** A bracket label's line height; each lane drops that and a gap further, so labels in neighbouring lanes never touch. */
const LABEL_PX = 12;
const LANE_PX = LABEL_PX + 6;
const LINE_PX = 1.5;
/** Half the width of the arrowhead on the stage a bracket goes back to. */
const ARROW_PX = 3.5;
const ARROW: CSSProperties = { left: -(ARROW_PX + LINE_PX / 2), top: -ARROW_PX, borderLeftWidth: ARROW_PX, borderRightWidth: ARROW_PX, borderBottomWidth: ARROW_PX * 1.5 };
const ON_LINE: CSSProperties = { lineHeight: `${LABEL_PX}px`, bottom: 0, transform: "translate(-50%, 50%)" };
const UNDER_LINE: CSSProperties = { lineHeight: `${LABEL_PX}px`, top: "100%", marginTop: LINE_PX + 1, transform: "translateX(-50%)" };

/** A session's card: its line with its live work, pull request, issue, and returns, then the row of its stages and the brackets of its returns under it. */
function Card({ card: { host, run, stages, stage, tone, returns, wentBack, lanes } }: { card: PipelineCard }) {
	const { work, pr, issue } = run.kind === "ship" ? run.ship : {};
	const columns = halfColumns(stages.length);
	return (
		<SessionCardButton
			host={host}
			control="pipeline.open"
			facts={{ text: workspaceName(workspaceOf(host).cwdDisplay) }}
			badge={
				<span className="flex items-center gap-1.5">
					{work && (
						<Badge size="compact" color={WORK_COLOR[work]} emphasis="strong">
							{SHIP_LABEL[work]}
						</Badge>
					)}
					{pr && <Badge size="compact">#{pr}</Badge>}
					{issue && (
						<Badge size="compact" variant="dot">
							{issue}
						</Badge>
					)}
					{wentBack > 0 && (
						<Badge size="compact" color="orange">
							Went back {wentBack}×
						</Badge>
					)}
				</span>
			}
			end={<Age at={host.startedAt} compact className={ROW_END} />}
			className="gap-2.5 px-3.5 pt-3 pb-2"
		>
			{/* The stages keep a readable width; a narrow window scrolls the row, and the brackets with it. */}
			<span className="-mx-1 block overflow-x-auto px-1">
				<span className={cn("flex flex-col gap-2.5", run.kind === "ship" && "min-w-[720px]")}>
					<span style={columns}>
						{stages.map((label, index) =>
							index < stage ? (
								<Stage key={label} label={label} note="done" look={DONE} />
							) : index === stage ? (
								<Stage key={label} label={label} note={work ? SHIP_LABEL[work] : null} look={CURRENT[tone]} />
							) : (
								<Stage key={label} label={label} note={null} look={FUTURE} />
							),
						)}
					</span>
					{lanes > 0 && (
						<span style={{ ...columns, height: lanes * LANE_PX + LABEL_PX / 2 }}>
							<span className="sr-only">{returns.map(back => `Went back ${back.count}× from ${stages[back.from]} to ${stages[back.to]}, ${back.reason}.`).join(" ")}</span>
							{returns.map(back => (
								<Bracket key={`${back.from}-${back.to}-${back.reason}`} back={back} />
							))}
						</span>
					)}
				</span>
			</span>
		</SessionCardButton>
	);
}

/** One stage's box: its name, then `note`, or an empty line that keeps the boxes one height. */
function Stage({ label, note, look }: { label: string; note: string | null; look: string }) {
	return (
		<span className={cn("col-span-2 flex min-w-0 flex-col rounded-lg border px-2 py-1.5 text-xs", look)} style={STAGE_GUTTER}>
			<span className="line-clamp-2 leading-tight">{label}</span>
			<span className={cn("mt-auto truncate pt-0.5 text-[11px] font-normal opacity-70", note === null && "invisible")}>{note ?? "–"}</span>
		</span>
	);
}

/**
 * One return's bracket: down from the stage it left, across, and up to the stage it went back to, labelled with its
 * count and reason on its line, or under it when the bracket spans one stage and is narrower than its label.
 */
function Bracket({ back }: { back: PipelineReturn }) {
	const style: CSSProperties = { gridColumn: `${back.to * 2 + 2} / ${back.from * 2 + 2}`, gridRow: 1, height: (back.lane + 1) * LANE_PX, borderWidth: `0 ${LINE_PX}px ${LINE_PX}px` };
	return (
		<span aria-hidden className={cn("relative self-start rounded-b-xl border-warning", back.count === 1 ? "border-dashed" : "border-solid")} style={style}>
			<span className="absolute block size-0 border-solid border-x-transparent border-t-transparent border-b-warning" style={ARROW} />
			{/* The label hides the line under it: the card's fill, and its hover fill over that, as the card shows them. */}
			<span className="absolute left-1/2 bg-card whitespace-nowrap" style={spanOf(back) === 1 ? UNDER_LINE : ON_LINE}>
				<span className="block px-1 text-[10px] text-muted-foreground group-hover:bg-hover/50">
					<span className="font-medium text-warning-foreground">×{back.count}</span> {back.reason}
				</span>
			</span>
		</span>
	);
}
