/** The Calendar page: one week of the routines' runs and coming slots and the scheduled sends, and the sessions waiting on CI. */
import { IconArrowRotateClockwise, IconBubbleText, IconChevronLeftSmall, IconChevronRightSmall, IconPlusSmall } from "central-icons";
import { Fragment, useMemo } from "react";
import type { IconComponent } from "@/lib/icon-context";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { addDays, localDay } from "../../../src/shared/days";
import type { ScheduledSend } from "../../../src/shared/scheduled";
import { awaitsCi, hashForSession } from "../../../src/shared/sessions";
import { activityControl } from "../../activity";
import { DAY_FORMAT, folderName, plural, sessionLabel, type KnownSessions } from "../../labels";
import { hashForPage, hashForRoutines, hashForScheduled } from "../../routing";
import { runSession, runWords, schedulesWords, timeWords } from "../../routines-model";
import { useMinute } from "../../use-minute";
import { PageFrame } from "../list-page";
import type { CoreData } from "../module-views";
import { RoutineFace } from "../routines/routine-face";
import { RunDot } from "../routines/routine-marks";
import type { CalendarRoute } from "./module";
import { type CalendarItem, calendarWeek, weekOf } from "./week";

const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: "short" });

export const calendarHash = (route: CalendarRoute): string => hashForPage({ kind: "calendar", ...route });

const clock = (at: number): string => {
	const date = new Date(at);
	return timeWords({ hour: date.getHours(), minute: date.getMinutes() });
};

const firstLine = (text: string): string => text.split("\n").find(line => line.trim())?.trim() ?? "";

/** What a row of the week shows: its mark, title, detail, link, and whether it failed. */
interface ItemFace {
	mark: React.ReactNode;
	title: string;
	detail: string;
	href: string;
	failed: boolean;
}

const SEND_ICON: Record<ScheduledSend["target"]["kind"], IconComponent> = { message: IconBubbleText, start: IconPlusSmall, continue: IconArrowRotateClockwise };

function sendFace(send: ScheduledSend, sessions: KnownSessions): ItemFace {
	const { target, state } = send;
	const Icon = SEND_ICON[target.kind];
	const mark = <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />;
	const status = state.phase === "failed" ? `Failed: ${state.error}` : state.phase === "sending" ? "Sending…" : null;
	const after = send.reset ? `After the ${send.reset} reset` : null;
	switch (target.kind) {
		case "message":
			return { mark, title: `Message to ${sessionLabel(target.sessionId, sessions).name}`, detail: status ?? firstLine(target.text), href: hashForSession(target.sessionId), failed: state.phase === "failed" };
		case "start":
			return { mark, title: `New session in ${folderName(target.request.cwd) ?? target.request.cwd}`, detail: status ?? firstLine(target.request.prompt), href: hashForScheduled(send.id), failed: state.phase === "failed" };
		case "continue":
			return {
				mark,
				title: `Continue ${sessionLabel(target.sessionId, sessions).name}`,
				detail: status ?? after ?? (target.cause === "usage-limit" ? `After the ${target.provider} limit` : `After a ${target.provider} fault`),
				href: hashForSession(target.sessionId),
				failed: state.phase === "failed",
			};
	}
}

function itemFace(item: CalendarItem, sessions: KnownSessions): ItemFace {
	switch (item.kind) {
		case "run": {
			const session = runSession(item.run);
			return {
				mark: <RoutineFace id={item.routine.id} className="size-4" />,
				title: item.routine.name,
				detail: runWords(item.run),
				href: session ? hashForSession(session) : hashForRoutines(item.routine.workspace, { kind: "open", id: item.routine.id }),
				failed: false,
			};
		}
		case "slot":
			return {
				mark: <RoutineFace id={item.routine.id} className="size-4 opacity-60" />,
				title: item.routine.name,
				detail: item.count > 1 ? `${plural(item.count, "run", "runs")}, ${schedulesWords(item.routine).toLowerCase()}` : schedulesWords(item.routine),
				href: hashForRoutines(item.routine.workspace, { kind: "open", id: item.routine.id }),
				failed: false,
			};
		case "send":
			return sendFace(item.send, sessions);
	}
}

function ItemRow({ item, sessions, now }: { item: CalendarItem; sessions: KnownSessions; now: number }) {
	const face = itemFace(item, sessions);
	const time = item.kind === "slot" && item.count > 1 ? `${clock(item.at)}–${clock(item.last)}` : clock(item.at);
	return (
		<li>
			<a
				{...activityControl("calendar.item.open")}
				href={face.href}
				className={cn(
					"flex gap-2 rounded-md px-2 py-1.5 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
					item.kind === "slot" && "border border-dashed border-border",
					item.at < now && item.kind !== "send" && "opacity-70",
				)}
			>
				<span className="mt-0.5 flex shrink-0 flex-col items-center gap-1">
					{face.mark}
					{item.kind === "run" && <RunDot run={item.run} />}
				</span>
				<span className="min-w-0 flex-1">
					<span className="block text-xs text-muted-foreground tabular-nums">{time}</span>
					<span className="block truncate font-medium">{face.title}</span>
					<span className={cn("block truncate text-xs", face.failed ? "text-destructive-foreground" : "text-muted-foreground")}>{face.detail}</span>
				</span>
			</a>
		</li>
	);
}

