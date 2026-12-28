/** What the Calendar page shows of one week: the routines' runs and coming slots, and the scheduled sends, day by day. */
import { nextDueAt, type Routine, type RoutineRun, runsHere } from "../../../src/routines";
import { addDays, localDay, mondayOf } from "../../../src/shared/days";
import type { ScheduledSend } from "../../../src/shared/scheduled";

/** One thing at a time of a day. */
export type CalendarItem =
	/** A run the routine keeps, done, under way, or queued. */
	| { kind: "run"; at: number; routine: Routine; run: RoutineRun }
	/** `count` coming runs of the routine's schedules, the first at `at` and the last at `last`; one item per day once they pass {@link SLOTS_PER_DAY}. */
	| { kind: "slot"; at: number; last: number; count: number; routine: Routine }
	/** A message, a new session, or a continue that waits for its time, sends, or failed. */
	| { kind: "send"; at: number; send: ScheduledSend };

export interface CalendarDay {
	/** `YYYY-MM-DD`, local. */
	day: string;
	items: CalendarItem[];
}

/** The coming runs of one routine a day lists one by one; more fold into one item, as an hourly routine's 24. */
export const SLOTS_PER_DAY = 3;

/** The Monday of the week holding `at`, local. */
export const weekOf = (at: number): string => mondayOf(localDay(at));

const midnight = (day: string): number => new Date(`${day}T00:00`).getTime();

/** The runs `routine`'s schedules will start in `[from, to)`, after `now`; a slot already due runs at the next check, so it shows at `now`. */
function comingRuns(routine: Routine, from: number, to: number, now: number): number[] {
	if (!runsHere(routine) || routine.schedules.length === 0) return [];
	const runs: number[] = [];
	for (let at = Math.max(nextDueAt(routine.schedules, routine.scheduledAt ?? routine.createdAt), now); at < to; at = nextDueAt(routine.schedules, at)) {
		if (at >= from) runs.push(at);
	}
	return runs;
}

/** `runs`, one day's coming runs of `routine`, as items: each its own up to {@link SLOTS_PER_DAY}, else one for all. */
function slotItems(routine: Routine, runs: number[]): CalendarItem[] {
	if (runs.length > SLOTS_PER_DAY) return [{ kind: "slot", at: runs[0]!, last: runs.at(-1)!, count: runs.length, routine }];
	return runs.map(at => ({ kind: "slot", at, last: at, count: 1, routine }));
}

/** The seven days from `monday`, each with its items in time order. */
export function calendarWeek(monday: string, routines: readonly Routine[], sends: readonly ScheduledSend[], now: number): CalendarDay[] {
	const days = Array.from({ length: 7 }, (_, index) => addDays(monday, index));
	const from = midnight(monday);
	const to = midnight(addDays(monday, 7));
	const byDay = new Map<string, CalendarItem[]>(days.map(day => [day, []]));
	const add = (item: CalendarItem) => byDay.get(localDay(item.at))?.push(item);
	for (const routine of routines) {
		for (const run of routine.runs) if (run.at >= from && run.at < to) add({ kind: "run", at: run.at, routine, run });
		const coming = Map.groupBy(comingRuns(routine, from, to, now), at => localDay(at));
		for (const runs of coming.values()) for (const item of slotItems(routine, runs)) add(item);
	}
	for (const send of sends) {
		// One that waits for a calm computer has no time of its own, so it shows now.
		const at = send.calm && send.state.phase === "waiting" ? Math.max(send.at, now) : send.at;
		if (at >= from && at < to) add({ kind: "send", at, send });
	}
	return days.map(day => ({ day, items: byDay.get(day)!.sort((a, b) => a.at - b.at) }));
}
