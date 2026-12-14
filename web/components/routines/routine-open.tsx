/** The open routine's body: its runs as rows that unfold, its instructions folded when long, the schedule to change in place, and Delete's question. */
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { IconArrowUpRight, IconChevronDownSmall } from "central-icons";
import { useEffect, useId, useState } from "react";
import { errorText } from "../../../src/json";
import { routineOutputPath, type Routine, type RoutineRun, type RoutineTask, type RunReportWire, type TriggerEvent, type Weekday } from "../../../src/routines";
import { getJson } from "../../api";
import { toasts } from "../toaster";
import { hashForSession } from "../../../src/shared/sessions";
import { minutesOfTimeInput, timeInputValue } from "../../../src/shared/days";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { activityControl } from "../../activity";
import { hashForRoutines } from "../../routing";
import {
	CADENCES,
	type Cadence,
	type CompactSchedule,
	cadenceOf,
	dayName,
	dollars,
	pastRunWords,
	runCountWords,
	runDuration,
	runSession,
	runWords,
	scheduleOfCadence,
	schedulesWords,
	spentWords,
	specWithSchedule,
	TRIGGER_WORDS,
	WEEK,
	withCadence,
	usageWords,
} from "../../routines-model";
import { durationWords } from "../../labels";
import { useDashboardActions } from "../dashboard-context";
import { FIELD } from "../form-field";
import { RunIcon, TRIGGER_MARKS } from "./routine-marks";

/** A section's heading inside an opened routine or run card. */
export const HEADING = "text-xs font-medium text-muted-foreground";

/** Output longer than this many lines folds behind a disclosure. */
const FOLDED_OUTPUT_LINES = 20;

/** What a command printed, scrolling past a few lines, and folded when it is long. */
export function CommandOutput({ output }: { output: string }) {
	const pre = (
		<pre
			aria-label="Output"
			// Focusable, so the keyboard can scroll it.
			tabIndex={0}
			className="max-h-64 overflow-auto rounded-md bg-muted px-2 py-1.5 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words outline-none focus-visible:ring-2 focus-visible:ring-ring"
		>
			{output}
		</pre>
	);
	const lines = output.trimEnd().split("\n").length;
	if (lines <= FOLDED_OUTPUT_LINES) return pre;
	return (
		<details className="space-y-1.5">
			<summary className="cursor-pointer text-xs text-muted-foreground select-none">Show output ({lines} lines)</summary>
			{pre}
		</details>
	);
}

/** What a trigger saw that started a run, each a link when it has one. */
export function TriggeredBy({ events }: { events: TriggerEvent[] }) {
	return (
		<ul aria-label="Started by" className="space-y-1 text-xs">
			{events.map((event, index) => (
				<li key={index} className="min-w-0">
					{event.url ? (
						<a href={event.url} target="_blank" rel="noreferrer" className="font-medium break-words underline-offset-2 hover:underline">
							{event.title}
						</a>
					) : (
						<span className="font-medium break-words">{event.title}</span>
					)}
					<p className="line-clamp-2 break-words text-muted-foreground">{event.detail}</p>
				</li>
			))}
		</ul>
	);
}

/**
 * What routine `id`'s run left beyond the routines message: its command's output, read once the command ended, and its
 * session's closing reply, read once the session's first turn ended; both empty until they load.
 */
function useRunReport(id: string, run: RoutineRun | undefined): RunReportWire {
	const ended = run?.outcome.kind === "command" && "output" in run.outcome.run ? run.outcome.run.endedAt : null;
	const turned = run?.usage ? run.usage.tokens : null;
	const at = run?.at ?? null;
	const key = `${id}\n${at}\n${ended}\n${turned}`;
	const [loaded, setLoaded] = useState<{ key: string; report: RunReportWire } | null>(null);
	useEffect(() => {
		if ((ended === null && turned === null) || at === null) return;
		const controller = new AbortController();
		// A failed read shows neither; the run's errors still say how it went.
		getJson<RunReportWire>(routineOutputPath(id, at), controller.signal).then(report => setLoaded({ key, report }), () => {});
		return () => controller.abort();
	}, [key]);
	return loaded?.key === key ? loaded.report : NO_REPORT;
}

const NO_REPORT: RunReportWire = { output: null, reply: null };

/** What a run left beyond its row: its session, what started it, how its session closed, what it printed, and its errors. */
function RunReport({ run, routine }: { run: RoutineRun; routine: Routine }) {
	const { output, reply } = useRunReport(routine.id, run);
	const session = runSession(run);
	if (session === null && !run.usage && run.triggeredBy.length === 0 && run.errors.length === 0 && !reply?.trim() && !output?.trim()) return null;
	return (
		<div className="space-y-2 pr-2 pb-3 pl-8">
			{(session !== null || run.usage) && (
				<p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
					{run.usage && <span>{usageWords(run.usage)}</span>}
					{session !== null && (
						<a href={hashForSession(session)} className="inline-flex items-center gap-0.5 font-medium text-foreground underline-offset-2 hover:underline">
							Open session
							<IconArrowUpRight aria-hidden className="size-3" />
						</a>
					)}
				</p>
			)}
			{run.triggeredBy.length > 0 && <TriggeredBy events={run.triggeredBy} />}
			{reply !== null && reply.trim() !== "" && (
				<blockquote aria-label="How the session closed" className="line-clamp-6 border-l-2 border-border pl-3 text-sm leading-relaxed whitespace-pre-wrap break-words text-muted-foreground">
					{reply.trim()}
				</blockquote>
			)}
			{output !== null && output.trim() !== "" && <CommandOutput output={output} />}
			{run.errors.length > 0 && (
				<ul aria-label="Errors" className="space-y-0.5 text-xs text-destructive-foreground">
					{run.errors.map((error, index) => (
						<li key={index} className="break-words">
							{error}
						</li>
					))}
				</ul>
			)}
		</div>
	);
}

