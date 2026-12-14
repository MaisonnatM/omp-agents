/** The date math behind the MeetingCalendar: weeks, ranges, day layout, and labels. */
/*
 * Meeting Calendar maths – the days, ranges and day layouts behind MeetingCalendar, kept pure so they can be tested.
 * Dates are local: a day runs from local midnight to the next, whatever the time zone or a DST change.
 */

export type CalendarView = "day" | "week" | "month" | "year";
/** The first day of the week: 0 Sunday, 1 Monday, 6 Saturday */
export type WeekStart = 0 | 1 | 6;

export type Timed = { start: Date; end: Date; allDay?: boolean };

export type DayRange = { start: Date; end: Date };

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
export const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
export const minutesOf = (d: Date) => d.getHours() * 60 + d.getMinutes();
export const within = (d: Date, range: DayRange) => d >= range.start && d < range.end;

const daysIn = (year: number, month: number) => new Date(year, month + 1, 0).getDate();

export function startOfWeek(d: Date, weekStartsOn: WeekStart = 1) {
  return addDays(d, -((d.getDay() - weekStartsOn + 7) % 7));
}

/** The seven days of the week a day falls in */
export function weekOf(d: Date, weekStartsOn: WeekStart = 1) {
  const start = startOfWeek(d, weekStartsOn);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** Six full weeks around a day's month, so a month never changes height */
export function monthGrid(d: Date, weekStartsOn: WeekStart = 1) {
  const start = startOfWeek(new Date(d.getFullYear(), d.getMonth(), 1), weekStartsOn);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

/** The day a step back or forward lands on – a month on from 31 January is the last day of February */
export function shiftDate(view: CalendarView, d: Date, step: number) {
  if (view === "day") return addDays(d, step);
  if (view === "week") return addDays(d, step * 7);
  const year = d.getFullYear();
  const month = d.getMonth() + (view === "month" ? step : step * 12);
  return new Date(year, month, Math.min(d.getDate(), daysIn(year, month)));
}

/** The days a view shows around a day, the end excluded */
export function rangeOf(view: CalendarView, d: Date, weekStartsOn: WeekStart = 1): DayRange {
  if (view === "day") return { start: startOfDay(d), end: addDays(d, 1) };
  if (view === "week") {
    const start = startOfWeek(d, weekStartsOn);
    return { start, end: addDays(start, 7) };
  }
  const year = d.getFullYear();
  if (view === "month") return { start: new Date(year, d.getMonth(), 1), end: new Date(year, d.getMonth() + 1, 1) };
  return { start: new Date(year, 0, 1), end: new Date(year + 1, 0, 1) };
}

/** What's on a day: all-day first, then by start, the longer first on a tie */
export function eventsOn<T extends Timed>(events: readonly T[], day: Date): T[] {
  const start = startOfDay(day);
  const end = addDays(start, 1);
  return events
    .filter((e) => e.start < end && (e.end > start || e.start >= start))
    .sort(
      (a, b) =>
        Number(!!b.allDay) - Number(!!a.allDay) || a.start.getTime() - b.start.getTime() || b.end.getTime() - a.end.getTime(),
    );
}

/** A timed event placed on a day: minutes from midnight, and its column among the ones it overlaps */
export type Placed<T> = { event: T; top: number; bottom: number; col: number; cols: number };

/** The fewest minutes a block takes, so a short meeting stays readable and never hides under the next one */
export const MIN_BLOCK = 20;

/** Lays a day's timed events out side by side where they overlap, each group as wide as it needs */
export function layoutDay<T extends Timed>(events: readonly T[], day: Date): Placed<T>[] {
  const next = addDays(day, 1);
  const items: Placed<T>[] = eventsOn(events, day)
    .filter((e) => !e.allDay)
    .map((event) => {
      const top = event.start < startOfDay(day) ? 0 : minutesOf(event.start);
      const end = event.end >= next ? 1440 : minutesOf(event.end);
      return { event, top, bottom: Math.min(1440, Math.max(end, top + MIN_BLOCK)), col: 0, cols: 1 };
    })
    .sort((a, b) => a.top - b.top || b.bottom - a.bottom);

  let group: Placed<T>[] = [];
  let colEnds: number[] = [];
  let groupEnd = -1;
  const close = () => {
    for (const p of group) p.cols = colEnds.length;
    group = [];
    colEnds = [];
  };
  for (const p of items) {
    if (p.top >= groupEnd) close();
    let col = colEnds.findIndex((end) => end <= p.top);
    if (col < 0) col = colEnds.push(0) - 1;
    colEnds[col] = p.bottom;
    p.col = col;
    group.push(p);
    groupEnd = Math.max(groupEnd, p.bottom);
  }
  close();
  return items;
}

/** Minutes of a day taken by its timed events, overlaps counted once */
export function busyMinutes(events: readonly Timed[], day: Date) {
  const next = addDays(day, 1);
  const spans = eventsOn(events, day)
    .filter((e) => !e.allDay)
    .map((e) => [e.start < startOfDay(day) ? 0 : minutesOf(e.start), e.end >= next ? 1440 : minutesOf(e.end)] as const)
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let reach = 0;
  for (const [from, to] of spans) {
    const start = Math.max(from, reach);
    if (to > start) total += to - start;
    reach = Math.max(reach, to);
  }
  return total;
}

/** How many events touch each day, by dayKey – an event over several days counts on each */
export function countByDay(events: readonly Timed[]) {
  const counts = new Map<string, number>();
  for (const e of events) {
    let day = startOfDay(e.start);
    do {
      const key = dayKey(day);
      counts.set(key, (counts.get(key) ?? 0) + 1);
      day = addDays(day, 1);
    } while (day < e.end);
  }
  return counts;
}

export type MeetingStatus = "past" | "live" | "upcoming";

export const statusOf = (e: Timed, now: Date): MeetingStatus => (e.end <= now ? "past" : e.start <= now ? "live" : "upcoming");

/** "30 min", "1 h", "1 h 30 min" */
export function durationLabel(minutes: number) {
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  const rest = m % 60;
  return rest ? `${Math.floor(m / 60)} h ${rest} min` : `${m / 60} h`;
}

/** "in 12 min", "in 1 h 5 min", or "now" once it's started */
export function untilLabel(from: Date, to: Date) {
  const minutes = Math.ceil((to.getTime() - from.getTime()) / 60_000);
  return minutes <= 0 ? "now" : `in ${durationLabel(minutes)}`;
}

/** "Maya", "Maya and Jonas", "Maya, Jonas and 3 others" – first names only */
export function peopleLabel(names: readonly string[]) {
  const first = names.map((n) => n.trim().split(/\s+/)[0] ?? n);
  if (first.length <= 2) return first.join(" and ");
  const rest = first.length - 2;
  return `${first[0]}, ${first[1]} and ${rest} ${rest === 1 ? "other" : "others"}`;
}
