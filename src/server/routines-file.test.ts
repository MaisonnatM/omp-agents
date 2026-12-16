import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { flushJsonFiles } from "../fs";
import type { TriggerEvent } from "../routines";
import { RoutinesFile } from "./routines-file";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A fresh `routines.json` path whose directory exists. */
function routinesPath(): string {
	const dir = mkdtempSync(join(tmpdir(), "omp-agents-routines-"));
	dirs.push(dir);
	mkdirSync(join(dir, "omp-agents"));
	return join(dir, "omp-agents", "routines.json");
}

const routinesAt = (path: string): RoutinesFile => new RoutinesFile(path);

test("a run from before `outcome` reads its command result, and a malformed or missing one as still sending, and the routine stays", () => {
	const path = routinesPath();
	const routine = {
		id: "r1",
		name: "Prune",
		workspace: "/work",
		schedule: { kind: "every", minutes: 60 },
		task: { kind: "command", command: "git worktree prune" },
		enabled: true,
		createdAt: 1,
		done: {},
		runs: [
			{ at: 4, queued: false, started: [], errors: [], command: { phase: "exited", code: 0, output: "ok\n", startedAt: 4, endedAt: 5 } },
			{ at: 3, queued: false, started: [], errors: [], command: { phase: "running", startedAt: 3 } },
			{ at: 2, queued: false, started: [], errors: [], command: { phase: "exited", code: "0", output: "ok\n", startedAt: 2, endedAt: 3 } },
			{ at: 1, queued: false, started: [], errors: [] },
		],
	};
	writeFileSync(path, JSON.stringify({ routines: [routine] }));
	expect(routinesAt(path).value[0]?.runs.map(run => run.outcome)).toEqual([
		{ kind: "command", run: { phase: "exited", code: 0, output: "ok\n", startedAt: 4, endedAt: 5 } },
		{ kind: "command", run: { phase: "running", startedAt: 3 } },
		{ kind: "sending" },
		{ kind: "sending" },
	]);
});

test("an older file reads one schedule as a list and a run's queue as an outcome, and drops a run that went into a session", () => {
	const path = routinesPath();
	const command = {
		id: "r1",
		name: "Prune",
		workspace: "/work",
		schedule: { kind: "every" as const, minutes: 60 },
		task: { kind: "command" as const, command: "git worktree prune" },
		enabled: true,
		createdAt: 1,
		done: {},
		runs: [
			{ at: 4, queue: ["single"], started: [], errors: [], command: null },
			{ at: 3, queue: [], started: [{ label: "Notes", instanceId: "i1", sessionId: "s1" }], errors: [], command: null },
			{ at: 2, outcome: { kind: "sent", sessionId: "s2" }, errors: [], triggeredBy: [] },
			{ at: 1, queue: [], started: [], errors: [], command: null },
		],
	};
	writeFileSync(path, JSON.stringify({ routines: [command] }));
	const file = routinesAt(path);
	const { schedule, done: _done, runs: _runs, ...kept } = command;
	expect(file.value).toEqual([
		{
			...kept,
			// Before routines expired, every routine stayed.
			expiresAt: null,
			schedules: [schedule],
			triggers: [],
			machine: null,
			// Before triggers, the schedules counted from the newest run.
			scheduledAt: 4,
			runs: [
				{ at: 4, outcome: { kind: "queued" }, errors: [], triggeredBy: [] },
				{ at: 1, outcome: { kind: "sending" }, errors: [], triggeredBy: [] },
			],
		},
	]);
	expect(existsSync(`${path}.invalid`)).toBe(false);

	file.apply({ op: "enable", id: "r1", enabled: false }, 2);
	flushJsonFiles();
	const saved = JSON.parse(readFileSync(path, "utf8")) as { routines: { task: { kind: string }; schedules?: unknown; schedule?: unknown }[] };
	expect(saved.routines.map(routine => routine.task.kind)).toEqual(["command"]);
	expect(saved.routines[0]?.schedules).toEqual([{ kind: "every", minutes: 60 }]);
	expect(saved.routines[0]?.schedule).toBeUndefined();
});

