/**
 * The routines, kept in a file so that the next server knows which slots ran.
 * Every change saves at once: a queued run is on disk before the runner starts anything from it.
 * A routine that ran only on triggers routines no longer watch is dropped on load. The rest of the file stays.
 * A file from before `schedules`, before a run's `outcome`, or before triggers reads here in the current shape, so everything else sees only that.
 */
import { ReducerFile } from "../fs";
import { isNonEmpty, isObject, isSafeInteger, isTexts, parseAll } from "../json";
import {
	applyRoutine,
	MAX_ROUTINE_RUNS,
	MAX_TRIGGER_EVENTS,
	isRoutineMachine,
	isRunUsage,
	parseCommandRun,
	parseKeptRoutineSpec,
	parseTriggeredBy,
	type CommandRun,
	type Routine,
	type RoutineChange,
	type RoutineOutcome,
	type RoutineRun,
	type RunUsage,
	type TriggerEvent,
} from "../routines";

/**
 * A run that has not started anything, as the file keeps it: `pending`, `queued` until a tick starts it. One off the
 * queue with `errors` failed; one without was sending, as a stopped server may have left it.
 */
const unstarted = (queued: boolean, errors: readonly string[]): RoutineOutcome => (queued ? { kind: "queued" } : errors.length > 0 ? { kind: "failed" } : { kind: "sending" });

/**
 * A run's `outcome`, or the fields it had before: `queued` or `queue`, and `command`. A run that went into a session
 * as each did before routines posted to the Board is `"dropped"`; one that `posted` to the Board started a session
 * whose id the file never kept.
 */
function parseRun(value: unknown): RoutineRun | "dropped" | null {
	if (!isObject(value) || !isSafeInteger(value.at) || !isTexts(value.errors)) return null;
	// A run from before triggers was started by a schedule or Run now.
	const triggeredBy = "triggeredBy" in value ? parseTriggeredBy(value.triggeredBy) : [];
	if (!triggeredBy) return null;
	const { errors } = value;
	if (isObject(value.outcome)) {
		const { outcome } = value;
		if (outcome.kind === "sent" || outcome.kind === "session") return "dropped";
		const sessionId = isNonEmpty(outcome.sessionId) ? { sessionId: outcome.sessionId } : {};
		let parsed: RoutineOutcome | null = null;
		if (outcome.kind === "pending" && typeof outcome.queued === "boolean") parsed = unstarted(outcome.queued, errors);
		if (outcome.kind === "started" || outcome.kind === "posted") parsed = { kind: "started", ...sessionId };
		if (outcome.kind === "command") {
			const run = parseCommandRun(outcome.run);
			if (run) parsed = { kind: "command", run, ...sessionId };
		}
		if (!parsed) return null;
		const run: RoutineRun = { at: value.at, outcome: parsed, errors, triggeredBy };
		return isRunUsage(value.usage) ? { ...run, usage: { tokens: value.usage.tokens, cost: value.usage.cost } } : run;
	}
	const queued = "queued" in value ? value.queued : isTexts(value.queue) && value.queue.length > 0;
	if (typeof queued !== "boolean") return null;
	if (Array.isArray(value.started) && value.started.length > 0) return "dropped";
	const command = parseCommandRun(value.command);
	return { at: value.at, outcome: command ? { kind: "command", run: command } : unstarted(queued, errors), errors, triggeredBy };
}

/** `run` as the file keeps it: a run that has not started is `pending`. */
function runJson(run: RoutineRun): unknown {
	const { outcome } = run;
	switch (outcome.kind) {
		case "queued":
			return { ...run, outcome: { kind: "pending", queued: true } };
		case "sending":
		case "failed":
			return { ...run, outcome: { kind: "pending", queued: false } };
		default:
			return run;
	}
}

function parseRoutine(value: unknown): Routine | { dropped: string } | null {
	if (!isObject(value)) return null;
	const spec = parseKeptRoutineSpec({ ...value, schedules: "schedules" in value ? value.schedules : [value.schedule], triggers: "triggers" in value ? value.triggers : [] });
	if (!spec || "dropped" in spec) return spec;
	const { createdAt } = value;
	const parsedRuns = parseAll(value.runs, parseRun);
	// Before Settings sync carried routines, every routine ran on this computer.
	const machine = value.machine ?? null;
	if (typeof createdAt !== "number" || !parsedRuns || !(machine === null || isRoutineMachine(machine))) return null;
	const runs = parsedRuns.filter((run): run is RoutineRun => run !== "dropped");
	const scheduledAt = "scheduledAt" in value ? value.scheduledAt : Array.isArray(value.runs) && isObject(value.runs[0]) ? value.runs[0].at : null;
	return scheduledAt === null || isSafeInteger(scheduledAt) ? { ...spec.ok, machine: spec.ok.enabled ? machine : null, createdAt, scheduledAt, runs } : null;
}

