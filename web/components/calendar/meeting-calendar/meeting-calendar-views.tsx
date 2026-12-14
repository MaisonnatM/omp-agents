/**
 * Meeting Calendar views – the hour grid for day and week, the month, the year and the day's side panel.
 * MeetingCalendar picks one and owns the state; these only draw what they're given.
 */

import { useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from "react";

import type { Meeting, MeetingPerson, MeetingTone } from "./meeting-calendar";
import {
  busyMinutes,
  countByDay,
  dayKey,
  durationLabel,
  eventsOn,
  layoutDay,
  minutesOf,
  monthGrid,
  peopleLabel,
  sameDay,
  statusOf,
  untilLabel,
  weekOf,
  type WeekStart,
} from "./meeting-calendar-math";
import { plural } from "./plural";

const TONES: MeetingTone[] = ["blue", "purple", "green", "orange", "pink", "teal"];
/** One hour's height in the day and week grid */
export const HOUR = 48;
const PX = HOUR / 60;

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const toneVar = (m: Meeting) => ({ "--c": `var(--ui-mcal-${m.tone ?? TONES[hash(m.id) % TONES.length]})` }) as CSSProperties;

export type FormatName = "time" | "hour" | "weekday" | "weekdayLong" | "narrow" | "dayMonth" | "month" | "monthShort" | "monthYear" | "full";
export type Formats = Record<FormatName, Intl.DateTimeFormat>;

const timeRange = (m: Meeting, fmt: Formats) => `${fmt.time.format(m.start)} – ${fmt.time.format(m.end)}`;

/* ---------- Day and week ---------- */

type TimeGridProps = {
  days: Date[];
  meetings: Meeting[];
  now: Date | null;
  date: Date;
  picked: string | null;
  fmt: Formats;
  height: number;
  scrollTo: number;
  reduced: boolean;
  onDay?: (day: Date) => void;
  onMeeting: (m: Meeting, anchor: HTMLElement) => void;
  onJoin?: (m: Meeting) => void;
};

export function TimeGrid({ days, meetings, now, date, picked, fmt, height, scrollTo, reduced, onDay, onMeeting, onJoin }: TimeGridProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const todayCol = now ? days.findIndex((d) => sameDay(d, now)) : -1;
  const allDay = days.map((d) => eventsOn(meetings, d).filter((m) => m.allDay));
  const hasAllDay = allDay.some((list) => list.length > 0);
  const cols = { "--cols": days.length } as CSSProperties;

  // Open at now, or at the morning – once per view, not on every tick of the clock
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollTo });
  }, [days[0]!.getTime(), days.length]);

  return (
    <div className="ui-mcal__time">
      <div className="ui-mcal__days" style={cols} data-single={days.length === 1 || undefined}>
        <span className="ui-mcal__corner" />
        {days.map((d, i) => {
          const label = (
            <>
              <span className="ui-mcal__dow">{fmt.weekday.format(d)}</span>
              <span className="ui-mcal__num" data-today={i === todayCol || undefined}>
                {d.getDate()}
              </span>
            </>
          );
          return onDay ? (
            <button
              key={d.getTime()}
              type="button"
              className="ui-mcal__day"
              data-picked={sameDay(d, date) || undefined}
              aria-label={`Open ${fmt.full.format(d)}`}
              onClick={() => onDay(d)}
            >
              {label}
            </button>
          ) : (
            <span key={d.getTime()} className="ui-mcal__day">
              {label}
            </span>
          );
        })}
      </div>

      {hasAllDay && (
        <div className="ui-mcal__allday" style={cols}>
          <span className="ui-mcal__corner">All day</span>
          {allDay.map((list, i) => (
            <div key={i} className="ui-mcal__allday-col">
              {list.map((m) => (
                <button key={m.id} type="button" className="ui-mcal__chip" data-solid style={toneVar(m)} data-picked={picked === m.id || undefined} onClick={(e) => onMeeting(m, e.currentTarget)}>
                  {m.title}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}

      <div ref={scrollRef} className="ui-mcal__scroll" style={{ height }} tabIndex={0} aria-label="Hours">
        <div className="ui-mcal__hours" style={{ ...cols, height: 24 * HOUR }}>
          <div className="ui-mcal__gutter" aria-hidden="true">
            {Array.from({ length: 23 }, (_, h) => (
              <span key={h} className="ui-mcal__hour" style={{ top: (h + 1) * HOUR }} data-hidden={(now && todayCol >= 0 && Math.abs(minutesOf(now) - (h + 1) * 60) < 14) || undefined}>
                {fmt.hour.format(new Date(2000, 0, 1, h + 1))}
              </span>
            ))}
            {now && todayCol >= 0 && (
              <span className="ui-mcal__now-at" style={{ top: minutesOf(now) * PX }}>
                {fmt.time.format(now)}
              </span>
            )}
          </div>
          {days.map((d, col) => {
            const weekend = d.getDay() === 0 || d.getDay() === 6;
            return (
              <div key={d.getTime()} className="ui-mcal__col" data-weekend={(weekend && days.length > 1) || undefined}>
                {layoutDay(meetings, d).map((p, i) => {
                  const m = p.event;
                  const status = now ? statusOf(m, now) : "upcoming";
                  const minutes = p.bottom - p.top;
                  const size = minutes < 40 ? "s" : minutes < 70 ? "m" : "l";
                  return (
                    <div
                      key={m.id}
                      className="ui-mcal__event"
                      data-size={size}
                      data-status={status}
                      data-picked={picked === m.id || undefined}
                      style={{
                        ...toneVar(m),
                        "--i": Math.min(i, 12),
                        top: p.top * PX + 1,
                        height: minutes * PX - 2,
                        left: `calc(${(p.col / p.cols) * 100}% + 2px)`,
                        width: `calc(${100 / p.cols}% - ${p.col === p.cols - 1 ? 6 : 3}px)`,
                      } as CSSProperties}
                    >
                      <button type="button" className="ui-mcal__hit" aria-label={`${m.title}, ${fmt.weekdayLong.format(d)} ${timeRange(m, fmt)}`} onClick={(e) => onMeeting(m, e.currentTarget)}>
                        <span className="ui-mcal__event-title">{m.title}</span>
                        <span className="ui-mcal__event-time">{size === "s" ? fmt.time.format(m.start) : timeRange(m, fmt)}</span>
                      </button>
                      {size === "l" && m.people?.length ? <Faces people={m.people} max={3} /> : null}
                      {m.join && status !== "past" && size !== "s" && (
                        <a className="ui-mcal__event-join" href={m.join} target="_blank" rel="noreferrer" aria-label={`Join ${m.title}`} onClick={() => onJoin?.(m)}>
                          {videoIcon}
                        </a>
                      )}
                    </div>
                  );
                })}
                {now && todayCol >= 0 && (
                  <i
                    className="ui-mcal__now"
                    data-today={col === todayCol || undefined}
                    data-smooth={!reduced || undefined}
                    style={{ top: minutesOf(now) * PX }}
                    aria-hidden="true"
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ---------- Month ---------- */

type MonthGridProps = {
  days: Date[];
  month: number;
  meetings: Meeting[];
  now: Date | null;
  date: Date;
  picked: string | null;
  fmt: Formats;
  height: number;
  onDay: (day: Date) => void;
  onOpenDay: (day: Date) => void;
  onMeeting: (m: Meeting, anchor: HTMLElement) => void;
};

/** Chips a day cell shows before it folds the rest into "+N more" */
const MONTH_CHIPS = 3;

export function MonthGrid({ days, month, meetings, now, date, picked, fmt, height, onDay, onOpenDay, onMeeting }: MonthGridProps) {
  return (
    <div className="ui-mcal__month" style={{ height: height + 40 }}>
      <div className="ui-mcal__weekdays" aria-hidden="true">
        {days.slice(0, 7).map((d) => (
          <span key={d.getDay()}>{fmt.weekday.format(d)}</span>
        ))}
      </div>
      <div className="ui-mcal__cells">
        {days.map((d, i) => {
          const list = eventsOn(meetings, d);
          const shown = list.length > MONTH_CHIPS ? list.slice(0, MONTH_CHIPS - 1) : list;
          const today = now !== null && sameDay(d, now);
          return (
            <div
              key={d.getTime()}
              className="ui-mcal__cell"
              data-out={d.getMonth() !== month || undefined}
              data-picked={sameDay(d, date) || undefined}
              data-weekend={d.getDay() === 0 || d.getDay() === 6 || undefined}
              style={{ "--i": Math.floor(i / 7) } as CSSProperties}
              onClick={() => onDay(d)}
              onDoubleClick={() => onOpenDay(d)}
            >
              <button
                type="button"
                className="ui-mcal__cell-num"
                data-today={today || undefined}
                aria-current={today ? "date" : undefined}
                aria-label={`${fmt.full.format(d)}, ${plural(list.length, "event")}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onDay(d);
                }}
              >
                {d.getDate() === 1 ? `${fmt.monthShort.format(d)} 1` : d.getDate()}
              </button>
              {shown.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className="ui-mcal__chip"
                  data-solid={m.allDay || undefined}
                  data-past={(now && m.end <= now) || undefined}
                  data-picked={picked === m.id || undefined}
                  style={toneVar(m)}
                  onClick={(e) => {
                    e.stopPropagation();
                    onMeeting(m, e.currentTarget);
                  }}
                >
                  {!m.allDay && <i className="ui-mcal__chip-dot" aria-hidden="true" />}
                  <span className="ui-mcal__chip-title">{m.title}</span>
                  {!m.allDay && <span className="ui-mcal__chip-time">{fmt.time.format(m.start)}</span>}
                </button>
              ))}
              {shown.length < list.length && <span className="ui-mcal__more">+{list.length - shown.length} more</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- Year ---------- */

type YearGridProps = {
  year: number;
  weekStartsOn: WeekStart;
  meetings: Meeting[];
  now: Date | null;
  date: Date;
  fmt: Formats;
  height: number;
  onDay: (day: Date) => void;
  onMonth: (first: Date) => void;
};

export function YearGrid({ year, weekStartsOn, meetings, now, date, fmt, height, onDay, onMonth }: YearGridProps) {
  const counts = useMemo(() => countByDay(meetings), [meetings]);
  const weekdays = weekOf(new Date(year, 0, 1), weekStartsOn);
  return (
    <div className="ui-mcal__year" style={{ height: height + 40 }}>
      {Array.from({ length: 12 }, (_, month) => {
        const first = new Date(year, month, 1);
        return (
          <div key={month} className="ui-mcal__mini" style={{ "--i": month } as CSSProperties}>
            <button type="button" className="ui-mcal__mini-name" data-now={(now && now.getFullYear() === year && now.getMonth() === month) || undefined} onClick={() => onMonth(first)}>
              {fmt.month.format(first)}
            </button>
            <div className="ui-mcal__mini-grid">
              {weekdays.map((d) => (
                <span key={d.getDay()} className="ui-mcal__mini-dow" aria-hidden="true">
                  {fmt.narrow.format(d)}
                </span>
              ))}
              {monthGrid(first, weekStartsOn).map((d) => {
                if (d.getMonth() !== month) return <span key={d.getTime()} />;
                const count = counts.get(dayKey(d)) ?? 0;
                const today = now !== null && sameDay(d, now);
                return (
                  <button
                    key={d.getTime()}
                    type="button"
                    className="ui-mcal__mini-day"
                    data-heat={Math.min(count, 3) || undefined}
                    data-today={today || undefined}
                    data-picked={sameDay(d, date) || undefined}
                    aria-current={today ? "date" : undefined}
                    aria-label={`${fmt.full.format(d)}, ${plural(count, "meeting")}`}
                    onClick={() => onDay(d)}
                  >
                    {d.getDate()}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ---------- Side panel ---------- */

type DayPanelProps = {
  day: Date;
  meetings: Meeting[];
  now: Date | null;
  picked: string | null;
  fmt: Formats;
  onMeeting: (m: Meeting, anchor: HTMLElement) => void;
  onJoin?: (m: Meeting) => void;
};

export function DayPanel({ day, meetings, now, picked, fmt, onMeeting, onJoin }: DayPanelProps) {
  const list = eventsOn(meetings, day);
  const busy = busyMinutes(meetings, day);
  const next = now ? list.find((m) => !m.allDay && m.start > now) : undefined;
  const today = now !== null && sameDay(day, now);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (picked) listRef.current?.querySelector(`[data-id="${CSS.escape(picked)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [picked]);

  return (
    <aside className="ui-mcal__panel" aria-label={`Events on ${fmt.full.format(day)}`}>
      <div key={dayKey(day)} className="ui-mcal__panel-head">
        <span className="ui-mcal__panel-dow">{today ? "Today" : fmt.weekdayLong.format(day)}</span>
        <strong className="ui-mcal__panel-date">{fmt.dayMonth.format(day)}</strong>
        <span className="ui-mcal__panel-meta">
          {list.length ? (
            <>
              {plural(list.length, "event")}
              {busy > 0 && (
                <>
                  <span className="ui-mcal__sep" aria-hidden="true">
                    ·
                  </span>
                  {durationLabel(busy)}
                </>
              )}
            </>
          ) : (
            "Nothing planned"
          )}
        </span>
      </div>

      <ol key={dayKey(day)} ref={listRef} className="ui-mcal__agenda">
        {list.map((m, i) => {
          const status = now ? statusOf(m, now) : "upcoming";
          const total = m.end.getTime() - m.start.getTime();
          const done = now && status === "live" ? (now.getTime() - m.start.getTime()) / total : 0;
          const badge: ReactNode =
            m.allDay ? null : status === "live" ? (
              <span className="ui-mcal__badge" data-live>
                <i aria-hidden="true" />
                Now
              </span>
            ) : m === next && now ? (
              <span className="ui-mcal__badge" data-next>
                {untilLabel(now, m.start).replace(/^in/, "In")}
              </span>
            ) : status === "past" ? (
              <span className="ui-mcal__badge">Ended</span>
            ) : null;
          return (
            <li
              key={m.id}
              data-id={m.id}
              className="ui-mcal__item"
              data-status={status}
              data-picked={picked === m.id || undefined}
              style={{ ...toneVar(m), "--i": Math.min(i, 10) } as CSSProperties}
            >
              <div className="ui-mcal__item-top">
                <span className="ui-mcal__item-time">
                  {m.allDay ? "All day" : `${timeRange(m, fmt)}`}
                  {!m.allDay && <span className="ui-mcal__item-len">{durationLabel(total / 60_000)}</span>}
                </span>
                {badge}
              </div>
              <button type="button" className="ui-mcal__item-hit" onClick={(e) => onMeeting(m, e.currentTarget)}>
                {m.title}
              </button>
              {m.location && (
                <span className="ui-mcal__item-where">
                  {pinIcon}
                  {m.location}
                </span>
              )}
              {m.people?.length ? (
                <span className="ui-mcal__item-people">
                  <Faces people={m.people} max={4} />
                  <span className="ui-mcal__item-names">{peopleLabel(m.people.map((p) => p.name))}</span>
                </span>
              ) : null}
              {status === "live" && (
                <span className="ui-mcal__progress" aria-label={`${Math.round(done * 100)}% through`} role="img">
                  <i style={{ transform: `scaleX(${done})` }} />
                </span>
              )}
              {m.join && status !== "past" && (
                <a className="ui-mcal__join" data-live={status === "live" || undefined} href={m.join} target="_blank" rel="noreferrer" onClick={() => onJoin?.(m)}>
                  {videoIcon}
                  {m.via ? `Join on ${m.via}` : "Join"}
                </a>
              )}
            </li>
          );
        })}
      </ol>
      {today && !next && list.length > 0 && list.every((m) => now && m.end <= now) && <p className="ui-mcal__clear">That's it for today</p>}
    </aside>
  );
}

/* ---------- People ---------- */

function Faces({ people, max }: { people: MeetingPerson[]; max: number }) {
  const shown = people.length > max ? people.slice(0, max - 1) : people;
  return (
    <span className="ui-mcal__faces" aria-hidden="true">
      {shown.map((p) => (
        <span key={p.name} className="ui-mcal__face" style={{ "--f": `var(--ui-mcal-${TONES[hash(p.name) % TONES.length]})` } as CSSProperties}>
          {p.avatar ? (
            <img src={p.avatar} alt="" loading="lazy" />
          ) : (
            p.name
              .split(/\s+/)
              .slice(0, 2)
              .map((w) => w[0])
              .join("")
          )}
        </span>
      ))}
      {shown.length < people.length && <span className="ui-mcal__face" data-more>+{people.length - shown.length}</span>}
    </span>
  );
}

/* ---------- Icons ---------- */

const videoIcon = (
  <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="1.5" y="3.5" width="8" height="7" rx="1.75" />
    <path d="m9.5 6 3-1.75v5.5L9.5 8" />
  </svg>
);

const pinIcon = (
  <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 10.75s3.5-3.1 3.5-5.75a3.5 3.5 0 0 0-7 0C2.5 7.65 6 10.75 6 10.75Z" />
    <circle cx="6" cy="5" r="1.25" />
  </svg>
);