test("a routine loads without its triggers, and its runs without the events, of kinds routines no longer watch, and one that ran only on those is dropped", () => {
	const path = routinesPath();
	const base = { workspace: "/work", schedules: [], task: { kind: "prompt", prompt: "Sum it up." }, enabled: true, createdAt: 1, scheduledAt: null };
	const slack: TriggerEvent = { kind: "slack", title: "Ana mentioned you in #eng", detail: "", url: null };
	const retired = { kind: "event", title: "Standup starts at 09:00", detail: "", url: null };
	const routines = [
		{ ...base, id: "r1", name: "Digest", triggers: [{ kind: "event" }, { kind: "slack" }], runs: [{ at: 2, outcome: { kind: "pending", queued: true }, errors: [], triggeredBy: [retired, slack] }] },
		{ ...base, id: "r2", name: "Reminders", triggers: [{ kind: "event" }], runs: [] },
	];
	writeFileSync(path, JSON.stringify({ routines }));
	const file = routinesAt(path);
	expect(file.value.map(({ id, triggers, runs }) => ({ id, triggers, triggeredBy: runs.map(run => run.triggeredBy) }))).toEqual([{ id: "r1", triggers: [{ kind: "slack" }], triggeredBy: [[slack]] }]);
	expect(existsSync(`${path}.invalid`)).toBe(false);
});

test("a triggered run keeps the schedules' clock, which a scheduled run moves, and both survive a reload", () => {
	const path = routinesPath();
	const file = routinesAt(path);
	file.apply({ op: "save", routine: { id: "r1", workspace: "/work", name: "Triage", schedules: [{ kind: "every", minutes: 60 }], triggers: [{ kind: "slack" }], task: { kind: "prompt", prompt: "Hi." }, enabled: true, expiresAt: null } }, 1);
	const dm: TriggerEvent = { kind: "slack", title: "Bo wrote to you", detail: "Lunch?", url: null };
	file.claim("r1", 10, []);
	file.claim("r1", 20, [dm]);
	expect(file.value[0]).toMatchObject({ scheduledAt: 10, runs: [{ at: 20, triggeredBy: [dm] }, { at: 10, triggeredBy: [] }] });
	file.flush();
	expect(routinesAt(path).value).toEqual(file.value);
});

test("a queued, sending, or failed run saves in the shape older servers read, a started one names its session, and each reads back the same", () => {
	const path = routinesPath();
	const file = routinesAt(path);
	file.apply({ op: "save", routine: { id: "r1", workspace: "/work", name: "Notes", schedules: [{ kind: "every", minutes: 60 }], triggers: [], task: { kind: "prompt", prompt: "Hi." }, enabled: true, expiresAt: null } }, 1);
	for (const at of [10, 20, 30, 40]) file.claim("r1", at, []);
	file.sending("r1", 30);
	file.sending("r1", 20);
	file.sending("r1", 10);
	file.failed("r1", 20, "The Workspace is gone.");
	file.started("r1", 10, "s7");
	file.usage("r1", 10, { tokens: 1200, cost: 0.03 });
	expect(file.value[0]?.runs.map(run => run.outcome)).toEqual([{ kind: "queued" }, { kind: "sending" }, { kind: "failed" }, { kind: "started", sessionId: "s7" }]);
	file.flush();
	const saved = JSON.parse(readFileSync(path, "utf8")) as { routines: { runs: { outcome: unknown }[] }[] };
	expect(saved.routines[0]?.runs.map(run => run.outcome)).toEqual([
		{ kind: "pending", queued: true },
		{ kind: "pending", queued: false },
		{ kind: "pending", queued: false },
		{ kind: "started", sessionId: "s7" },
	]);
	expect(routinesAt(path).value).toEqual(file.value);
});

test("a run an older server posted to the Board reads back as started, with no session", () => {
	const path = routinesPath();
	const routine = { id: "r1", workspace: "/work", name: "Notes", schedules: [{ kind: "every", minutes: 60 }], triggers: [], task: { kind: "prompt", prompt: "Hi." }, enabled: true, machine: null, createdAt: 1, scheduledAt: null };
	const run = { phase: "exited", code: 0, output: "", startedAt: 10, endedAt: 11 } as const;
	const runs = [
		{ at: 20, outcome: { kind: "posted", task: 7 }, errors: [], triggeredBy: [] },
		{ at: 10, outcome: { kind: "command", run, task: 6 }, errors: [], triggeredBy: [] },
	];
	writeFileSync(path, JSON.stringify({ routines: [{ ...routine, runs }] }));
	expect(routinesAt(path).value[0]?.runs.map(each => each.outcome)).toEqual([{ kind: "started" }, { kind: "command", run }]);
});

test("a file that is not a list of routines moves aside", () => {
	const path = routinesPath();
	writeFileSync(path, JSON.stringify({ routines: [{ id: "r1", workspace: "/work/webapp" }] }));
	expect(routinesAt(path).value).toEqual([]);
	expect(existsSync(path)).toBe(false);
	expect(existsSync(`${path}.invalid`)).toBe(true);
});