function NowLine() {
	return (
		<li aria-label="Now" className="flex items-center gap-1.5 px-2 text-[11px] font-medium text-destructive-foreground">
			<span className="size-1.5 rounded-full bg-destructive" />
			<span className="h-px flex-1 bg-destructive/60" />
		</li>
	);
}

function DayColumn({ day, items, today, sessions, now }: { day: string; items: CalendarItem[]; today: string; sessions: KnownSessions; now: number }) {
	const date = new Date(`${day}T12:00`);
	const isToday = day === today;
	const nowAt = isToday ? items.findIndex(item => item.at > now) : -1;
	return (
		<section aria-label={`${WEEKDAY.format(date)} ${DAY_FORMAT.format(date)}`} className={cn("flex min-w-0 flex-col gap-1 rounded-lg border p-2", isToday ? "border-primary/40 bg-accent/40" : "border-border", day < today && "bg-muted/30")}>
			<h3 className="flex items-baseline gap-1.5 px-2 pt-0.5 pb-1 text-sm">
				<span className={cn("font-medium", isToday && "text-primary")}>{WEEKDAY.format(date)}</span>
				<span className="text-muted-foreground tabular-nums">{date.getDate()}</span>
			</h3>
			{items.length === 0 ? (
				<p className="px-2 pb-1 text-xs text-muted-foreground">Nothing</p>
			) : (
				<ul className="flex flex-col gap-1">
					{items.map((item, index) => (
						<Fragment key={`${item.kind}:${item.kind === "send" ? item.send.id : item.routine.id}:${item.at}`}>
							{index === nowAt && <NowLine />}
							<ItemRow item={item} sessions={sessions} now={now} />
						</Fragment>
					))}
					{isToday && nowAt === -1 && <NowLine />}
				</ul>
			)}
		</section>
	);
}

export function CalendarPage({ route, core }: { route: CalendarRoute; core: CoreData }) {
	const now = useMinute();
	const thisWeek = weekOf(now);
	const monday = route.week ?? thisWeek;
	const days = useMemo(() => calendarWeek(monday, core.routines, core.scheduled, now), [monday, core.routines, core.scheduled, now]);
	const waitingOnCi = core.sessions.hosts.filter(awaitsCi);
	const first = new Date(`${monday}T12:00`);
	const last = new Date(`${addDays(monday, 6)}T12:00`);
	const empty = days.every(day => day.items.length === 0);
	const actions = (
		<>
			<Button variant="ghost" size="compact" aria-label="Previous week" leadingIcon={IconChevronLeftSmall} render={<a {...activityControl("calendar.week.previous")} href={calendarHash({ week: addDays(monday, -7) })} />} />
			<Button variant="ghost" size="compact" disabled={monday === thisWeek} render={<a {...activityControl("calendar.week.today")} href={calendarHash({ week: null })} />}>
				This week
			</Button>
			<Button variant="ghost" size="compact" aria-label="Next week" leadingIcon={IconChevronRightSmall} render={<a {...activityControl("calendar.week.next")} href={calendarHash({ week: addDays(monday, 7) })} />} />
		</>
	);
	return (
		<PageFrame title={`${DAY_FORMAT.format(first)} – ${DAY_FORMAT.format(last)}, ${last.getFullYear()}`} meta="Routine runs and scheduled sends" actions={actions}>
			<div className="@container flex flex-col gap-4 p-4">
				{waitingOnCi.length > 0 && (
					<section aria-label="Waiting on CI" className="flex flex-col gap-1.5">
						<h3 className="text-xs font-medium text-muted-foreground">Waiting on CI, no set time</h3>
						<ul className="flex flex-wrap gap-1.5">
							{waitingOnCi.map(host => (
								<li key={host.sessionId}>
									<a {...activityControl("calendar.item.open")} href={hashForSession(host.sessionId)} className="flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring outline-none">
										<span className="size-1.5 rounded-full bg-warning" />
										<span className="max-w-64 truncate">{sessionLabel(host.sessionId, core.sessions).name}</span>
										{host.scheduledCheck?.kind === "pull-request" && <span className="text-muted-foreground">{plural(host.scheduledCheck.prs.length, "pull request", "pull requests")}</span>}
									</a>
								</li>
							))}
						</ul>
					</section>
				)}
				<div className="grid grid-cols-1 gap-2 @4xl:grid-cols-7">
					{days.map(({ day, items }) => (
						<DayColumn key={day} day={day} items={items} today={localDay(now)} sessions={core.sessions} now={now} />
					))}
				</div>
				{empty && <p className="text-center text-sm text-muted-foreground">No routine runs or scheduled sends this week.</p>}
			</div>
		</PageFrame>
	);
}
