/** The Calendar page: the routines' runs and coming slots and the scheduled sends on affectui's MeetingCalendar, and the sessions waiting on CI. */
import { useMemo, useState } from "react";
import { addDays, localDay } from "../../../src/shared/days";
import type { Routine } from "../../../src/routines";
import type { ScheduledSend } from "../../../src/shared/scheduled";
import { awaitsCi, hashForSession } from "../../../src/shared/sessions";
import { activityControl } from "../../activity";
import { folderName, plural, sessionLabel, type KnownSessions } from "../../labels";
import { hashForPage, hashForRoutines, hashForScheduled } from "../../routing";
import { runSession, runWords, schedulesWords } from "../../routines-model";
import { useMinute } from "../../use-minute";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle } from "@/components/ui/popover";
import { PageFrame } from "../list-page";
import type { CoreData } from "../module-views";
import { type CalendarView, type Meeting, MeetingCalendar, type MeetingTone } from "./meeting-calendar/meeting-calendar";
import { addDays as addDate, monthGrid, rangeOf, startOfWeek } from "./meeting-calendar/meeting-calendar-math";
import type { CalendarRoute } from "./module";
import { type CalendarItem, calendarWeek, weekOf } from "./week";

export const calendarHash = (route: CalendarRoute): string => hashForPage({ kind: "calendar", ...route });

const MINUTE = 60_000;
const ITEM_LENGTH = 15 * MINUTE;

const firstLine = (text: string): string => text.split("\n").find(line => line.trim())?.trim() ?? "";

/** A page an event's popover opens. */
interface EventLink {
	label: string;
	href: string;
}

interface CalendarEvent extends Meeting {
	/** One link for a run, slot, or send; one per routine on merged routines. */
	links: EventLink[];
	/** Routines that share a minute: their links weigh the same, none comes first. */
	merged?: true;
}

function sendEvent(send: ScheduledSend, at: number, sessions: KnownSessions): CalendarEvent {
	const { target, state } = send;
	const status = state.phase === "failed" ? `Failed: ${state.error}` : state.phase === "sending" ? "Sending…" : send.calm ? "Once this computer is calm and plugged in" : null;
	const base = { id: `send:${send.id}`, start: new Date(at), end: new Date(at + ITEM_LENGTH), tone: (state.phase === "failed" ? "orange" : "purple") as MeetingTone };
	switch (target.kind) {
		case "message":
			return { ...base, title: `Message to ${sessionLabel(target.sessionId, sessions).name}`, location: status ?? firstLine(target.text), links: [{ label: "Open session", href: hashForSession(target.sessionId) }] };
		case "start":
			return { ...base, title: `New session in ${folderName(target.request.cwd) ?? target.request.cwd}`, location: status ?? firstLine(target.request.prompt), links: [{ label: "Open scheduled send", href: hashForScheduled(send.id) }] };
		case "continue":
			return {
				...base,
				title: `Continue ${sessionLabel(target.sessionId, sessions).name}`,
				location: status ?? (send.reset ? `After the ${send.reset} reset` : target.cause === "usage-limit" ? `After the ${target.provider} limit` : `After a ${target.provider} fault`),
				links: [{ label: "Open session", href: hashForSession(target.sessionId) }],
			};
	}
}

const routineLink = (routine: Routine, label = "Open routine"): EventLink => ({ label, href: hashForRoutines(routine.workspace, { kind: "open", id: routine.id }) });

function toEvent(item: CalendarItem, sessions: KnownSessions): CalendarEvent {
	switch (item.kind) {
		case "run": {
			const session = runSession(item.run);
			return {
				id: `run:${item.routine.id}:${item.at}`,
				title: item.routine.name,
				start: new Date(item.at),
				end: new Date(item.at + ITEM_LENGTH),
				tone: "green",
				location: runWords(item.run),
				links: session ? [{ label: "Open session", href: hashForSession(session) }, routineLink(item.routine)] : [routineLink(item.routine)],
			};
		}
		case "slot":
			return {
				id: `slot:${item.routine.id}:${item.at}`,
				title: item.count > 1 ? `${item.routine.name} (${plural(item.count, "run", "runs")})` : item.routine.name,
				start: new Date(item.at),
				end: new Date(Math.max(item.last, item.at) + ITEM_LENGTH),
				tone: "blue",
				location: schedulesWords(item.routine),
				links: [routineLink(item.routine)],
			};
		case "send":
			return sendEvent(item.send, item.at, sessions);
	}
}

type RoutineItem = Exclude<CalendarItem, { kind: "send" }>;