/** The kept runs, latest first, each a row that unfolds its report; the latest starts unfolded. */
function Runs({ routine, now }: { routine: Routine; now: number }) {
	const headingId = useId();
	const { runs } = routine;
	// `undefined` follows the latest run as new ones arrive; `null` folds every row.
	const [openAt, setOpenAt] = useState<number | null | undefined>(undefined);
	const open = openAt === undefined ? (runs[0]?.at ?? null) : openAt;
	const spent = spentWords(runs);
	return (
		<section aria-labelledby={headingId} className="space-y-1.5">
			<div className="flex items-baseline justify-between gap-3">
				<h4 id={headingId} className={HEADING}>
					Runs
				</h4>
				{spent && <span className="text-xs text-muted-foreground tabular-nums">{spent}</span>}
			</div>
			{runs.length === 0 ? (
				<p className="text-sm text-muted-foreground">No runs yet. Run now starts one.</p>
			) : (
				<ul aria-label={runCountWords(runs)} className="-mx-2">
					{runs.map(run => {
						const expanded = run.at === open;
						const duration = runDuration(run);
						return (
							<li key={run.at} className={cn("rounded-md", expanded && "bg-muted/50")}>
								<button
									{...activityControl("routines.run")}
									type="button"
									aria-expanded={expanded}
									onClick={() => setOpenAt(expanded ? null : run.at)}
									className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-hover/50 focus-visible:ring-2 focus-visible:ring-ring"
								>
									<RunIcon run={run} />
									<span className={cn("min-w-0 flex-1 truncate", expanded && "font-medium")}>{runWords(run)}</span>
									{duration !== null && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{durationWords(duration)}</span>}
									{run.usage && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{dollars(run.usage.cost)}</span>}
									<span className="shrink-0 text-right text-xs text-muted-foreground tabular-nums">{pastRunWords(run.at, now)}</span>
									<IconChevronDownSmall aria-hidden className={cn("size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", expanded && "rotate-180")} />
								</button>
								{expanded && <RunReport run={run} routine={routine} />}
							</li>
						);
					})}
				</ul>
			)}
		</section>
	);
}

/** Instructions longer than this many characters or lines fold to a few lines until shown whole. */
const FOLDED_INSTRUCTIONS_CHARS = 480;
const FOLDED_INSTRUCTIONS_LINES = 8;

/** The instructions or the command, with the instructions a command's session starts with below it; long instructions fold. */
function Instructions({ task }: { task: RoutineTask }) {
	const headingId = useId();
	const bodyId = useId();
	const [whole, setWhole] = useState(false);
	const { prompt } = task;
	const long = prompt !== undefined && (prompt.length > FOLDED_INSTRUCTIONS_CHARS || prompt.split("\n").length > FOLDED_INSTRUCTIONS_LINES);
	const folded = long && !whole;
	return (
		<section aria-labelledby={headingId} className="space-y-1.5">
			<div className="flex items-baseline justify-between gap-3">
				<h4 id={headingId} className={HEADING}>
					Instructions
				</h4>
				{long && (
					<Button variant="ghost" size="xs" aria-expanded={whole} aria-controls={bodyId} onClick={() => setWhole(!whole)} className="-my-1">
						{whole ? "Show less" : "Show all"}
					</Button>
				)}
			</div>
			{task.kind === "command" && <code className="block rounded-md bg-muted px-2 py-1.5 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words">{task.command}</code>}
			{prompt && (
				<p
					id={bodyId}
					className={cn(
						"text-sm leading-relaxed whitespace-pre-wrap break-words",
						folded && "line-clamp-6 mask-b-from-40% mask-b-to-100%",
					)}
				>
					{prompt}
				</p>
			)}
		</section>
	);
}

const CADENCE_LIST = Object.keys(CADENCES) as Cadence[];

/**
 * The routine's schedule as one cadence to pick, with its time and, weekly, its day; each change saves at once and shows
 * before the server answers, a refusal putting the routine's own schedule back with a toast saying why. The time saves
 * when it leaves the field or on Enter, not at each digit.
 * A custom routine names its schedules with no cadence picked, and picking one replaces them.
 */
