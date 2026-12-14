/** A routine's line in the Routines page's sidebar, and what the open routine shares with it: when it runs next, where its last run stands, and its menu. */
import { IconDotGrid1x3Horizontal, IconPencil, IconTrashCan } from "central-icons";
import { type Routine, runsHere } from "../../../src/routines";
import { workspaceName } from "../../../src/shared/workspaces";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem, MenuLinkItem } from "@/components/ui/menu";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { activityControl } from "../../activity";
import { hashForRoutines } from "../../routing";
import { nextRunWords, runHealth, scheduledRunAt, schedulesWords } from "../../routines-model";
import { useCountdownNow } from "../../use-minute";
import { ShimmerText } from "../shimmer-text";
import { RoutineFace } from "./routine-face";

/** When the routine runs next, counting down each second once that is under an hour away. */
export function NextRun({ routine }: { routine: Routine }) {
	const now = useCountdownNow(scheduledRunAt(routine));
	return <span className="tabular-nums">{nextRunWords(routine, now)}</span>;
}

/** Where `key` moves focus from `index` among `count` items laid out along `axis`; `null` for a key that moves none. */
export function stepIndex(key: string, index: number, count: number, axis: "x" | "y"): number | null {
	const [back, forth] = axis === "x" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
	const next: Record<string, number> = { [back]: Math.max(0, index - 1), [forth]: Math.min(count - 1, index + 1), Home: 0, End: count - 1 };
	return next[key] ?? null;
}

/** Where the routine's last run stands: `held`, queued while the server holds it from starting for `reason`; under way; queued; or none of these. */
export type RunState = { kind: "held"; reason: string } | { kind: "running" } | { kind: "queued" } | { kind: "idle" };

export function runState(routine: Routine, held: string | null, pending: boolean): RunState {
	// The server holds this routine's queued run from starting while unattended work waits, which says so instead of Running….
	if (held !== null && routine.runs.some(run => run.outcome.kind === "queued")) return { kind: "held", reason: held };
	const health = routine.runs[0] && runHealth(routine.runs[0]);
	if (pending || health === "running") return { kind: "running" };
	return health === "waiting" ? { kind: "queued" } : { kind: "idle" };
}

/** What a routine's run that is not idle says it does: waits, with why in its tooltip, runs, or is queued. */
export function RunWords({ state }: { state: Exclude<RunState, { kind: "idle" }> }) {
	switch (state.kind) {
		case "held":
			return (
				<Tooltip content={state.reason}>
					<span>Waiting for memory: {state.reason}</span>
				</Tooltip>
			);
		case "running":
			return <ShimmerText>Running…</ShimmerText>;
		case "queued":
			return <>Queued</>;
		default: {
			const unhandled: never = state;
			return unhandled;
		}
	}
}

interface RoutineListItemProps {
	routine: Routine;
	/** The Workspace the sidebar lists, `null` for every Workspace, which the line then names. */
	filter: string | null;
	/** Why the server holds the queued runs from starting, such as memory pressure; `null` when it does not. */
	held: string | null;
	open: boolean;
}

/** The routine's line in the sidebar: its face, grey and faded while it does not run here, its name, and when it runs or that it runs now; it opens the routine on the right. */
export function RoutineListItem({ routine, filter, held, open }: RoutineListItemProps) {
	const { id, workspace, name } = routine;
	const here = runsHere(routine);
	const state = runState(routine, held, false);
	const failed = state.kind === "idle" && routine.runs[0] !== undefined && runHealth(routine.runs[0]) === "failed";
	return (
		<li>
			<a
				data-routine-name
				href={hashForRoutines(filter, { kind: "open", id })}
				aria-current={open ? "page" : undefined}
				className={cn(
					"flex items-center gap-2.5 rounded-md px-2 py-1.5 outline-none hover:bg-hover/50 focus-visible:ring-2 focus-visible:ring-ring",
					open && "bg-hover hover:bg-hover",
				)}
			>
				<RoutineFace id={id} className={cn("size-7 shrink-0 transition-[opacity,filter] motion-reduce:transition-none", !here && "opacity-40 grayscale")} />
				<span className="min-w-0 flex-1">
					<span className="block truncate text-sm font-medium">{name}</span>
					<span className={cn("block truncate text-xs", failed ? "text-destructive-foreground" : "text-muted-foreground", !here && "opacity-60")}>
						{filter === null && `${workspaceName(workspace)} · `}
						{state.kind === "idle" ? schedulesWords(routine) : <RunWords state={state} />}
					</span>
				</span>
			</a>
		</li>
	);
}

export interface RoutineDetailProps {
	routine: Routine;
	/** Why the server holds the queued runs from starting, such as memory pressure; `null` when it does not. */
	held: string | null;
	/** The Workspace the Routines page lists, `null` for every Workspace, which its links keep. */
	filter: string | null;
	connected: boolean;
	now: number;
}

/** Edit, the full editor, and Delete…, which asks under the header first. */
export function RoutineMenu({ routine, filter, disabled, onDelete }: { routine: Routine; filter: string | null; disabled: boolean; onDelete: () => void }) {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger render={<Button variant="ghost" size="icon-compact" aria-label={`More for ${routine.name}`} />}>
				<IconDotGrid1x3Horizontal />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end">
				<MenuLinkItem href={hashForRoutines(filter, { kind: "edit", id: routine.id })}>
					<IconPencil />
					Edit
				</MenuLinkItem>
				<MenuItem {...activityControl("routines.delete")} variant="destructive" disabled={disabled} onClick={onDelete}>
					<IconTrashCan />
					Delete…
				</MenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