function parseRoutines(value: unknown): Routine[] | null {
	if (!isObject(value) || !Array.isArray(value.routines)) return null;
	const routines: Routine[] = [];
	for (const entry of value.routines) {
		const routine = parseRoutine(entry);
		if (routine === null) return null;
		if ("dropped" in routine) {
			const name = isObject(entry) && typeof entry.name === "string" && entry.name ? entry.name : "unnamed";
			console.error(`omp-agents: dropped routine "${name}", which ${routine.dropped}`);
			continue;
		}
		routines.push(routine);
	}
	return routines;
}

export class RoutinesFile extends ReducerFile<Routine[], [change: Exclude<RoutineChange, { op: "run-now" }>, now: number]> {
	constructor(path: string) {
		super(path, {
			parse: parseRoutines,
			toJson: routines => ({ routines: routines.map(routine => ({ ...routine, runs: routine.runs.map(runJson) })) }),
			holds: "a list of routines",
			empty: [],
			reduce: applyRoutine,
		});
	}

	/**
	 * Claims a run of routine `id` at `at`, queued, keeping the newest {@link MAX_ROUTINE_RUNS} runs. A run with no
	 * `triggeredBy` is a schedule's or Run now's, which the schedules count from.
	 */
	claim(id: string, at: number, triggeredBy: TriggerEvent[]): void {
		this.#updateRoutine(id, routine => ({
			...routine,
			scheduledAt: triggeredBy.length === 0 ? at : routine.scheduledAt,
			runs: [{ at, outcome: { kind: "queued" }, errors: [], triggeredBy } satisfies RoutineRun, ...routine.runs].slice(0, MAX_ROUTINE_RUNS),
		}));
	}

	/** Adds `events` to what started the run at `at`, keeping the first {@link MAX_TRIGGER_EVENTS}. */
	addTriggerEvents(id: string, at: number, events: TriggerEvent[]): void {
		this.#updateRun(id, at, run => ({ ...run, triggeredBy: [...run.triggeredBy, ...events].slice(0, MAX_TRIGGER_EVENTS) }));
	}

	/** Takes routine `id`'s run at `at` off the queue as its session starts, saved before the start goes. */
	sending(id: string, at: number): void {
		this.#updateRun(id, at, run => ({ ...run, outcome: { kind: "sending" } }));
	}

	/** Puts routine `id`'s run at `at` back on the queue, for the next tick to start. */
	requeue(id: string, at: number): void {
		this.#updateRun(id, at, run => ({ ...run, outcome: { kind: "queued" } }));
	}

	/** Records session `sessionId`, which the run at `at` started: a command run's report keeps its command. */
	started(id: string, at: number, sessionId: string): void {
		this.#updateRun(id, at, run => ({ ...run, outcome: run.outcome.kind === "command" ? { ...run.outcome, sessionId } : { kind: "started", sessionId } }));
	}

	/** Records what the run's session spent on the run at `at`. */
	usage(id: string, at: number, usage: RunUsage): void {
		this.#updateRun(id, at, run => ({ ...run, usage }));
	}

	/** Records the command of the run at `at` as it launches and again as it ends. */
	command(id: string, at: number, command: CommandRun): void {
		this.#updateRun(id, at, run => ({ ...run, outcome: { kind: "command", run: command } }));
	}

	/**
	 * Records why the run at `at` could not start or post something, which fails a run that had not started; the same
	 * error twice in a row records once, so a retry each tick does not pile up.
	 */
	failed(id: string, at: number, error: string): void {
		if (this.#run(id, at)?.errors.at(-1) === error) return;
		this.#updateRun(id, at, run => ({
			...run,
			outcome: run.outcome.kind === "queued" || run.outcome.kind === "sending" ? { kind: "failed" } : run.outcome,
			errors: [...run.errors, error],
		}));
	}

	#run(id: string, at: number): RoutineRun | undefined {
		return this.value.find(routine => routine.id === id)?.runs.find(run => run.at === at);
	}

	#updateRun(id: string, at: number, next: (run: RoutineRun) => RoutineRun): void {
		this.#updateRoutine(id, routine => ({ ...routine, runs: routine.runs.map(run => (run.at === at ? next(run) : run)) }));
	}

	/** Passes routine `id` through `next` and saves; a routine that is gone stays gone. */
	#updateRoutine(id: string, next: (routine: Routine) => Routine): void {
		this.update(routines => {
			const index = routines.findIndex(routine => routine.id === id);
			return index === -1 ? routines : routines.with(index, next(routines[index]!));
		});
	}
}
