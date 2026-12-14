/** A routine in the Routines tab: its line in the sidebar, and, open on the right, its header with Run now, its switch, and its menu, then its runs, instructions, and schedule. */
import { IconDotGrid1x3Horizontal, IconPencil, IconPlay, IconTrashCan } from "central-icons";
import { useState } from "react";
import { errorText } from "../../../src/json";
import { type Routine, runsHere } from "../../../src/routines";
import { workspaceName } from "../../../src/shared/workspaces";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem, MenuLinkItem } from "@/components/ui/menu";
import { QUICK_TOOLTIP_DELAY, Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { activityControl } from "../../activity";
import { hashForRoutines } from "../../routing";
import { shortcutLabels, useShortcuts } from "../../shortcuts";
import { nextRunWords, runHealth, scheduledRunAt, schedulesWords } from "../../routines-model";
import { useAction } from "../../use-action";
import { useCountdownNow } from "../../use-minute";
import { useDashboardActions } from "../dashboard-context";
import { toasts } from "../toaster";
import { ToggleSwitch } from "../toggle-switch";
import { ShimmerText } from "../shimmer-text";
import { RunIcon, TRIGGER_MARKS } from "./routine-marks";
import { ConfirmDelete, RoutineOpen } from "./routine-open";
import { RoutineFace } from "./routine-face";

/** When the routine runs next, counting down each second once that is under an hour away. */
function NextRun({ routine }: { routine: Routine }) {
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
type RunState = { kind: "held"; reason: string } | { kind: "running" } | { kind: "queued" } | { kind: "idle" };

function runState(routine: Routine, held: string | null, pending: boolean): RunState {
	// The server holds this routine's queued run from starting while unattended work waits, which says so instead of Running….
	if (held !== null && routine.runs.some(run => run.outcome.kind === "queued")) return { kind: "held", reason: held };
	const health = routine.runs[0] && runHealth(routine.runs[0]);
	if (pending || health === "running") return { kind: "running" };
	return health === "waiting" ? { kind: "queued" } : { kind: "idle" };
}

/** What a routine's run that is not idle says it does: waits, with why in its tooltip, runs, or is queued. */
function RunWords({ state }: { state: Exclude<RunState, { kind: "idle" }> }) {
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

/** The routine's line in the sidebar: its face, its name, when it runs or that it runs now, and how its last run went; it opens the routine on the right. */
export function RoutineListItem({ routine, filter, held, open }: RoutineListItemProps) {
	const { id, workspace, name, runs } = routine;
	const here = runsHere(routine);
	const latest = runs[0];
	const state = runState(routine, held, false);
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
				<RoutineFace id={id} className={cn("size-7 shrink-0", !here && "opacity-60")} />
				<span className="min-w-0 flex-1">
					<span className="block truncate text-sm font-medium">{name}</span>
					<span className={cn("block truncate text-xs text-muted-foreground", !here && "opacity-60")}>
						{filter === null && `${workspaceName(workspace)} · `}
						{state.kind === "idle" ? schedulesWords(routine) : <RunWords state={state} />}
					</span>
				</span>
				{latest && <RunIcon run={latest} className="shrink-0" />}
			</a>
		</li>
	);
}

interface RoutineDetailProps {
	routine: Routine;
	/** Why the server holds the queued runs from starting, such as memory pressure; `null` when it does not. */
	held: string | null;
	/** The Workspace the Routines page lists, `null` for every Workspace, which its links keep. */
	filter: string | null;
	connected: boolean;
	now: number;
}

/** Edit, the full editor, and Delete…, which asks under the header first. */
function RoutineMenu({ routine, filter, disabled, onDelete }: { routine: Routine; filter: string | null; disabled: boolean; onDelete: () => void }) {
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

/** The open routine on the right: its name, Run now, its switch, and its menu, what starts it and when it runs next, then its runs, instructions, and schedule. */
export function RoutineDetail({ routine, held, filter, connected, now }: RoutineDetailProps) {
	const { request } = useDashboardActions();
	const runNow = useAction(() => request({ t: "routine", change: { op: "run-now", id: routine.id } }), "Could not run the routine");
	const [confirming, setConfirming] = useState(false);
	// The switch flips at once and holds until the routines message carries the change; a refusal flips it back and toasts why.
	const [flipped, setFlipped] = useState<{ of: Routine; on: boolean } | null>(null);
	const { id, name, machine, triggers } = routine;
	const here = flipped?.of === routine ? flipped.on : runsHere(routine);
	const state = runState(routine, held, runNow.pending);
	const canRun = connected && state.kind === "idle";
	const flip = (on: boolean): void => {
		setFlipped({ of: routine, on });
		request({ t: "routine", change: { op: "enable", id, enabled: on } }).catch((error: unknown) => {
			setFlipped(null);
			toasts({ title: "Could not turn the routine on or off", description: errorText(error) });
		});
	};
	useShortcuts({ routinesRunNow: () => (canRun ? runNow.run() : false) });
	return (
		<div className="@container/card mx-auto w-full max-w-[720px] px-6 py-6">
			<div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 pb-4">
				<RoutineFace id={id} className={cn("row-span-2 mt-0.5 size-10", !here && "opacity-60")} />
				<div className="flex min-h-8 items-center gap-2">
					<h2 className="truncate text-base font-medium">{name}</h2>
					<div className="ml-auto flex shrink-0 items-center gap-3">
						<Tooltip content={`Run ${name} now`} shortcut={shortcutLabels("routinesRunNow")} delayDuration={QUICK_TOOLTIP_DELAY}>
							<Button
								variant="outline"
								size="compact"
								leadingIcon={IconPlay}
								aria-label={`Run ${name} now`}
								disabled={!canRun}
								loading={runNow.pending}
								onClick={() => runNow.run()}
								className="@max-[420px]/card:gap-0 @max-[420px]/card:px-1.5"
							>
								<span className="@max-[420px]/card:hidden">Run now</span>
							</Button>
						</Tooltip>
						<ToggleSwitch
							aria-label={machine ? `Run ${name} on this computer instead of ${machine.name}` : `Enable ${name}`}
							checked={here}
							disabled={!connected}
							onCheckedChange={flip}
						/>
						<RoutineMenu routine={routine} filter={filter} disabled={!connected} onDelete={() => setConfirming(true)} />
					</div>
				</div>
				<p className={cn("flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground", !here && "opacity-60")}>
					{triggers.length > 0 && (
						<span aria-hidden className="flex shrink-0 items-center gap-1">
							{triggers.map(({ kind }) => (
								<span key={kind} className="flex">
									{TRIGGER_MARKS[kind].logo}
								</span>
							))}
						</span>
					)}
					<span className="min-w-0 truncate">
						{triggers.length > 0 && <span className="sr-only">Starts on {triggers.map(({ kind }) => TRIGGER_MARKS[kind].name).join(", ")}. </span>}
						{schedulesWords(routine)}
						{state.kind !== "idle" ? (
							<>
								{" · "}
								<RunWords state={state} />
							</>
						) : (
							(!here || routine.schedules.length > 0) && (
								<>
									{" · "}
									<NextRun routine={routine} />
								</>
							)
						)}
					</span>
				</p>
			</div>
			{confirming && <ConfirmDelete routine={routine} filter={filter} disabled={!connected} onCancel={() => setConfirming(false)} />}
			<div className="border-t border-border">
				<RoutineOpen key={id} routine={routine} connected={connected} now={now} />
			</div>
		</div>
	);
}
