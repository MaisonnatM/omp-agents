/** A routine in the Routines tab: its line in the sidebar, and, open on the right, its name, Run now, and switch; when it runs; what starts it and what it does, with its run strip; then the rest. */
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { IconArrowRight, IconPlay } from "central-icons";
import { type KeyboardEvent, useState } from "react";
import { errorText } from "../../../src/json";
import { type Routine, type RoutineRun, runsHere } from "../../../src/routines";
import { workspaceName } from "../../../src/shared/workspaces";
import { Button } from "@/components/ui/button";
import { QUICK_TOOLTIP_DELAY, Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { activityControl } from "../../activity";
import { hashForRoutines } from "../../routing";
import { shortcutLabels, useShortcuts } from "../../shortcuts";
import {
	nextRunWords,
	pastRunWords,
	runCountWords,
	runDuration,
	runHealth,
	runSlots,
	runWords,
	scheduledRunAt,
	schedulesWords,
	spentWords,
	taskWords,
} from "../../routines-model";
import { durationWords } from "../../labels";
import { useAction } from "../../use-action";
import { useCountdownNow } from "../../use-minute";
import { useDashboardActions } from "../dashboard-context";
import { toasts } from "../toaster";
import { ToggleSwitch } from "../toggle-switch";
import { ShimmerText } from "../shimmer-text";
import { HEALTH_TICK, INSTANT, RunIcon, TaskIcon, TRIGGER_MARKS } from "./routine-marks";
import { RoutineOpen } from "./routine-open";
import { RoutineFace } from "./routine-face";

/** When the routine runs next, counting down each second once that is under an hour away. */
function NextRun({ routine }: { routine: Routine }) {
	const now = useCountdownNow(scheduledRunAt(routine));
	return <span className="tabular-nums">{nextRunWords(routine, now)}</span>;
}

/** What a tick's tooltip says of its run: how it went, when, how long its command took, and what started it. */
function TickDetail({ run, now }: { run: RoutineRun; now: number }) {
	const duration = runDuration(run);
	return (
		<div className="space-y-0.5">
			<p className="font-medium">{runWords(run)}</p>
			<p className="tabular-nums">
				{pastRunWords(run.at, now)}
				{duration !== null && `, took ${durationWords(duration)}`}
			</p>
			<p>{run.triggeredBy.length > 0 ? `Started by ${run.triggeredBy.map(({ title }) => title).join(", ")}` : "Started by its schedule or Run now"}</p>
		</div>
	);
}

/** Where `key` moves focus from `index` among `count` items laid out along `axis`; `null` for a key that moves none. */
export function stepIndex(key: string, index: number, count: number, axis: "x" | "y"): number | null {
	const [back, forth] = axis === "x" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
	const next: Record<string, number> = { [back]: Math.max(0, index - 1), [forth]: Math.min(count - 1, index + 1), Home: 0, End: count - 1 };
	return next[key] ?? null;
}

interface RunStripProps {
	runs: RoutineRun[];
	/** The run the open row shows, which its tick marks; `null` while the row is closed. */
	picked: RoutineRun | null;
	now: number;
	onPick: (run: RoutineRun) => void;
}

/** The routine's last runs as ticks in fixed slots, latest last; one tab stop, the arrows moving between ticks. */
function RunStrip({ runs, picked, now, onPick }: RunStripProps) {
	const reduceMotion = useReducedMotion() ?? false;
	const slots = runSlots(runs);
	const filled = slots.filter(slot => slot !== null);
	const [focusedAt, setFocusedAt] = useState<number | null>(null);
	const focused = filled.find(({ at }) => at === focusedAt) ?? filled.at(-1);
	const move = (event: KeyboardEvent<HTMLDivElement>): void => {
		const index = focused ? stepIndex(event.key, filled.indexOf(focused), filled.length, "x") : null;
		if (index === null) return;
		event.preventDefault();
		const target = filled[index]!;
		setFocusedAt(target.at);
		event.currentTarget.querySelector<HTMLElement>(`[data-run-at="${target.at}"]`)?.focus();
	};
	return (
		<div role="group" aria-label={`Last runs: ${runCountWords(runs)}`} onKeyDown={move} className="flex h-5 shrink-0 items-center">
			<AnimatePresence initial={false} mode="popLayout">
				{slots.map((slot, index) =>
					slot === null ? (
						<motion.span key={`empty-${index}`} layout={!reduceMotion} aria-hidden className="flex h-5 w-[7px] items-center justify-center">
							<span className="h-3.5 w-[3px] rounded-full bg-muted-foreground/20" />
						</motion.span>
					) : (
						<motion.span
							key={slot.at}
							layout={!reduceMotion}
							initial={reduceMotion ? false : { x: 8, opacity: 0 }}
							animate={{ x: 0, opacity: 1 }}
							exit={reduceMotion ? { opacity: 0, transition: INSTANT } : { opacity: 0 }}
							transition={reduceMotion ? INSTANT : { duration: 0.24, ease: "easeOut" }}
							className="flex"
						>
							<Tooltip content={<TickDetail run={slot} now={now} />}>
								<button
									{...activityControl("routines.run")}
									type="button"
									data-run-at={slot.at}
									tabIndex={slot === focused ? 0 : -1}
									aria-label={`${runWords(slot)}, ${pastRunWords(slot.at, now)}`}
									aria-current={slot === picked || undefined}
									onFocus={() => setFocusedAt(slot.at)}
									onClick={() => onPick(slot)}
									className="flex h-5 w-[7px] items-center justify-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
								>
									<span className={cn("w-[3px] rounded-full", HEALTH_TICK[runHealth(slot)], slot === picked ? "h-5" : "h-3.5")} />
								</button>
							</Tooltip>
						</motion.span>
					),
				)}
			</AnimatePresence>
		</div>
	);
}

/** The detail's third line for the screen reader, in place of its marks: what else starts it, and what it does. */
function marksSentence(routine: Routine): string {
	const triggers = routine.triggers.map(({ kind }) => TRIGGER_MARKS[kind].name);
	const does = routine.task.kind === "prompt" ? "Starts a session on the instructions" : "Runs the command";
	return triggers.length > 0 ? `Starts on ${triggers.join(", ")}. ${does}:` : `${does}:`;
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

/** The open routine on the right: its name, Run now, and switch, when it runs, what starts it and what it does with its run strip, then the picked run and the rest. */
export function RoutineDetail({ routine, held, filter, connected, now }: RoutineDetailProps) {
	const { request } = useDashboardActions();
	const runNow = useAction(() => request({ t: "routine", change: { op: "run-now", id: routine.id } }), "Could not run the routine");
	const [pickedAt, setPickedAt] = useState<number | null>(null);
	// The switch flips at once and holds until the routines message carries the change; a refusal flips it back and toasts why.
	const [flipped, setFlipped] = useState<{ of: Routine; on: boolean } | null>(null);
	const { id, name, machine, runs, task, triggers } = routine;
	const here = flipped?.of === routine ? flipped.on : runsHere(routine);
	const latest = runs[0];
	const picked = runs.find(({ at }) => at === pickedAt) ?? latest;
	const spent = spentWords(runs);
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
			<div className="relative grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 pb-4">
				<RoutineFace id={id} className={cn("row-span-3 mt-0.5 size-10", !here && "opacity-60")} />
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
					</div>
				</div>
				<div className={cn("flex min-w-0 items-center gap-3 text-xs text-muted-foreground", !here && "opacity-60")}>
					<p className="min-w-0 flex-1 truncate">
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
					</p>
					{latest && (
						<p className="flex shrink-0 items-center gap-1.5">
							<RunIcon run={latest} />
							<span className="tabular-nums @max-[540px]/card:hidden">Last run {pastRunWords(latest.at, now)}</span>
						</p>
					)}
				</div>
				<div className={cn("flex min-w-0 items-center gap-3 text-xs text-muted-foreground", !here && "opacity-60")}>
					<p className="flex min-w-0 flex-1 items-center gap-1.5">
						{triggers.length > 0 && (
							<span aria-hidden className="flex shrink-0 items-center gap-1">
								{triggers.map(({ kind }) => (
									<span key={kind} className="flex">
										{TRIGGER_MARKS[kind].logo}
									</span>
								))}
								<IconArrowRight className="size-3" />
							</span>
						)}
						<span className="sr-only">{marksSentence(routine)}</span>
						<TaskIcon task={task} className="size-3.5 shrink-0" />
						<span className="min-w-0 truncate">{taskWords(task)}</span>
					</p>
					{spent && <span className="shrink-0 tabular-nums">{spent}</span>}
					<RunStrip runs={runs} picked={picked ?? null} now={now} onPick={run => setPickedAt(run.at)} />
				</div>
			</div>
			<div className="border-t border-border">
				<RoutineOpen routine={routine} run={picked} filter={filter} connected={connected} now={now} />
			</div>
		</div>
	);
}