function ScheduleEditor({ routine, disabled }: { routine: Routine; disabled: boolean }) {
	const headingId = useId();
	const { request } = useDashboardActions();
	const [picked, setPicked] = useState<{ of: Routine; schedule: CompactSchedule } | null>(null);
	const [time, setTime] = useState<string | null>(null);
	const compact = picked?.of === routine ? picked.schedule : cadenceOf(routine.schedules);
	const save = (next: CompactSchedule): void => {
		setPicked({ of: routine, schedule: next });
		request({ t: "routine", change: { op: "save", routine: specWithSchedule(routine, scheduleOfCadence(next)) } }).catch((error: unknown) => {
			setPicked(null);
			toasts({ title: "Could not change the schedule", description: errorText(error) });
		});
	};
	const saveTime = (): void => {
		const minutes = time === null ? null : minutesOfTimeInput(time);
		setTime(null);
		if (!compact || compact.cadence === "hourly" || minutes === null || minutes === compact.time.hour * 60 + compact.time.minute) return;
		save({ ...compact, time: { hour: Math.floor(minutes / 60), minute: minutes % 60 } });
	};
	return (
		<section aria-labelledby={headingId} className="space-y-2">
			<h4 id={headingId} className={HEADING}>
				Schedule
			</h4>
			<div className="flex flex-wrap items-center gap-2">
				<RadioGroup
					aria-labelledby={headingId}
					value={compact?.cadence ?? null}
					disabled={disabled}
					onValueChange={value => {
						const cadence = CADENCE_LIST.find(option => option === value);
						if (cadence) save(withCadence(compact, cadence));
					}}
					className="flex w-fit gap-0.5 rounded-lg bg-input/40 p-0.5"
				>
					{CADENCE_LIST.map(cadence => (
						<Radio
							key={cadence}
							value={cadence}
							className="inline-flex h-6 cursor-pointer items-center rounded-md px-2.5 text-xs font-medium text-muted-foreground outline-none transition-colors select-none hover:bg-background/55 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[checked]:bg-background data-[checked]:text-foreground data-[checked]:shadow-xs/10 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-60 motion-reduce:transition-none dark:hover:bg-input/32 dark:data-[checked]:bg-input/72"
						>
							{CADENCES[cadence].label}
						</Radio>
					))}
				</RadioGroup>
				{compact && compact.cadence !== "hourly" && (
					<input
						type="time"
						aria-label="Time"
						disabled={disabled}
						value={time ?? timeInputValue(compact.time.hour * 60 + compact.time.minute)}
						onChange={event => setTime(event.target.value)}
						onBlur={saveTime}
						onKeyDown={event => event.key === "Enter" && saveTime()}
						className={cn(FIELD, "h-7 w-auto tabular-nums")}
					/>
				)}
				{compact?.cadence === "weekly" && (
					<Select value={compact.day} disabled={disabled} onValueChange={(day: Weekday | null) => day !== null && save({ ...compact, day })}>
						<SelectTrigger aria-label="Day">
							<SelectValue>{({ value }) => dayName(value as Weekday)}</SelectValue>
						</SelectTrigger>
						<SelectContent>
							{WEEK.map(day => (
								<SelectItem key={day} value={day}>
									{dayName(day)}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				)}
			</div>
			{!compact && (
				<p className="text-xs text-muted-foreground">
					<span className="text-foreground">{routine.schedules.length > 0 ? schedulesWords(routine) : "No schedule"}</span>. Picking a cadence replaces{" "}
					{routine.schedules.length > 1 ? "these schedules" : "this"}.
				</p>
			)}
			{routine.triggers.length > 0 && (
				<ul aria-label="Triggers" className="space-y-1 text-sm">
					{routine.triggers.map(({ kind }) => (
						<li key={kind} className="flex items-center gap-2">
							{TRIGGER_MARKS[kind].logo}
							{TRIGGER_WORDS[kind]}
						</li>
					))}
				</ul>
			)}
		</section>
	);
}

/** Delete's question, in place under the routine's header: Delete routine removes it and its runs and leaves the page with no routine open. */
export function ConfirmDelete({ routine, filter, disabled, onCancel }: { routine: Routine; filter: string | null; disabled: boolean; onCancel: () => void }) {
	const { send } = useDashboardActions();
	const { id, name } = routine;
	return (
		<div role="group" aria-label={`Delete ${name}?`} className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm">
			<span className="min-w-0 flex-1">Delete this routine and its runs?</span>
			<Button variant="ghost" size="compact" autoFocus onClick={onCancel}>
				Cancel
			</Button>
			<Button
				variant="destructive-outline"
				size="compact"
				disabled={disabled}
				onClick={() => {
					send({ t: "routine", change: { op: "remove", id } });
					location.hash = hashForRoutines(filter);
				}}
			>
				Delete routine
			</Button>
		</div>
	);
}

/** The open routine's body under its header: its runs, its instructions, and its schedule. */
export function RoutineOpen({ routine, connected, now }: { routine: Routine; connected: boolean; now: number }) {
	return (
		<div className="space-y-6 pt-4">
			<Runs routine={routine} now={now} />
			<Instructions task={routine.task} />
			<ScheduleEditor routine={routine} disabled={!connected} />
		</div>
	);
}