/** One day's events, with the runs or slots of routines that share a minute merged into one event so they don't split the column. */
function sameMinuteEvents(items: readonly CalendarItem[], sessions: KnownSessions): CalendarEvent[] {
	const groups = new Map<string, CalendarItem[]>();
	for (const item of items) {
		const key = item.kind === "send" ? `send:${item.send.id}` : `${item.kind}:${item.at}`;
		const group = groups.get(key);
		if (group) group.push(item);
		else groups.set(key, [item]);
	}
	return [...groups.values()].map(group => {
		const first = toEvent(group[0]!, sessions);
		if (group.length === 1) return first;
		const routines = (group as RoutineItem[]).map(item => item.routine);
		return {
			...first,
			id: `${first.id}+${group.length}`,
			title: plural(group.length, "routine", "routines"),
			location: routines.map(routine => routine.name).join(", "),
			links: routines.map(routine => routineLink(routine, routine.name)),
			merged: true,
		};
	});
}

/** Every event in the weeks the view shows, for month and year too. */
function eventsIn(view: CalendarView, focus: Date, core: CoreData, now: number): CalendarEvent[] {
	const grid = monthGrid(focus);
	const range = view === "month" ? { start: grid[0]!, end: addDate(grid.at(-1)!, 1) } : rangeOf(view, focus);
	const events: CalendarEvent[] = [];
	for (let monday = localDay(startOfWeek(range.start).getTime()); new Date(`${monday}T00:00`) < range.end; monday = addDays(monday, 7)) {
		for (const { items } of calendarWeek(monday, core.routines, core.scheduled, now)) events.push(...sameMinuteEvents(items, core.sessions));
	}
	return events;
}

export function CalendarPage({ route, core }: { route: CalendarRoute; core: CoreData }) {
	const now = useMinute();
	const [view, setView] = useState<CalendarView>("week");
	const [focus, setFocus] = useState(() => (route.week ? new Date(`${route.week}T12:00`) : new Date(now)));
	const events = useMemo(() => eventsIn(view, focus, core, now), [view, focus, core, now]);
	const waitingOnCi = core.sessions.hosts.filter(awaitsCi);
	const changeDate = (date: Date) => {
		setFocus(date);
		const week = weekOf(date.getTime());
		history.replaceState(null, "", calendarHash({ week: week === weekOf(now) ? null : week }));
	};
	const [picked, setPicked] = useState<{ event: CalendarEvent; anchor: HTMLElement } | null>(null);
	const pick = (meeting: Meeting, anchor: HTMLElement) => {
		const event = events.find(candidate => candidate.id === meeting.id);
		setPicked(event ? { event, anchor } : null);
	};
	const time = new Intl.DateTimeFormat(navigator.language, { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });
	return (
		<PageFrame title="Calendar" meta="Routine runs and scheduled sends">
			<div className="flex flex-col gap-4 p-4">
				{waitingOnCi.length > 0 && (
					<section aria-label="Waiting on CI" className="flex flex-col gap-1.5">
						<h3 className="text-xs font-medium text-muted-foreground">Waiting on CI, no set time</h3>
						<ul className="flex flex-wrap gap-1.5">
							{waitingOnCi.map(host => (
								<li key={host.sessionId}>
									<a {...activityControl("calendar.item.open")} href={hashForSession(host.sessionId)} className="flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
										<span className="size-1.5 rounded-full bg-warning" />
										<span className="max-w-64 truncate">{sessionLabel(host.sessionId, core.sessions).name}</span>
										{host.scheduledCheck?.kind === "pull-request" && <span className="text-muted-foreground">{plural(host.scheduledCheck.prs.length, "pull request", "pull requests")}</span>}
									</a>
								</li>
							))}
						</ul>
					</section>
				)}
				<MeetingCalendar meetings={events} view={view} onViewChange={setView} date={focus} onDateChange={changeDate} now={new Date(now)} weekStartsOn={1} locale={navigator.language} height={640} onSelect={pick} />
				<Popover open={picked !== null} onOpenChange={next => !next && setPicked(null)}>
					{picked && (
						<PopoverContent anchor={picked.anchor} side="right" align="start" sideOffset={8} className="flex flex-col gap-3">
							<PopoverHeader>
								<PopoverTitle>{picked.event.title}</PopoverTitle>
								<p className="text-xs text-muted-foreground tabular-nums">{time.format(picked.event.start)}</p>
								{picked.event.location && <PopoverDescription>{picked.event.location}</PopoverDescription>}
							</PopoverHeader>
							<div className="flex flex-wrap gap-1.5">
								{picked.event.links.map((link, index) => (
									<Button key={link.href} {...activityControl("calendar.item.open")} variant={index === 0 && !picked.event.merged ? "primary" : "secondary"} size="compact" render={<a href={link.href} onClick={() => setPicked(null)} />}>
										{link.label}
									</Button>
								))}
							</div>
						</PopoverContent>
					)}
				</Popover>
			</div>
		</PageFrame>
	);
}
