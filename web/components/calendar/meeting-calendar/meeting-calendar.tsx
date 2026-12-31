/**
 * Meeting Calendar – your meetings by day, week, month or year, like a desktop calendar.
 *
 * Day and week lay meetings out on an hour grid as soft tinted cards – side by side where they overlap – with who's
 * coming and a join link on the ones still to come. A red line marks now and glides as the clock runs; the view opens
 * scrolled to it. Month shows each day's first meetings with a count of the rest, year shows how busy every day is.
 * Whatever day you pick opens in the side panel: its meetings in order, the live one with how far it has run, the next
 * one with how soon it starts, each with its people and a Join button. Views and steps slide in the way you went.
 *
 *   <MeetingCalendar meetings={meetings} defaultView="week" defaultDate={new Date(2026, 11, 14)} />
 */

import { useEffect, useMemo, useState, type CSSProperties } from "react";

import { minutesOf, monthGrid, rangeOf, sameDay, shiftDate, weekOf, within, type CalendarView, type WeekStart } from "./meeting-calendar-math";
import { DayPanel, HOUR, MonthGrid, TimeGrid, YearGrid, type Formats } from "./meeting-calendar-views";
import { useReducedMotion } from "./use-reduced-motion";

/* ---------- Types ---------- */

export type { CalendarView, WeekStart } from "./meeting-calendar-math";

export type MeetingTone = "blue" | "purple" | "green" | "orange" | "pink" | "teal";

export type MeetingPerson = {
  name: string;
  /** A photo – without one they get their initials */
  avatar?: string;
};

export type Meeting = {
  id: string;
  title: string;
  start: Date;
  end: Date;
  /** Spans whole days, shown above the hours */
  allDay?: boolean;
  /** Its card's tint – without one it gets one from its id */
  tone?: MeetingTone;
  people?: MeetingPerson[];
  /** The video call link */
  join?: string;
  /** Where the call happens, e.g. "Google Meet" */
  via?: string;
  /** A room or an address */
  location?: string;
};

export type MeetingCalendarProps = {
  meetings: Meeting[];
  /** The view – makes it controlled */
  view?: CalendarView;
  defaultView?: CalendarView;
  onViewChange?: (view: CalendarView) => void;
  /** The day in focus, also the side panel's day – makes it controlled */
  date?: Date;
  defaultDate?: Date;
  onDateChange?: (date: Date) => void;
  /** The time it is – without it the calendar follows the clock */
  now?: Date;
  weekStartsOn?: WeekStart;
  /** Month, weekday and time names */
  locale?: string;
  /** The hour day and week open at when today isn't in view */
  scrollToHour?: number;
  /** The height of the calendar's body in px */
  height?: number;
  /** Shows the side panel for the day in focus */
  panel?: boolean;
  /** A meeting was picked, from the element that was pressed */
  onSelect?: (meeting: Meeting, anchor: HTMLElement) => void;
  /** Join was pressed – the link still opens */
  onJoin?: (meeting: Meeting) => void;
  className?: string;
};

/* ---------- Meeting Calendar ---------- */

const VIEWS: CalendarView[] = ["day", "week", "month", "year"];
const VIEW_LABEL: Record<CalendarView, string> = { day: "Day", week: "Week", month: "Month", year: "Year" };

function useFormats(locale: string): Formats {
  return useMemo(() => {
    const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, o);
    return {
      time: f({ hour: "numeric", minute: "2-digit" }),
      hour: f({ hour: "numeric" }),
      weekday: f({ weekday: "short" }),
      weekdayLong: f({ weekday: "long" }),
      narrow: f({ weekday: "narrow" }),
      dayMonth: f({ day: "numeric", month: "long" }),
      month: f({ month: "long" }),
      monthShort: f({ month: "short" }),
      monthYear: f({ month: "long", year: "numeric" }),
      full: f({ weekday: "long", day: "numeric", month: "long", year: "numeric" }),
    };
  }, [locale]);
}

/** The time, ticking every 30 s once mounted – null on the server so it never mismatches */
function useClock(fixed: Date | undefined) {
  const [clock, setClock] = useState<Date | null>(null);
  useEffect(() => {
    if (fixed) return;
    setClock(new Date());
    const timer = window.setInterval(() => setClock(new Date()), 30_000);
    return () => clearInterval(timer);
  }, [fixed]);
  return fixed ?? clock;
}

