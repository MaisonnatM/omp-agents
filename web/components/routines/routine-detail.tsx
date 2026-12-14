/** The open routine on the right of the Routines page: a header in line with the routines list's, three stats, the schedule, then its runs and its instructions as tabs that fill the rest and scroll. */
import { IconPlay } from "central-icons";
import { type ReactNode, useState } from "react";
import { errorText } from "../../../src/json";
import { type Routine, type RoutineRun, runsHere } from "../../../src/routines";
import { Button } from "@/components/ui/button";
import { TabItem, TabPanel, Tabs, TabsList } from "@/components/ui/tabs";
import { QUICK_TOOLTIP_DELAY, Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { activityControl } from "../../activity";
import { durationWords } from "../../labels";
import { shortcutLabels, useShortcuts } from "../../shortcuts";
import {
	dollars,
	nextRunWords,
	pastRunWords,
	runCountWords,
	runDuration,
	runWords,
	scheduledRunAt,
	schedulesWords,
	whenWords,
} from "../../routines-model";
import { useAction } from "../../use-action";
import { useCountdownNow } from "../../use-minute";
import { useDashboardActions } from "../dashboard-context";
import { toasts } from "../toaster";
import { ToggleSwitch } from "../toggle-switch";
import { RunIcon, TRIGGER_MARKS } from "./routine-marks";
import { ConfirmDelete, HEADING, Instructions, RunReport, ScheduleEditor } from "./routine-open";
import { NextRun, type RoutineDetailProps, RoutineMenu, RunWords, type RunState, runState } from "./routine-row";
import { RoutineFace } from "./routine-face";

type Tab = "runs" | "instructions";
const TABS: readonly Tab[] = ["runs", "instructions"];

/** One stat: its label, its value, and a line under it. */
function Stat({ label, value, detail }: { label: string; value: ReactNode; detail: ReactNode }) {
	return (
		<div className="min-w-0 rounded-lg border border-border px-3 py-2.5 @max-[520px]/card:px-2 @max-[520px]/card:py-2">
			<p className={HEADING}>{label}</p>
			<p className="mt-1 flex min-w-0 items-center gap-1.5 truncate text-sm font-medium tabular-nums">{value}</p>
			<p className="mt-0.5 truncate text-xs text-muted-foreground tabular-nums">{detail}</p>
		</div>
	);
}

/** When the routine runs next, counting down each second once under an hour away, with the day and time under it; what it does instead while a run is under way. */
function NextRunStat({ routine, state }: { routine: Routine; state: RunState }) {
	const at = scheduledRunAt(routine);
	const now = useCountdownNow(at);
	const words = nextRunWords(routine, now).replace(/^Next run /, "");
	return (
		<Stat
			label="Next run"
			value={<span className="truncate">{words.charAt(0).toUpperCase() + words.slice(1)}</span>}
			detail={state.kind !== "idle" ? <RunWords state={state} /> : at !== null ? whenWords(at, now) : schedulesWords(routine)}
		/>
	);
}

/** What the kept runs cost, else how long a command's runs take on average, else how many there are. */
function TotalsStat({ runs }: { runs: readonly RoutineRun[] }) {
	const priced = runs.filter(run => run.usage !== undefined);
	const overRuns = (count: number): string => `over ${count === 1 ? "1 run" : `${count} runs`}`;
	if (priced.length > 0) {
		const cost = priced.reduce((sum, run) => sum + (run.usage?.cost ?? 0), 0);
		return <Stat label="Spent" value={dollars(cost)} detail={`${overRuns(priced.length)} · ${dollars(cost / priced.length)} each`} />;
	}
	const durations = runs.map(runDuration).filter(duration => duration !== null);
	if (durations.length > 0) {
		const average = durations.reduce((sum, duration) => sum + duration, 0) / durations.length;
		return <Stat label="Average duration" value={durationWords(average)} detail={overRuns(durations.length)} />;
	}
	return <Stat label="Runs" value={runs.length} detail={runCountWords(runs)} />;
}

/** A run's duration, cost, and time, as its row and its report's header show them. */
function RunFacts({ run, now }: { run: RoutineRun; now: number }) {
	const duration = runDuration(run);
	return (
		<>
			{duration !== null && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{durationWords(duration)}</span>}
			{run.usage && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{dollars(run.usage.cost)}</span>}
			<span className="shrink-0 text-right text-xs text-muted-foreground tabular-nums">{pastRunWords(run.at, now)}</span>
		</>
	);
}

/** The picked run's whole report in a card, then every kept run as a compact row that picks it. */
function RunsTab({ routine, selected, now, onSelect }: { routine: Routine; selected: RoutineRun | undefined; now: number; onSelect: (at: number) => void }) {
	const { runs } = routine;
	if (!selected) return <p className="text-sm text-muted-foreground">No runs yet. Run now starts one.</p>;
	return (
		<div className="space-y-5">
			<section aria-label="Picked run" className="rounded-lg border border-border bg-muted/30">
				<div className="flex items-center gap-2.5 px-2 py-2">
					<RunIcon run={selected} />
					<span className="min-w-0 flex-1 truncate text-sm font-medium">{runWords(selected)}</span>
					<RunFacts run={selected} now={now} />
				</div>
				<RunReport key={selected.at} run={selected} routine={routine} />
			</section>
			{runs.length > 1 && (
				<section aria-label="All runs" className="space-y-1.5">
					<h4 className={HEADING}>All runs</h4>
					<ul aria-label={runCountWords(runs)}>
						{runs.map(run => {
							const current = run.at === selected.at;
							return (
								<li key={run.at}>
									<button
										{...activityControl("routines.run")}
										type="button"
										aria-current={current || undefined}
										onClick={() => onSelect(run.at)}
										className={cn(
											"flex w-full items-center gap-2.5 rounded-md px-2 py-1 text-left text-sm outline-none hover:bg-hover/50 focus-visible:ring-2 focus-visible:ring-ring",
											current && "bg-hover hover:bg-hover",
										)}
									>
										<RunIcon run={run} />
										<span className={cn("min-w-0 flex-1 truncate", current && "font-medium")}>{runWords(run)}</span>
										<RunFacts run={run} now={now} />
									</button>
								</li>
							);
						})}
					</ul>
				</section>
			)}
		</div>
	);
}

/** The open routine: its face, name, schedule, Active switch, Run now, and menu; then when it runs next, its last run, and what its runs cost; its schedule; then Runs and Instructions as tabs. */
export function RoutineDetail({ routine, held, filter, connected, now }: RoutineDetailProps) {
	const { request } = useDashboardActions();
	const runNow = useAction(() => request({ t: "routine", change: { op: "run-now", id: routine.id } }), "Could not run the routine");
	const [confirming, setConfirming] = useState(false);
	// The switch flips at once and holds until the routines message carries the change; a refusal flips it back and toasts why.
	const [flipped, setFlipped] = useState<{ of: Routine; on: boolean } | null>(null);
	const [tab, setTab] = useState<Tab>("runs");
	// `null` follows the latest run as new ones arrive.
	const [pickedAt, setPickedAt] = useState<{ of: string; at: number } | null>(null);
	const { id, name, machine, triggers, runs } = routine;
	const here = flipped?.of === routine ? flipped.on : runsHere(routine);
	const state = runState(routine, held, runNow.pending);
	const canRun = connected && state.kind === "idle";
	const latest = runs[0];
	const selected = (pickedAt?.of === id ? runs.find(run => run.at === pickedAt.at) : undefined) ?? latest;
	const flip = (on: boolean): void => {
		setFlipped({ of: routine, on });
		request({ t: "routine", change: { op: "enable", id, enabled: on } }).catch((error: unknown) => {
			setFlipped(null);
			toasts({ title: "Could not turn the routine on or off", description: errorText(error) });
		});
	};
	const pick = (at: number): void => {
		setPickedAt({ of: id, at });
		setTab("runs");
	};
	useShortcuts({ routinesRunNow: () => (canRun ? runNow.run() : false) });
	return (
		<div className="@container/card flex h-full min-h-0 w-full flex-col">
			<div className="flex shrink-0 items-center gap-3 border-b border-border px-6 py-3">
				<RoutineFace id={id} className={cn("size-8 shrink-0", !here && "opacity-40 grayscale")} />
				<div className="min-w-0 flex-1">
					<Tooltip content={name} delayDuration={QUICK_TOOLTIP_DELAY}>
						<h2 className="truncate text-sm font-medium">{name}</h2>
					</Tooltip>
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
				<div className="flex shrink-0 items-center gap-2">
					<label
						className={cn(
							"flex h-7 min-w-[6.5rem] cursor-pointer items-center gap-2 rounded-md border px-2.5 @max-[560px]/card:min-w-0 text-xs font-medium transition-colors select-none motion-reduce:transition-none",
							here ? "border-border text-foreground" : "border-border bg-muted text-muted-foreground",
							!connected && "cursor-not-allowed opacity-60",
						)}
					>
						<ToggleSwitch
							aria-label={machine ? `Run ${name} on this computer instead of ${machine.name}` : `Enable ${name}`}
							checked={here}
							disabled={!connected}
							onCheckedChange={flip}
						/>
						<span className="max-w-40 truncate @max-[560px]/card:sr-only">{here ? "Active" : machine ? `On ${machine.name}` : "Paused"}</span>
					</label>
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
					<RoutineMenu routine={routine} filter={filter} disabled={!connected} onDelete={() => setConfirming(true)} />
				</div>
			</div>
			<div className="shrink-0 space-y-4 px-6 pt-4">
			{confirming && <ConfirmDelete routine={routine} filter={filter} disabled={!connected} onCancel={() => setConfirming(false)} />}
			<div className={cn("grid grid-cols-3 gap-2", !here && "opacity-80")}>
				<NextRunStat routine={routine} state={state} />
				<Stat
					label="Last run"
					value={
						latest ? (
							<>
								<RunIcon run={latest} />
								<span className="truncate">{runWords(latest)}</span>
							</>
						) : (
							"Not run yet"
						)
					}
					detail={latest ? pastRunWords(latest.at, now) : "Run now starts one"}
				/>
				<TotalsStat runs={runs} />
			</div>
			<ScheduleEditor routine={routine} disabled={!connected} />
			</div>
			<Tabs size="compact" value={tab} onValueChange={value => setTab(TABS.find(option => option === value) ?? "runs")} className="mt-5 flex min-h-0 flex-1 flex-col">
				<TabsList aria-label={`${name}'s details`} className="mx-6 w-fit shrink-0">
					<TabItem value="runs" label="Runs" badge={runs.length > 0 ? runs.length : undefined} aria-label={`Runs, ${runs.length}`} />
					<TabItem value="instructions" label="Instructions" />
				</TabsList>
				<TabPanel value="runs" className="min-h-0 flex-1 overflow-y-auto px-6 pt-4 pb-6 outline-none">
					<RunsTab routine={routine} selected={selected} now={now} onSelect={pick} />
				</TabPanel>
				<TabPanel value="instructions" className="min-h-0 flex-1 overflow-y-auto px-6 pt-4 pb-6 outline-none">
					<Instructions task={routine.task} />
				</TabPanel>
			</Tabs>
		</div>
	);
}
