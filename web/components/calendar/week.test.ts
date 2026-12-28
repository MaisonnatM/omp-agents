import { afterAll, expect, test } from "bun:test";
import type { Routine, Schedule } from "../../../src/routines";
import type { ScheduledSend } from "../../../src/shared/scheduled";
import { type CalendarDay, calendarWeek, weekOf } from "./week";

const savedTz = process.env.TZ;
process.env.TZ = "Europe/Paris";
afterAll(() => {
	if (savedTz === undefined) delete process.env.TZ;
	else process.env.TZ = savedTz;
});

const at = (iso: string): number => Date.parse(iso);
const weekdays: Schedule = { kind: "weekly", days: [1, 2, 3, 4, 5], time: { hour: 9, minute: 0 } };
const now = at("2026-12-16T12:00:00+01:00");

const routine = (fields: Partial<Routine>): Routine => ({
	id: "r1",
	expiresAt: null,
	workspace: "/work/webapp",
	name: "Notes",
	schedules: [weekdays],
	triggers: [],
	task: { kind: "prompt", prompt: "Summarize yesterday's commits." },
	enabled: true,
	machine: null,
	createdAt: at("2026-10-01T08:00:00+02:00"),
	scheduledAt: at("2026-12-16T09:00:00+01:00"),
	runs: [],
	...fields,
});

const send = (id: string, iso: string): ScheduledSend => ({
	id,
	at: at(iso),
	reset: null,
	target: { kind: "message", sessionId: "s1", text: "Check CI" },
	createdAt: now,
	state: { phase: "waiting" },
});

const summary = (days: CalendarDay[]) =>
	Object.fromEntries(days.map(({ day, items }) => [day, items.map(item => (item.kind === "slot" ? `slot ${new Date(item.at).getHours()}h ×${item.count}` : `${item.kind} ${new Date(item.at).getHours()}h`))]));

test("weekOf gives the Monday of the week, Sunday included", () => {
	expect(weekOf(now)).toBe("2026-12-14");
	expect(weekOf(at("2026-12-20T23:30:00+01:00"))).toBe("2026-12-14");
	expect(weekOf(at("2026-12-21T00:30:00+01:00"))).toBe("2026-12-21");
});

test("a week holds the kept runs, the coming slots from now on, and the sends, each on its local day in time order", () => {
	const notes = routine({ runs: [{ at: at("2026-12-14T09:00:00+01:00"), outcome: { kind: "started", sessionId: "s9" }, errors: [], triggeredBy: [] }] });
	const days = calendarWeek("2026-12-14", [notes], [send("a", "2026-12-18T10:00:00+01:00"), send("next-week", "2026-12-21T10:00:00+01:00")], now);
	expect(summary(days)).toEqual({
		"2026-12-14": ["run 9h"],
		"2026-12-15": [],
		"2026-12-16": [],
		"2026-12-17": ["slot 9h ×1"],
		"2026-12-18": ["slot 9h ×1", "send 10h"],
		"2026-12-19": [],
		"2026-12-20": [],
	});
});

test("an hourly routine folds each day's slots into one item, and a slot already due shows at now", () => {
	const hourly = routine({ schedules: [{ kind: "every", minutes: 60 }], scheduledAt: at("2026-12-16T09:00:00+01:00") });
	const days = calendarWeek("2026-12-14", [hourly], [], now);
	expect(days[2]!.items).toEqual([{ kind: "slot", at: now, last: at("2026-12-16T23:00:00+01:00"), count: 12, routine: hourly }]);
	expect(days[6]!.items).toEqual([{ kind: "slot", at: at("2026-12-20T00:00:00+01:00"), last: at("2026-12-20T23:00:00+01:00"), count: 24, routine: hourly }]);
});

test("a send that waits for a calm computer shows at now rather than when it was scheduled", () => {
	const calm = { ...send("calm", "2026-12-14T09:00:00+01:00"), calm: true as const };
	expect(calendarWeek("2026-12-14", [], [calm], now).flatMap(day => day.items)).toEqual([{ kind: "send", at: now, send: calm }]);
});

test("a disabled routine, one on another computer, and a past week show runs but no slots", () => {
	const ran = { at: at("2026-12-15T09:00:00+01:00"), outcome: { kind: "failed" } as const, errors: ["boom"], triggeredBy: [] };
	const off = routine({ id: "off", enabled: false, runs: [ran] });
	const elsewhere = routine({ id: "elsewhere", machine: { id: "m2", name: "Studio" } as Routine["machine"] });
	const items = calendarWeek("2026-12-14", [off, elsewhere], [], now).flatMap(day => day.items);
	expect(items.map(item => (item.kind === "send" ? item.send.id : `${item.kind} ${item.routine.id}`))).toEqual(["run off"]);
	expect(calendarWeek("2026-12-07", [routine({})], [], now).flatMap(day => day.items)).toEqual([]);
});