export function MeetingCalendar({
  meetings,
  view: viewProp,
  defaultView = "week",
  onViewChange,
  date: dateProp,
  defaultDate,
  onDateChange,
  now: nowProp,
  weekStartsOn = 1,
  locale = "en-US",
  scrollToHour = 8,
  height = 560,
  panel = true,
  onSelect,
  onJoin,
  className,
}: MeetingCalendarProps) {
  const reduced = useReducedMotion();
  const fmt = useFormats(locale);
  const now = useClock(nowProp);

  const [viewState, setViewState] = useState(defaultView);
  const view = viewProp ?? viewState;
  const [dateState, setDateState] = useState(() => defaultDate ?? nowProp ?? meetings[0]?.start);
  // Without a day to start from, it's today – known only once the clock runs in the browser
  const date = dateProp ?? dateState ?? now;
  const [picked, setPicked] = useState<string | null>(null);
  /** Which way the last step went, so the view slides in from that side */
  const [dir, setDir] = useState(0);

  if (!date)
    return (
      <section className={["ui-mcal", className].filter(Boolean).join(" ")} aria-label="Calendar" aria-busy="true">
        <style href="ui-meeting-calendar" precedence="default">
          {css}
        </style>
        <div style={{ height: height + 93 }} />
      </section>
    );

  const range = rangeOf(view, date, weekStartsOn);
  const nowInView = now !== null && within(now, range);

  const setView = (next: CalendarView) => {
    if (next === view) return;
    setDir(VIEWS.indexOf(next) > VIEWS.indexOf(view) ? 1 : -1);
    setViewState(next);
    onViewChange?.(next);
  };
  const setDate = (next: Date, step = Math.sign(next.getTime() - date.getTime())) => {
    if (!within(next, range)) setDir(step);
    setDateState(next);
    onDateChange?.(next);
  };
  const pickDay = (day: Date) => {
    setPicked(null);
    setDate(day);
  };
  const pickMeeting = (m: Meeting, anchor: HTMLElement) => {
    setPicked(m.id);
    if (!sameDay(m.start, date)) setDate(m.start);
    onSelect?.(m, anchor);
  };
  const openDay = (day: Date) => {
    pickDay(day);
    setView("day");
  };

  const title =
    view === "day"
      ? fmt.full.format(date)
      : view === "week"
        ? weekTitle(weekOf(date, weekStartsOn), fmt)
        : view === "month"
          ? fmt.monthYear.format(date)
          : String(date.getFullYear());

  const body =
    view === "day" || view === "week" ? (
      <TimeGrid
        days={view === "day" ? [date] : weekOf(date, weekStartsOn)}
        meetings={meetings}
        now={now}
        date={date}
        picked={picked}
        fmt={fmt}
        height={height}
        scrollTo={nowInView && now ? (Math.max(0, minutesOf(now) - 90) * HOUR) / 60 : scrollToHour * HOUR}
        reduced={reduced}
        onDay={view === "week" ? openDay : undefined}
        onMeeting={pickMeeting}
        onJoin={onJoin}
      />
    ) : view === "month" ? (
      <MonthGrid
        days={monthGrid(date, weekStartsOn)}
        month={date.getMonth()}
        meetings={meetings}
        now={now}
        date={date}
        picked={picked}
        fmt={fmt}
        height={height}
        onDay={pickDay}
        onOpenDay={openDay}
        onMeeting={pickMeeting}
      />
    ) : (
      <YearGrid
        year={date.getFullYear()}
        weekStartsOn={weekStartsOn}
        meetings={meetings}
        now={now}
        date={date}
        fmt={fmt}
        height={height}
        onDay={pickDay}
        onMonth={(month) => {
          pickDay(month);
          setView("month");
        }}
      />
    );

  return (
    <section
      className={["ui-mcal", className].filter(Boolean).join(" ")}
      aria-label={`Calendar, ${title}`}
      style={{ "--ui-mcal-h": `${height}px` } as CSSProperties}
    >
      <style href="ui-meeting-calendar" precedence="default">
        {css}
      </style>

      <header className="ui-mcal__head">
        <h3 key={title} className="ui-mcal__title" aria-live="polite">
          {title}
        </h3>
        <div className="ui-mcal__nav">
          <button
            type="button"
            className="ui-mcal__today"
            disabled={nowInView && (view !== "day" || (now !== null && sameDay(now, date)))}
            onClick={() => now && pickDay(now)}
          >
            Today
          </button>
          <button type="button" className="ui-mcal__step" aria-label={`Previous ${view}`} onClick={() => setDate(shiftDate(view, date, -1), -1)}>
            {chevron(-1)}
          </button>
          <button type="button" className="ui-mcal__step" aria-label={`Next ${view}`} onClick={() => setDate(shiftDate(view, date, 1), 1)}>
            {chevron(1)}
          </button>
        </div>
        <div className="ui-mcal__views" role="group" aria-label="View" style={{ "--i": VIEWS.indexOf(view) } as CSSProperties}>
          <i className="ui-mcal__pill" aria-hidden="true" />
          {VIEWS.map((v) => (
            <button key={v} type="button" className="ui-mcal__view" aria-pressed={v === view} onClick={() => setView(v)}>
              {VIEW_LABEL[v]}
            </button>
          ))}
        </div>
      </header>

      <div className="ui-mcal__main" data-panel={panel || undefined}>
        <div key={`${view}:${range.start.getTime()}`} className="ui-mcal__body" style={{ "--dir": dir } as CSSProperties}>
          {body}
        </div>
        {panel && <DayPanel day={date} meetings={meetings} now={now} picked={picked} fmt={fmt} onMeeting={pickMeeting} onJoin={onJoin} />}
      </div>
    </section>
  );
}

function weekTitle(days: Date[], fmt: Formats) {
  const first = days[0]!;
  const last = days[6]!;
  if (first.getMonth() === last.getMonth()) return fmt.monthYear.format(first);
  if (first.getFullYear() === last.getFullYear()) return `${fmt.monthShort.format(first)} – ${fmt.monthShort.format(last)} ${last.getFullYear()}`;
  return `${fmt.monthShort.format(first)} ${first.getFullYear()} – ${fmt.monthShort.format(last)} ${last.getFullYear()}`;
}

/* ---------- Icons ---------- */

const chevron = (dir: 1 | -1) => (
  <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={dir === 1 ? "m4.5 2.5 3.5 3.5-3.5 3.5" : "m7.5 2.5-3.5 3.5 3.5 3.5"} />
  </svg>
);

/* ---------- Styles ---------- */

const css = /* css */ `
/* Colors and motion as variables – override them on .ui-mcal */
.ui-mcal {
  --ui-mcal-card: var(--aui-surface);
  --ui-mcal-fill: var(--aui-subtle);
  --ui-mcal-ink: var(--aui-ink);
  --ui-mcal-text: color-mix(in srgb, var(--ui-mcal-ink) 72%, transparent);
  --ui-mcal-muted: var(--muted-foreground);
  --ui-mcal-line: var(--aui-border);
  --ui-mcal-half: color-mix(in srgb, var(--ui-mcal-line) 45%, transparent);
  --ui-mcal-box: var(--aui-border-strong);
  --ui-mcal-focus: var(--aui-focus);
  --ui-mcal-red: var(--aui-danger);
  --ui-mcal-live: var(--aui-green);
  --ui-mcal-blue: var(--aui-blue);
  --ui-mcal-purple: var(--aui-purple);
  --ui-mcal-green: var(--aui-green);
  --ui-mcal-orange: var(--aui-orange);
  --ui-mcal-pink: var(--aui-pink);
  --ui-mcal-teal: var(--aui-teal);
  --ui-mcal-shadow: var(--aui-shadow-card);
  --ui-mcal-radius: var(--aui-radius-lg);
  --ui-mcal-ease: cubic-bezier(0.32, 0.72, 0.24, 1);
  --ui-mcal-gutter: 56px;
  --ui-mcal-panel: 272px;

  container: ui-mcal / inline-size;
  position: relative;
  width: 100%;
  overflow: hidden;
  border-radius: var(--ui-mcal-radius);
  background: var(--ui-mcal-card);
  box-shadow: var(--ui-mcal-shadow);
  font-size: 13px;
  line-height: 20px;
  color: var(--ui-mcal-ink);
}
.ui-mcal button { font: inherit; color: inherit; }
.ui-mcal :is(button, a, [tabindex]):focus-visible { outline: 2px solid var(--ui-mcal-focus); outline-offset: 1px; }

/* Header: where you are, the steps and the views */
.ui-mcal__head { display: flex; align-items: center; gap: 12px; min-width: 0; padding: 12px 14px 12px 16px; border-bottom: 1px solid var(--ui-mcal-line); }
.ui-mcal__title {
  flex: 1; min-width: 0; overflow: hidden; margin: 0; font-size: 15px; font-weight: 500; letter-spacing: -0.01em;
  white-space: nowrap; text-overflow: ellipsis; font-variant-numeric: tabular-nums;
  animation: ui-mcal-land 0.35s var(--ui-mcal-ease) backwards;
}
.ui-mcal__nav { display: flex; flex: none; align-items: center; gap: 2px; }
.ui-mcal__today, .ui-mcal__step {
  display: grid; place-items: center; height: 28px; border: 0; border-radius: 7px; background: transparent; cursor: pointer;
  transition: background-color 0.15s, opacity 0.15s, transform 0.15s var(--ui-mcal-ease);
}
.ui-mcal__today { padding: 0 10px; margin-right: 4px; box-shadow: inset 0 0 0 1px var(--ui-mcal-line); font-size: 12px; font-weight: 500; }
.ui-mcal__step { width: 28px; color: var(--ui-mcal-text); }
.ui-mcal__step > svg { width: 13px; height: 13px; }
.ui-mcal__today:not(:disabled):hover, .ui-mcal__step:hover { background: var(--ui-mcal-fill); }
.ui-mcal__today:active, .ui-mcal__step:active { transform: scale(0.95); }
.ui-mcal__today:disabled { opacity: 0.45; cursor: default; }

.ui-mcal__views {
  position: relative; display: grid; flex: none; grid-template-columns: repeat(4, 1fr); padding: 2px; border-radius: 8px; background: var(--ui-mcal-fill);
}
.ui-mcal__pill {
  position: absolute; top: 2px; bottom: 2px; left: 2px; width: calc((100% - 4px) / 4); border-radius: 6px; background: var(--ui-mcal-card);
  box-shadow: 0 0 0 0.5px var(--ui-mcal-box), 0 1px 2px rgba(0, 0, 0, 0.08);
  transform: translateX(calc(var(--i) * 100%)); transition: transform 0.35s var(--ui-mcal-ease);
}
.ui-mcal__view {
  position: relative; height: 24px; padding: 0 12px; border: 0; border-radius: 6px; background: none; cursor: pointer;
  font-size: 12px; font-weight: 500; color: var(--ui-mcal-muted) !important; transition: color 0.2s;
}
.ui-mcal__view[aria-pressed="true"] { color: var(--ui-mcal-ink) !important; }
.ui-mcal__view:not([aria-pressed="true"]):hover { color: var(--ui-mcal-text) !important; }

/* The view and the day's panel */
.ui-mcal__main { display: grid; grid-template-columns: minmax(0, 1fr); }
.ui-mcal__main[data-panel] { grid-template-columns: minmax(0, 1fr) var(--ui-mcal-panel); }
.ui-mcal__body { min-width: 0; animation: ui-mcal-slide 0.42s var(--ui-mcal-ease) backwards; }

/* Day and week: an hour grid */
.ui-mcal__days, .ui-mcal__allday, .ui-mcal__hours { display: grid; grid-template-columns: var(--ui-mcal-gutter) repeat(var(--cols), minmax(0, 1fr)); }
.ui-mcal__days { border-bottom: 1px solid var(--ui-mcal-line); }
.ui-mcal__day {
  display: flex; align-items: center; justify-content: center; gap: 6px; height: 40px; padding: 0; border: 0; border-left: 1px solid var(--ui-mcal-line);
  background: none; font-size: 12px; color: var(--ui-mcal-muted);
}
.ui-mcal__days[data-single] .ui-mcal__day { justify-content: flex-start; padding-left: 12px; }
button.ui-mcal__day { cursor: pointer; transition: background-color 0.15s; }
button.ui-mcal__day:hover { background: var(--ui-mcal-fill); }
.ui-mcal__dow { font-weight: 500; }
.ui-mcal__num {
  display: grid; place-items: center; min-width: 24px; height: 24px; padding: 0 4px; border-radius: 99px;
  font-size: 13px; font-weight: 500; color: var(--ui-mcal-ink); font-variant-numeric: tabular-nums;
}
.ui-mcal__num[data-today] { background: var(--ui-mcal-red); color: var(--on-scrim); }
.ui-mcal__corner { display: flex; align-items: center; justify-content: flex-end; padding-right: 8px; font-size: 10.5px; color: var(--ui-mcal-muted); }
.ui-mcal__allday { border-bottom: 1px solid var(--ui-mcal-line); }
.ui-mcal__allday-col { display: grid; align-content: start; gap: 2px; min-width: 0; padding: 4px 3px; border-left: 1px solid var(--ui-mcal-line); }

.ui-mcal__scroll { overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }
.ui-mcal__scroll:focus-visible { outline-offset: -2px !important; }
.ui-mcal__hours { position: relative; }
.ui-mcal__gutter { position: relative; }
.ui-mcal__hour {
  position: absolute; right: 8px; translate: 0 -50%; font-size: 10.5px; line-height: 1; color: var(--ui-mcal-muted);
  white-space: nowrap; font-variant-numeric: tabular-nums; transition: opacity 0.2s;
}
.ui-mcal__hour[data-hidden] { opacity: 0; }
.ui-mcal__now-at {
  position: absolute; right: 4px; translate: 0 -50%; z-index: 3; padding: 1px 4px; border-radius: 4px; background: var(--ui-mcal-red);
  font-size: 10px; line-height: 12px; font-weight: 500; color: var(--on-scrim); white-space: nowrap; font-variant-numeric: tabular-nums;
  transition: top 0.6s var(--ui-mcal-ease);
}
.ui-mcal__col {
  position: relative; border-left: 1px solid var(--ui-mcal-line);
  background:
    /* ui-slop-ignore: the hour lines of the grid, not a color ramp */
    linear-gradient(var(--ui-mcal-line) 1px, transparent 1px) 0 0 / 100% ${HOUR}px,
    /* ui-slop-ignore: the half-hour lines of the grid, not a color ramp */
    linear-gradient(var(--ui-mcal-half) 1px, transparent 1px) 0 ${HOUR / 2}px / 100% ${HOUR}px;
}
.ui-mcal__col[data-weekend] { background-color: color-mix(in srgb, var(--ui-mcal-fill) 55%, transparent); }

/* Meetings: soft tinted cards with an accent bar */
.ui-mcal__event {
  position: absolute; z-index: 1; display: flex; flex-direction: column; gap: 3px; overflow: hidden; padding: 3px 6px 4px 9px; border-radius: 6px;
  background: color-mix(in srgb, var(--c) 13%, var(--ui-mcal-card));
  box-shadow: 0 0 0 1px var(--ui-mcal-card);
  transition: background-color 0.2s, box-shadow 0.2s, opacity 0.3s, transform 0.2s var(--ui-mcal-ease);
  animation: ui-mcal-pop 0.4s var(--ui-mcal-ease) calc(0.12s + var(--i) * 30ms) backwards;
}
.ui-mcal__event::before { content: ""; position: absolute; top: 3px; bottom: 3px; left: 3px; width: 3px; border-radius: 3px; background: var(--c); }
.ui-mcal__event:hover { z-index: 2; background: color-mix(in srgb, var(--c) 19%, var(--ui-mcal-card)); }
.ui-mcal__event[data-status="past"] { opacity: 0.58; }
.ui-mcal__event[data-status="past"]::before { background: color-mix(in srgb, var(--c) 55%, var(--ui-mcal-card)); }
.ui-mcal__event[data-status="live"] { box-shadow: 0 0 0 1px var(--ui-mcal-card), inset 0 0 0 1px color-mix(in srgb, var(--c) 55%, transparent); }
.ui-mcal__event[data-picked] {
  z-index: 3; opacity: 1; background: color-mix(in srgb, var(--c) 22%, var(--ui-mcal-card));
  box-shadow: 0 0 0 1px var(--ui-mcal-card), 0 0 0 2.5px var(--c), 0 6px 16px rgba(0, 0, 0, 0.1);
}
.ui-mcal__hit {
  display: flex; flex-direction: column; min-width: 0; padding: 0; border: 0; background: none; text-align: start; cursor: pointer;
}
.ui-mcal__hit::after { content: ""; position: absolute; inset: 0; border-radius: inherit; }
.ui-mcal__hit:focus-visible { outline: none !important; }
.ui-mcal__hit:focus-visible::after { box-shadow: inset 0 0 0 2px var(--ui-mcal-focus); }
.ui-mcal__event-title {
  overflow: hidden; font-size: 12px; line-height: 15px; font-weight: 500; text-overflow: ellipsis;
  color: color-mix(in srgb, var(--c) 42%, var(--ui-mcal-ink));
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2;
}
.ui-mcal__event-time { font-size: 11px; line-height: 14px; color: color-mix(in srgb, var(--c) 55%, var(--ui-mcal-muted)); font-variant-numeric: tabular-nums; white-space: nowrap; }
.ui-mcal__event[data-size="s"] { padding-block: 1px; }
.ui-mcal__event[data-size="s"] .ui-mcal__hit { flex-direction: row; align-items: baseline; gap: 5px; }
.ui-mcal__event[data-size="s"] .ui-mcal__event-title { -webkit-line-clamp: 1; flex: 0 1 auto; }
.ui-mcal__event[data-size="m"] .ui-mcal__event-title { -webkit-line-clamp: 1; }
.ui-mcal__event .ui-mcal__faces { position: relative; pointer-events: none; }
.ui-mcal__event-join {
  position: absolute; top: 3px; right: 3px; z-index: 1; display: grid; place-items: center; width: 20px; height: 20px; border-radius: 5px;
  background: color-mix(in srgb, var(--c) 18%, var(--ui-mcal-card)); color: color-mix(in srgb, var(--c) 70%, var(--ui-mcal-ink));
  opacity: 0; transition: opacity 0.15s, background-color 0.15s;
}
.ui-mcal__event-join > svg { width: 12px; height: 12px; }
.ui-mcal__event:is(:hover, :focus-within, [data-status="live"]) .ui-mcal__event-join { opacity: 1; }
.ui-mcal__event-join:hover { background: var(--c); color: var(--on-scrim); }
.ui-mcal__event:has(.ui-mcal__event-join) .ui-mcal__hit { padding-right: 18px; }

/* Now: a red line across today, a faint one across the rest of the week */
.ui-mcal__now { position: absolute; left: 0; right: 0; z-index: 4; height: 0; border-top: 1px solid color-mix(in srgb, var(--ui-mcal-red) 30%, transparent); pointer-events: none; }
.ui-mcal__now[data-today] { border-top: 2px solid var(--ui-mcal-red); margin-top: -1px; }
.ui-mcal__now[data-today]::before {
  content: ""; position: absolute; top: -5px; left: -5px; width: 8px; height: 8px; border-radius: 99px; background: var(--ui-mcal-red);
  box-shadow: 0 0 0 2px var(--ui-mcal-card);
}
.ui-mcal__now[data-today]::after {
  content: ""; position: absolute; top: -5px; left: -5px; width: 8px; height: 8px; border-radius: 99px;
  animation: ui-mcal-ping 2s var(--ui-mcal-ease) infinite;
}
.ui-mcal__now[data-smooth] { transition: top 0.6s var(--ui-mcal-ease); }

/* Month */
.ui-mcal__month { display: grid; grid-template-rows: auto 1fr; }
.ui-mcal__weekdays { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); border-bottom: 1px solid var(--ui-mcal-line); }
.ui-mcal__weekdays span { padding: 8px 10px 6px; font-size: 11px; font-weight: 500; color: var(--ui-mcal-muted); text-align: end; }
.ui-mcal__cells { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); grid-template-rows: repeat(6, minmax(0, 1fr)); }
.ui-mcal__cell {
  display: flex; flex-direction: column; gap: 2px; min-width: 0; min-height: 0; overflow: hidden; padding: 4px 4px 3px;
  border-left: 1px solid var(--ui-mcal-line); border-bottom: 1px solid var(--ui-mcal-line); cursor: default;
  transition: background-color 0.15s;
  animation: ui-mcal-land 0.38s var(--ui-mcal-ease) calc(0.06s + var(--i) * 35ms) backwards;
}
.ui-mcal__cell:nth-child(7n + 1) { border-left: 0; }
.ui-mcal__cell:nth-last-child(-n + 7) { border-bottom: 0; }
.ui-mcal__cell[data-weekend] { background: color-mix(in srgb, var(--ui-mcal-fill) 55%, transparent); }
.ui-mcal__cell:hover { background: color-mix(in srgb, var(--ui-mcal-fill) 80%, transparent); }
.ui-mcal__cell[data-picked] { background: color-mix(in srgb, var(--ui-mcal-focus) 6%, var(--ui-mcal-card)); box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--ui-mcal-focus) 55%, transparent); }
.ui-mcal__cell[data-out] > * { opacity: 0.42; }
.ui-mcal__cell-num {
  align-self: flex-end; flex: none; min-width: 22px; height: 22px; padding: 0 6px; border: 0; border-radius: 99px; background: none; cursor: pointer;
  font-size: 12px; font-weight: 500; font-variant-numeric: tabular-nums; transition: background-color 0.15s;
}
.ui-mcal__cell-num:hover { background: var(--ui-mcal-fill); }
.ui-mcal__cell-num[data-today] { background: var(--ui-mcal-red); color: var(--on-scrim) !important; font-weight: 500; }
.ui-mcal__chip {
  position: relative; display: flex; flex: none; align-items: center; gap: 5px; min-width: 0; height: 19px; padding: 0 5px; border: 0; border-radius: 4px;
  background: none; text-align: start; cursor: pointer; font-size: 11.5px !important; line-height: 19px;
  transition: background-color 0.15s, box-shadow 0.15s;
}
.ui-mcal__chip:hover { background: color-mix(in srgb, var(--c) 12%, transparent); }
.ui-mcal__chip[data-solid] { background: color-mix(in srgb, var(--c) 15%, var(--ui-mcal-card)); color: color-mix(in srgb, var(--c) 45%, var(--ui-mcal-ink)) !important; font-weight: 500; }
.ui-mcal__chip[data-solid] { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ui-mcal__chip[data-past] { opacity: 0.55; }
.ui-mcal__chip[data-picked] { background: color-mix(in srgb, var(--c) 18%, var(--ui-mcal-card)); box-shadow: inset 0 0 0 1.5px var(--c); opacity: 1; }
.ui-mcal__chip-dot { flex: none; width: 6px; height: 6px; border-radius: 99px; background: var(--c); }
.ui-mcal__chip-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ui-mcal__chip-time { flex: none; font-size: 10.5px; color: var(--ui-mcal-muted); font-variant-numeric: tabular-nums; }
.ui-mcal__more { padding: 0 5px; font-size: 11px; line-height: 16px; font-weight: 500; color: var(--ui-mcal-muted); }

/* Year: twelve small months, each day tinted by how busy it is */
.ui-mcal__year {
  display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); align-content: start; gap: 16px 20px; overflow-y: auto;
  padding: 16px 18px; scrollbar-width: thin;
}
.ui-mcal__mini { animation: ui-mcal-land 0.38s var(--ui-mcal-ease) calc(0.04s + var(--i) * 22ms) backwards; }
.ui-mcal__mini-name {
  margin: 0 0 4px -6px; padding: 1px 6px; border: 0; border-radius: 6px; background: none; cursor: pointer;
  font-size: 12.5px !important; font-weight: 500; transition: background-color 0.15s;
}
.ui-mcal__mini-name:hover { background: var(--ui-mcal-fill); }
.ui-mcal__mini-name[data-now] { color: var(--ui-mcal-red) !important; }
.ui-mcal__mini-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 1px; }
.ui-mcal__mini-dow { font-size: 9.5px; line-height: 16px; text-align: center; color: var(--ui-mcal-muted); }
.ui-mcal__mini-day {
  aspect-ratio: 1; min-width: 0; padding: 0; border: 0; border-radius: 99px; background: none; cursor: pointer;
  font-size: 10.5px !important; line-height: 1; font-variant-numeric: tabular-nums; transition: background-color 0.15s, transform 0.15s var(--ui-mcal-ease);
}
.ui-mcal__mini-day:hover { background: var(--ui-mcal-fill); transform: scale(1.12); }
.ui-mcal__mini-day[data-heat="1"] { background: color-mix(in srgb, var(--ui-mcal-blue) 13%, transparent); }
.ui-mcal__mini-day[data-heat="2"] { background: color-mix(in srgb, var(--ui-mcal-blue) 26%, transparent); }
.ui-mcal__mini-day[data-heat="3"] { background: color-mix(in srgb, var(--ui-mcal-blue) 42%, transparent); font-weight: 500; }
.ui-mcal__mini-day[data-picked] { box-shadow: inset 0 0 0 1.5px var(--ui-mcal-ink); }
.ui-mcal__mini-day[data-today] { background: var(--ui-mcal-red); color: var(--on-scrim) !important; font-weight: 500; }

/* The day's panel */
.ui-mcal__panel { display: flex; flex-direction: column; min-width: 0; max-height: calc(var(--ui-mcal-h) + 40px); border-left: 1px solid var(--ui-mcal-line); background: color-mix(in srgb, var(--ui-mcal-fill) 40%, var(--ui-mcal-card)); }
.ui-mcal__panel-head { display: grid; padding: 14px 16px 10px; line-height: 18px; animation: ui-mcal-land 0.35s var(--ui-mcal-ease) backwards; }
.ui-mcal__panel-dow { font-size: 11.5px; font-weight: 500; color: var(--ui-mcal-muted); }
.ui-mcal__panel-date { font-size: 18px; line-height: 24px; font-weight: 500; letter-spacing: -0.01em; }
.ui-mcal__panel-meta { display: flex; gap: 5px; margin-top: 2px; font-size: 11.5px; color: var(--ui-mcal-muted); font-variant-numeric: tabular-nums; }
.ui-mcal__sep { opacity: 0.6; }
.ui-mcal__agenda { display: grid; align-content: start; gap: 8px; flex: 1; min-height: 0; margin: 0; padding: 2px 12px 14px; overflow-y: auto; list-style: none; scrollbar-width: thin; }
.ui-mcal__item {
  position: relative; display: grid; gap: 4px; padding: 10px 12px 11px 15px; border-radius: 9px;
  background: color-mix(in srgb, var(--c) 9%, var(--ui-mcal-card));
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--c) 14%, transparent);
  transition: box-shadow 0.25s, opacity 0.3s, background-color 0.2s;
  animation: ui-mcal-land 0.4s var(--ui-mcal-ease) calc(0.08s + var(--i) * 45ms) backwards;
}
.ui-mcal__item::before { content: ""; position: absolute; top: 10px; bottom: 10px; left: 6px; width: 3px; border-radius: 3px; background: var(--c); }
.ui-mcal__item:hover { background: color-mix(in srgb, var(--c) 13%, var(--ui-mcal-card)); }
.ui-mcal__item[data-status="past"] { opacity: 0.6; }
.ui-mcal__item[data-status="live"] { box-shadow: 0 0 0 1.5px color-mix(in srgb, var(--c) 60%, transparent), 0 4px 14px color-mix(in srgb, var(--c) 14%, transparent); }
.ui-mcal__item[data-picked] { opacity: 1; box-shadow: 0 0 0 2px var(--c), 0 6px 18px rgba(0, 0, 0, 0.08); }
.ui-mcal__item-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.ui-mcal__item-time { display: flex; gap: 6px; font-size: 11.5px; line-height: 16px; font-weight: 500; color: color-mix(in srgb, var(--c) 60%, var(--ui-mcal-text)); font-variant-numeric: tabular-nums; }
.ui-mcal__item-len { font-weight: 400; color: var(--ui-mcal-muted); }
.ui-mcal__item-hit {
  padding: 0; border: 0; background: none; text-align: start; cursor: pointer;
  font-size: 13.5px !important; line-height: 18px; font-weight: 500; text-wrap: pretty;
}
.ui-mcal__item-hit::after { content: ""; position: absolute; inset: 0; border-radius: inherit; }
.ui-mcal__item-hit:focus-visible { outline: none !important; }
.ui-mcal__item-hit:focus-visible::after { box-shadow: 0 0 0 2px var(--ui-mcal-focus); }
.ui-mcal__item-where { display: flex; align-items: center; gap: 4px; font-size: 11.5px; line-height: 16px; color: var(--ui-mcal-muted); }
.ui-mcal__item-where > svg { width: 11px; height: 11px; flex: none; }
.ui-mcal__item-people { display: flex; align-items: center; gap: 7px; min-width: 0; margin-top: 2px; }
.ui-mcal__item-names { min-width: 0; overflow: hidden; font-size: 11.5px; line-height: 16px; color: var(--ui-mcal-text); text-overflow: ellipsis; white-space: nowrap; }
.ui-mcal__badge {
  display: inline-flex; flex: none; align-items: center; gap: 5px; height: 18px; padding: 0 7px; border-radius: 99px;
  background: color-mix(in srgb, var(--ui-mcal-ink) 6%, transparent); font-size: 10.5px; font-weight: 500; color: var(--ui-mcal-muted); white-space: nowrap;
  animation: ui-mcal-pop 0.35s var(--ui-mcal-ease) backwards;
}
.ui-mcal__badge[data-next] { background: color-mix(in srgb, var(--c) 16%, transparent); color: color-mix(in srgb, var(--c) 62%, var(--ui-mcal-ink)); }
.ui-mcal__badge[data-live] { background: color-mix(in srgb, var(--ui-mcal-red) 12%, transparent); color: var(--ui-mcal-red); }
.ui-mcal__badge[data-live] i { width: 6px; height: 6px; border-radius: 99px; background: var(--ui-mcal-red); animation: ui-mcal-breathe 1.6s ease-in-out infinite; }
.ui-mcal__progress { position: relative; height: 3px; margin-top: 4px; overflow: hidden; border-radius: 3px; background: color-mix(in srgb, var(--c) 16%, transparent); }
.ui-mcal__progress i { position: absolute; inset: 0; border-radius: inherit; background: var(--c); transform-origin: left; transition: transform 0.6s var(--ui-mcal-ease); }
.ui-mcal__join {
  position: relative; z-index: 1; display: inline-flex; justify-self: start; align-items: center; gap: 6px; height: 28px; margin-top: 6px; padding: 0 11px 0 9px;
  border-radius: 7px; background: var(--ui-mcal-card); box-shadow: 0 0 0 0.5px var(--ui-mcal-box), 0 1px 2px rgba(0, 0, 0, 0.06);
  font-size: 12px; font-weight: 500; color: var(--ui-mcal-ink); text-decoration: none;
  transition: transform 0.15s var(--ui-mcal-ease), background-color 0.15s, box-shadow 0.15s;
}
.ui-mcal__join > svg { width: 14px; height: 14px; }
.ui-mcal__join:hover { background: var(--ui-mcal-fill); }
.ui-mcal__join[data-live] { background: var(--c); box-shadow: 0 1px 2px color-mix(in srgb, var(--c) 40%, transparent); color: var(--on-scrim); }
.ui-mcal__join[data-live]:hover { background: color-mix(in srgb, var(--c) 88%, var(--scrim)); }
.ui-mcal__join:active { transform: scale(0.97); }
.ui-mcal__clear { margin: 0; padding: 0 16px 14px; font-size: 12px; color: var(--ui-mcal-muted); animation: ui-mcal-land 0.4s var(--ui-mcal-ease) 0.3s backwards; }

/* People: overlapping initials or photos */
.ui-mcal__faces { display: flex; flex: none; padding-left: 4px; }
.ui-mcal__face {
  display: grid; place-items: center; width: 20px; height: 20px; margin-left: -4px; overflow: hidden; border-radius: 99px;
  background: color-mix(in srgb, var(--f, var(--ui-mcal-muted)) 22%, var(--ui-mcal-card)); box-shadow: 0 0 0 1.5px var(--ui-mcal-card);
  font-size: 8.5px; font-weight: 500; letter-spacing: 0.02em; color: color-mix(in srgb, var(--f, var(--ui-mcal-ink)) 70%, var(--ui-mcal-ink));
}
.ui-mcal__face img { width: 100%; height: 100%; object-fit: cover; }
.ui-mcal__face[data-more] { background: var(--ui-mcal-fill); color: var(--ui-mcal-text); }
.ui-mcal__event .ui-mcal__face { width: 18px; height: 18px; font-size: 8px; }

@keyframes ui-mcal-slide { from { opacity: 0; transform: translateX(calc(var(--dir) * 14px)); filter: blur(2px); } }
@keyframes ui-mcal-pop { from { opacity: 0; transform: scale(0.94) translateY(3px); } }
@keyframes ui-mcal-land { from { opacity: 0; filter: blur(3px); transform: translateY(4px); } }
@keyframes ui-mcal-ping { from { box-shadow: 0 0 0 0 color-mix(in srgb, var(--ui-mcal-red) 50%, transparent); } 70%, 100% { box-shadow: 0 0 0 7px transparent; } }
@keyframes ui-mcal-breathe { 50% { box-shadow: 0 0 0 3px color-mix(in srgb, var(--ui-mcal-red) 22%, transparent); } }

/* Mid: the year folds to three months a row */
@container ui-mcal (max-width: 899px) {
  .ui-mcal__year { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
/* Narrow: the panel moves under the view, the views tighten */
@container ui-mcal (max-width: 719px) {
  .ui-mcal__main[data-panel] { grid-template-columns: minmax(0, 1fr); }
  .ui-mcal__panel { max-height: none; border-left: 0; border-top: 1px solid var(--ui-mcal-line); }
  .ui-mcal__year { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ui-mcal__head { flex-wrap: wrap; }
  .ui-mcal__title { flex-basis: 100%; }
  .ui-mcal__views { margin-left: auto; }
  .ui-mcal__chip-time, .ui-mcal__event .ui-mcal__faces { display: none; }
}
@container ui-mcal (max-width: 479px) {
  .ui-mcal { --ui-mcal-gutter: 44px; }
  .ui-mcal__view { padding: 0 8px; }
  .ui-mcal__dow { display: none; }
  .ui-mcal__chip-title { display: none; }
  .ui-mcal__chip { justify-content: center; padding: 0; }
}
/* Under a finger the header's buttons grow */
@media (pointer: coarse) {
  .ui-mcal__today, .ui-mcal__step { height: 44px; }
  .ui-mcal__step { width: 44px; }
  .ui-mcal__view { height: 44px; font-size: 13px; }
}

@media (prefers-reduced-motion: reduce) {
  .ui-mcal *, .ui-mcal, .ui-mcal *::before, .ui-mcal *::after { animation: none !important; transition: none !important; }
}

/* Dark mode: follows a .dark class or data-theme="dark" on any ancestor, e.g. <html> */
:where(.dark, [data-theme="dark"]) .ui-mcal :is(.ui-mcal__event-title, .ui-mcal__chip[data-solid]) { color: color-mix(in srgb, var(--c) 30%, var(--ui-mcal-ink)) !important; }
:where(.dark, [data-theme="dark"]) .ui-mcal__join { box-shadow: 0 0 0 0.5px var(--ui-mcal-box); }
`;
