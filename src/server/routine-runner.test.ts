import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ShellResult } from "../proc";
import type { RunTurn } from "../routine-health";
import { COMMAND_TIMEOUT_MS, type CommandRun, newHookToken, type RoutineLaunch, type RoutineTask, type Schedule, type Trigger, type TriggerEvent } from "../routines";
import { commandReport, RoutineRunner, runText } from "./routine-runner";
import { RoutinesFile } from "./routines-file";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const HOUR = 3_600_000;
const T0 = Date.parse("2026-10-05T08:00:00Z");
const WORKSPACE = "/work/webapp";
const summary = "Summarize yesterday's commits.";

function routinesPath(): string {
	const dir = mkdtempSync(join(tmpdir(), "omp-agents-routines-"));
	dirs.push(dir);
	return join(dir, "omp-agents", "routines.json");
}

/** A RoutinesFile at `path` that reads no Bots. */
const routinesAt = (path: string): RoutinesFile => new RoutinesFile(path);

const everyHour = { kind: "every" as const, minutes: 60 };

/** Adds hourly routine `id` of the webapp Workspace, which expires at `expiresAt` unless that is `null`. */
function save(file: RoutinesFile, id: string, task: RoutineTask, name = "Notes", expiresAt: number | null = null): void {
	file.apply({ op: "save", routine: { id, workspace: WORKSPACE, name, schedules: [everyHour], triggers: [], task, enabled: true, expiresAt } }, T0);
}

function fileWith(path: string, task: RoutineTask = { kind: "prompt", prompt: summary }): RoutinesFile {
	const file = routinesAt(path);
	save(file, "r1", task);
	return file;
}

/** A command the runner ran, which the test ends by hand. */
interface FakeExec {
	command: string;
	cwd: string;
	env: Record<string, string>;
	end: (result: ShellResult) => void;
	fail: (err: Error) => void;
}

/** A runner over `file` with a fake clock, commands, and session starts. */
function harness(file: RoutinesFile) {
	const fake = {
		now: T0 + HOUR,
		/** Whether the Mac is fully awake rather than in a dark wake. */
		awake: true,
		/** Why unattended work waits, while set. */
		holds: null as string | null,
		execs: [] as FakeExec[],
		/** Each session the runner started, in order; the nth is session `s<n>`. */
		starts: [] as { workspace: string; prompt: string; launch: RoutineLaunch | undefined; taskId: string }[],
		/** Why every session start fails, while set. */
		refuse: null as string | null,
		/** Why the next session starts fail, one each, before `refuse` decides. */
		refusals: [] as string[],
		turns: new Map<string, RunTurn>(),
		/** How many times the runner said the routines, or why their queued runs wait, changed. */
		changed: 0,
	};
	const runner = new RoutineRunner({
		file,
		now: () => fake.now,
		exec(command, cwd, env) {
			const { promise, resolve, reject } = Promise.withResolvers<ShellResult>();
			fake.execs.push({ command, cwd, env, end: resolve, fail: reject });
			return promise;
		},
		fullyAwake: async () => fake.awake,
		onChange: () => {
			fake.changed++;
		},
		async start(workspace, prompt, launch, taskId) {
			const refusal = fake.refusals.shift();
			if (refusal !== undefined) throw new Error(refusal);
			if (fake.refuse !== null) throw new Error(fake.refuse);
			fake.starts.push({ workspace, prompt, launch, taskId });
			return `s${fake.starts.length}`;
		},
		turnOf: sessionId => fake.turns.get(sessionId) ?? null,
		holdsUnattended: () => fake.holds,
	});
	/** The prompts of the sessions the runner started, in order. */
	const posted = (): string[] => fake.starts.map(start => start.prompt);
	return { runner, fake, posted };
}

const report = (run: Exclude<CommandRun, { phase: "running" }>, triggeredBy: TriggerEvent[] = [], prompt?: string): string => runText(prompt, triggeredBy, commandReport("git worktree prune", run));

/** Lets the runner see a command that the test just ended, and start a session on its report. */
function settled(): Promise<void> {
	const { promise, resolve } = Promise.withResolvers<void>();
	setImmediate(resolve);
	return promise;
}

describe("RoutineRunner", () => {
	test("a tick deletes the routines that expired before it claims anything, telling every page, and keeps the rest", async () => {
		const path = routinesPath();
		const file = routinesAt(path);
		const task = { kind: "prompt", prompt: summary } as const;
		save(file, "expired", task, "Expired", T0 + HOUR);
		save(file, "expiring", task, "Expiring", T0 + 2 * HOUR);
		save(file, "stays", task, "Stays");
		const { runner, fake } = harness(file);
		await runner.tick();
		expect(file.value.map(routine => routine.id)).toEqual(["expiring", "stays"]);
		expect(fake.starts.map(start => start.taskId)).toEqual([`routine:expiring@${T0 + HOUR}`, `routine:stays@${T0 + HOUR}`]);
		expect(fake.changed).toBeGreaterThan(0);
		file.flush();
		expect(routinesAt(path).value.map(routine => routine.id)).toEqual(["expiring", "stays"]);
	});

	test("a due run waits queued while unattended work waits, and starts at the first tick after; Run now does not wait", async () => {
		const file = fileWith(routinesPath());
		const { runner, fake } = harness(file);
		fake.holds = "Memory is under pressure, so unattended work waits until it eases.";
		await runner.tick();
		expect(fake.starts).toEqual([]);
		expect(file.value[0]?.runs.map(run => run.outcome.kind)).toEqual(["queued"]);
		await runner.runNow("r1");
		expect(fake.starts).toHaveLength(1);
		fake.holds = null;
		await runner.tick();
		expect(file.value[0]?.runs.every(run => run.outcome.kind !== "queued")).toBe(true);
	});

	test("a held queued run's reason is what the pages hear, until the run starts", async () => {
		const file = fileWith(routinesPath());
		const { runner, fake } = harness(file);
		const reason = "Memory is under pressure, so unattended work waits until it eases.";
		fake.holds = reason;
		expect(runner.held()).toBeNull();
		await runner.tick();
		expect(runner.held()).toBe(reason);
		const heard = fake.changed;
		expect(heard).toBeGreaterThan(0);
		fake.holds = null;
		await runner.tick();
		expect(file.value[0]?.runs.every(run => run.outcome.kind !== "queued")).toBe(true);
		expect(runner.held()).toBeNull();
		expect(fake.changed).toBeGreaterThan(heard);
	});

	test("Run now clears the held reason with the queued runs it drains", async () => {
		const file = fileWith(routinesPath());
		const { runner, fake } = harness(file);
		fake.holds = "Memory is under pressure, so unattended work waits until it eases.";
		await runner.tick();
		expect(runner.held()).not.toBeNull();
		await runner.runNow("r1");
		expect(runner.held()).toBeNull();
	});

	test("a due run starts a session in the routine's Workspace with its launch, and records it", async () => {
		const file = fileWith(routinesPath());
		const launch = { model: { provider: "anthropic", id: "claude" }, thinking: "high", skill: null };
		file.apply({ op: "save", routine: { ...file.value[0]!, launch } }, T0);
		const { runner, fake } = harness(file);
		await runner.tick();
		expect(fake.starts).toEqual([{ workspace: WORKSPACE, prompt: runText(summary, []), launch, taskId: `routine:r1@${T0 + HOUR}` }]);
		expect(file.value[0]?.runs).toEqual([{ at: T0 + HOUR, outcome: { kind: "started", sessionId: "s1" }, errors: [], triggeredBy: [] }]);
	});

	test("every run starts a session of its own, even while the last run's session works", async () => {
		const file = fileWith(routinesPath());
		const { runner, fake } = harness(file);
		await runner.tick();
		fake.now += HOUR;
		await runner.tick();
		expect(file.value[0]?.runs.map(run => run.outcome)).toEqual([
			{ kind: "started", sessionId: "s2" },
			{ kind: "started", sessionId: "s1" },
		]);
	});

	test("a routine moved to another Workspace starts its next session there", async () => {
		const file = fileWith(routinesPath());
		const { runner, fake } = harness(file);
		await runner.tick();
		file.apply({ op: "save", routine: { ...file.value[0]!, workspace: "/work/other" } }, T0);
		fake.now += HOUR;
		await runner.tick();
		expect(fake.starts.map(start => start.workspace)).toEqual([WORKSPACE, "/work/other"]);
	});

	test("each routine starts its own session", async () => {
		const file = fileWith(routinesPath());
		for (let index = 2; index <= 3; index++) save(file, `r${index}`, { kind: "prompt", prompt: `Prompt ${index}` }, `Routine ${index}`);
		const { runner, posted } = harness(file);
		await runner.tick();
		expect(posted()).toEqual([summary, "Prompt 2", "Prompt 3"].map(prompt => runText(prompt, [])));
	});

	test("a tick records what the session spent on a run once its turn ended", async () => {
		const file = fileWith(routinesPath());
		const { runner, fake } = harness(file);
		await runner.tick();
		fake.turns.set("s1", { failed: false, ms: 60_000, usage: { tokens: 1200, cost: 0.03 } });
		await runner.tick();
		expect(file.value[0]?.runs[0]?.usage).toEqual({ tokens: 1200, cost: 0.03 });
	});

	test("a queued run survives a restart, and the next server starts it without claiming again", async () => {
		const path = routinesPath();
		const first = routinesAt(path);
		save(first, "r1", { kind: "prompt", prompt: summary });
		first.claim("r1", T0 + HOUR, []);
		first.flush();

		const file = routinesAt(path);
		const { runner, posted } = harness(file);
		await runner.tick();
		expect(posted()).toEqual([runText(summary, [])]);
		expect(file.value[0]?.runs).toEqual([{ at: T0 + HOUR, outcome: { kind: "started", sessionId: "s1" }, errors: [], triggeredBy: [] }]);
	});

	test("a run whose session cannot start records why, and the next run tries again", async () => {
		const file = fileWith(routinesPath());
		const { runner, fake } = harness(file);
		fake.refuse = "The Workspace is gone.";
		await runner.runNow("r1");
		expect(file.value[0]?.runs[0]).toEqual({ at: T0 + HOUR, outcome: { kind: "failed" }, errors: ["The run could not start a session: The Workspace is gone."], triggeredBy: [] });

		fake.refuse = null;
		fake.now += HOUR;
		await runner.tick();
		expect(file.value[0]?.runs[0]?.outcome).toEqual({ kind: "started", sessionId: "s1" });
	});

	test("a run whose omp did not start in time tries once more, and records the error when that times out too", async () => {
		const timeout = "Cannot start omp: Timeout waiting for response to negotiate_protocol.";
		const file = fileWith(routinesPath());
		const { runner, fake } = harness(file);
		fake.refusals = [timeout];
		await runner.runNow("r1");
		expect(file.value[0]?.runs[0]).toMatchObject({ outcome: { kind: "started", sessionId: "s1" }, errors: [] });

		fake.now += HOUR;
		fake.refusals = [timeout, timeout];
		await runner.runNow("r1");
		expect(fake.starts).toHaveLength(1);
		expect(file.value[0]?.runs[0]).toMatchObject({ outcome: { kind: "failed" }, errors: [`The run could not start a session: ${timeout}`] });
	});

	test("a run a stopped server left sending starts at the next tick on the same task id, so the session it may have started is kept", async () => {
		const path = routinesPath();
		fileWith(path).flush();
		const saved = JSON.parse(readFileSync(path, "utf8")) as { routines: Record<string, unknown>[] };
		saved.routines[0] = { ...saved.routines[0], scheduledAt: T0 + HOUR, runs: [{ at: T0 + HOUR, outcome: { kind: "pending", queued: false }, errors: [], triggeredBy: [] }] };
		writeFileSync(path, JSON.stringify(saved));

		const file = routinesAt(path);
		const { runner, fake } = harness(file);
		runner.recover();
		await runner.tick();
		expect(fake.starts.map(start => start.taskId)).toEqual([`routine:r1@${T0 + HOUR}`]);
		expect(file.value[0]?.runs).toEqual([{ at: T0 + HOUR, outcome: { kind: "started", sessionId: "s1" }, errors: [], triggeredBy: [] }]);
	});

	describe("a trigger", () => {
		const mention: TriggerEvent = { kind: "slack", title: "Ana mentioned you in #eng", detail: "Can you look at the deploy?", url: "https://acme.slack.com/archives/C1/p1" };
		const dm: TriggerEvent = { kind: "slack", title: "Bo wrote to you", detail: "Lunch?", url: null };
		const merged: TriggerEvent = { kind: "pull-request", title: "acme/app#4 was merged", detail: "Fix login, by ada", url: "https://github.com/acme/app/pull/4" };

		/** Saves routine `id` of the webapp Workspace with `triggers` and `schedules`; a webhook gets a new token. */
		function saveTriggered(file: RoutinesFile, id: string, triggers: TriggerEvent["kind"][], schedules: Schedule[] = [everyHour], enabled = true): void {
			const task = { kind: "prompt", prompt: `Prompt ${id}` } as const;
			const saved = triggers.map((kind): Trigger => (kind === "webhook" ? { kind, token: newHookToken() } : { kind }));
			file.apply({ op: "save", routine: { id, workspace: WORKSPACE, name: id, schedules, triggers: saved, task, enabled, expiresAt: null } }, T0);
		}

		test("starts one run of each enabled routine that watches the news's kinds, posting what it saw, and leaves the schedule's clock", async () => {
			const file = routinesAt(routinesPath());
			saveTriggered(file, "slack", ["slack"]);
			saveTriggered(file, "prs", ["pull-request"], []);
			saveTriggered(file, "scheduled", []);
			saveTriggered(file, "paused", ["slack"], [everyHour], false);
			const { runner, fake, posted } = harness(file);
			fake.now = T0 + HOUR / 2;
			await runner.fire([mention, merged, dm]);
			expect(posted()).toEqual([runText("Prompt slack", [mention, dm]), runText("Prompt prs", [merged])]);
			expect(posted()[0]).toContain("- slack: Ana mentioned you in #eng (https://acme.slack.com/archives/C1/p1)");
			expect(file.value.map(({ runs }) => runs.map(({ triggeredBy }) => triggeredBy))).toEqual([[[mention, dm]], [[merged]], [], []]);

			// The hourly schedule still counts from when the routine was made, so its slot comes on time.
			fake.now = T0 + HOUR;
			await runner.tick();
			expect(file.value[0]?.runs.map(({ at, triggeredBy }) => [at, triggeredBy.length])).toEqual([
				[T0 + HOUR, 0],
				[T0 + HOUR / 2, 2],
			]);
		});

		test("a second batch in the same millisecond starts a run of its own", async () => {
			const file = routinesAt(routinesPath());
			saveTriggered(file, "slack", ["slack"], []);
			const { runner } = harness(file);
			await runner.fire([mention]);
			await runner.fire([dm]);
			expect(file.value[0]?.runs.map(({ at, triggeredBy }) => [at, triggeredBy])).toEqual([
				[T0 + HOUR + 1, [dm]],
				[T0 + HOUR, [mention]],
			]);
		});

		test("a command gets what it saw as JSON in ROUTINE_TRIGGERS, and its post says why it ran", async () => {
			const file = routinesAt(routinesPath());
			file.apply({ op: "save", routine: { id: "r1", workspace: WORKSPACE, name: "Notes", schedules: [], triggers: [{ kind: "slack" }], task: { kind: "command", command: "./triage.sh" }, enabled: true, expiresAt: null } }, T0);
			const { runner, fake, posted } = harness(file);
			await runner.fire([dm]);
			expect(fake.execs.map(({ env }) => env)).toEqual([{ ROUTINE_TRIGGERS: JSON.stringify([dm]) }]);
			fake.execs[0]!.end({ exitCode: 0, output: "ok\n" });
			await settled();
			expect(posted()[0]).toContain("- slack: Bo wrote to you");
		});

		test("a routine scheduled on weekdays only ignores its triggers on a weekend day, and hears them again on Monday", async () => {
			const file = routinesAt(routinesPath());
			saveTriggered(file, "prs", ["pull-request"], [{ kind: "weekly", days: [1, 2, 3, 4, 5], time: { hour: 10, minute: 0 } }]);
			const { runner, fake } = harness(file);
			const saturday = T0 + 5 * 24 * HOUR;
			fake.now = saturday;
			await runner.fire([merged]);
			fake.now = saturday + 2 * 24 * HOUR;
			await runner.fire([merged]);
			expect(file.value[0]?.runs.map(({ at, triggeredBy }) => [at, triggeredBy])).toEqual([[saturday + 2 * 24 * HOUR, [merged]]]);
		});

		test("a webhook starts a run of its own routine only, any day, and none of a routine without a webhook or paused", async () => {
			const file = routinesAt(routinesPath());
			const hooked: TriggerEvent = { kind: "webhook", title: "deploy done", detail: "deploy done\nv1.2", url: null };
			saveTriggered(file, "hooked", ["webhook"], [{ kind: "weekly", days: [1, 2, 3, 4, 5], time: { hour: 10, minute: 0 } }]);
			saveTriggered(file, "other", ["webhook"], []);
			saveTriggered(file, "slack", ["slack"], []);
			saveTriggered(file, "paused", ["webhook"], [], false);
			const { runner, fake, posted } = harness(file);
			fake.now = T0 + 5 * 24 * HOUR;
			await runner.hook("hooked", hooked);
			await runner.hook("slack", hooked);
			await runner.hook("paused", hooked);
			await runner.hook("missing", hooked);
			expect(posted()).toEqual([runText("Prompt hooked", [hooked])]);
			expect(file.value.map(({ runs }) => runs.map(({ triggeredBy }) => triggeredBy))).toEqual([[[hooked]], [], [], []]);
		});
	});

	describe("a command routine", () => {
		const command = { kind: "command", command: "git worktree prune" } as const;

		test("runs its command once in its Workspace, returns from the tick while it runs, saves how it ended, and starts a session on its prompt and report", async () => {
			const file = fileWith(routinesPath(), { ...command, prompt: "Say which worktrees went." });
			const { runner, fake, posted } = harness(file);
			await runner.tick();
			expect(fake.execs.map(({ command, cwd }) => ({ command, cwd }))).toEqual([{ command: "git worktree prune", cwd: "/work/webapp" }]);
			expect(file.value[0]?.runs[0]).toEqual({ at: T0 + HOUR, outcome: { kind: "command", run: { phase: "running", startedAt: T0 + HOUR } }, errors: [], triggeredBy: [] });
			expect(fake.execs[0]?.env).toEqual({ ROUTINE_TRIGGERS: "[]" });

			fake.now += 4000;
			fake.execs[0]!.end({ exitCode: 0, output: "Removing worktrees/old\n" });
			await settled();
			const run = { phase: "exited", code: 0, output: "Removing worktrees/old\n", startedAt: T0 + HOUR, endedAt: T0 + HOUR + 4000 } as const;
			expect(file.value[0]?.runs[0]).toEqual({ at: T0 + HOUR, outcome: { kind: "command", run, sessionId: "s1" }, errors: [], triggeredBy: [] });
			expect(posted()).toEqual([report(run, [], "Say which worktrees went.")]);
			expect(posted()[0]).toStartWith("Say which worktrees went.\n\nThe routine ran this command in its Workspace:");
		});

		test("posting only failures, a command that exits 0 keeps its output on the run and posts nothing, and one that fails posts", async () => {
			const file = fileWith(routinesPath(), { ...command, post: "failures" });
			const { runner, fake, posted } = harness(file);
			await runner.tick();
			fake.execs[0]!.end({ exitCode: 0, output: "clean\n" });
			await settled();
			expect(file.value[0]?.runs[0]).toMatchObject({ errors: [], outcome: { kind: "command", run: { phase: "exited", code: 0, output: "clean\n" } } });
			expect(posted()).toEqual([]);

			fake.now += HOUR;
			await runner.tick();
			fake.execs[1]!.end({ exitCode: 2, output: "boom\n" });
			await settled();
			const run = { phase: "exited", code: 2, output: "boom\n", startedAt: T0 + 2 * HOUR, endedAt: T0 + 2 * HOUR } as const;
			expect(posted()).toEqual([report(run)]);
		});

		test("posting changes, a command that exits 0 posts only when its output differs from the last run's, and a failure always posts", async () => {
			const file = fileWith(routinesPath(), { ...command, post: "changes" });
			const { runner, fake, posted } = harness(file);
			const runOnce = async (exitCode: number, output: string): Promise<void> => {
				await runner.tick();
				fake.execs.at(-1)!.end({ exitCode, output });
				await settled();
				fake.now += HOUR;
			};
			await runOnce(0, "3 open\n");
			await runOnce(0, "3 open\n");
			await runOnce(0, "4 open\n");
			await runOnce(1, "4 open\n");
			expect(posted()).toHaveLength(3);
			expect(file.value[0]?.runs).toHaveLength(4);
		});

		test("runs no second command while its last one runs, and a failure or a stop goes to the run's errors", async () => {
			const file = fileWith(routinesPath(), command);
			const { runner, fake } = harness(file);
			await runner.tick();
			fake.now += HOUR;
			await runner.tick();
			expect(fake.execs.length).toBe(1);
			expect(file.value[0]?.runs.map(run => run.errors)).toEqual([["The last run's command is still running."], []]);

			fake.execs[0]!.end({ exitCode: 3, output: "fatal: not a git repository\n" });
			await settled();
			expect(file.value[0]?.runs[1]).toMatchObject({ errors: ["Exited with code 3."], outcome: { kind: "command", run: { phase: "exited", code: 3, output: "fatal: not a git repository\n" } } });

			fake.now += HOUR;
			await runner.tick();
			fake.execs[1]!.end({ exitCode: null, output: "" });
			await settled();
			expect(file.value[0]?.runs[0]).toMatchObject({ errors: ["Stopped after 10 minutes."], outcome: { kind: "command", run: { phase: "stopped", reason: "time-limit" } } });
		});

		test("a command stopped at the time limit after the Mac slept saves how long it slept, and its report says so", async () => {
			const file = fileWith(routinesPath(), command);
			const { runner, fake, posted } = harness(file);
			await runner.tick();
			const slept = 9 * 60_000;
			fake.now += COMMAND_TIMEOUT_MS + slept;
			fake.execs[0]!.end({ exitCode: null, output: "", slept });
			await settled();
			const run = { phase: "stopped", reason: "time-limit", output: "", startedAt: T0 + HOUR, endedAt: T0 + HOUR + COMMAND_TIMEOUT_MS + slept, slept } as const;
			expect(file.value[0]?.runs[0]?.outcome).toEqual({ kind: "command", run, sessionId: "s1" });
			expect(posted()).toEqual([report(run)]);
			expect(posted()[0]).toContain("The Mac slept for 9 minutes while it ran, which the time limit does not count.");
		});

		test("a command that ends in a dark wake posts its report at the first tick at a full wake", async () => {
			const file = fileWith(routinesPath(), command);
			const { runner, fake, posted } = harness(file);
			await runner.tick();
			fake.awake = false;
			fake.execs[0]!.end({ exitCode: 0, output: "ok\n" });
			await settled();
			const run = { phase: "exited", code: 0, output: "ok\n", startedAt: T0 + HOUR, endedAt: T0 + HOUR } as const;
			expect([file.value[0]?.runs[0]?.outcome, posted()]).toEqual([{ kind: "command", run }, []]);

			await runner.tick();
			fake.awake = true;
			await runner.tick();
			await settled();
			expect(posted()).toEqual([report(run)]);
		});

		test("a command that cannot start saves why as its failure and its error", async () => {
			const file = fileWith(routinesPath(), command);
			const { runner, fake } = harness(file);
			await runner.tick();
			fake.execs[0]!.fail(new Error("/work/webapp is not a directory."));
			await settled();
			expect(file.value[0]?.runs[0]).toMatchObject({
				errors: ["/work/webapp is not a directory."],
				outcome: { kind: "command", run: { phase: "failed", error: "/work/webapp is not a directory." } },
			});
		});

		test("a report whose session cannot start keeps the output on the run, and records why", async () => {
			const file = fileWith(routinesPath(), command);
			const { runner, fake } = harness(file);
			await runner.tick();
			fake.refuse = "The Workspace is gone.";
			fake.execs[0]!.end({ exitCode: 0, output: "ok\n" });
			await settled();
			expect(file.value[0]?.runs[0]).toMatchObject({ errors: ["The run could not start a session: The Workspace is gone."], outcome: { kind: "command", run: { phase: "exited", output: "ok\n" } } });
		});

		test("the next server runs no command that a stopped one left running, and that run says why", async () => {
			const path = routinesPath();
			const first = harness(fileWith(path, command));
			await first.runner.tick();

			const file = routinesAt(path);
			const second = harness(file);
			second.runner.recover();
			await second.runner.tick();
			expect(second.fake.execs).toEqual([]);
			expect(file.value[0]?.runs).toEqual([
				{
					at: T0 + HOUR,
					outcome: { kind: "command", run: { phase: "stopped", reason: "dashboard", output: "", startedAt: T0 + HOUR, endedAt: T0 + HOUR } },
					errors: ["The dashboard stopped while the command ran."],
					triggeredBy: [],
				},
			]);
		});
	});

	describe("a Mac in a dark wake", () => {
		const mention: TriggerEvent = { kind: "slack", title: "Ana mentioned you in #eng", detail: "Can you look at the deploy?", url: "https://acme.slack.com/archives/C1/p1" };
		const reply: TriggerEvent = { kind: "slack", title: "Ana replied in #eng", detail: "Never mind, it is fixed.", url: "https://acme.slack.com/archives/C1/p2" };

		test("a tick starts nothing, and the first tick at a full wake runs what came due once", async () => {
			const file = fileWith(routinesPath());
			const { runner, fake, posted } = harness(file);
			fake.awake = false;
			await runner.tick();
			fake.now += 2 * HOUR;
			await runner.tick();
			expect([posted(), file.value[0]?.runs]).toEqual([[], []]);

			fake.awake = true;
			await runner.tick();
			expect(posted()).toEqual([runText(summary, [])]);
			expect(file.value[0]?.runs.map(run => run.at)).toEqual([T0 + 3 * HOUR]);
		});

		test("trigger news joins one waiting run, which starts at the first tick at a full wake", async () => {
			const file = routinesAt(routinesPath());
			file.apply({ op: "save", routine: { id: "r1", workspace: WORKSPACE, name: "Notes", schedules: [], triggers: [{ kind: "slack" }], task: { kind: "prompt", prompt: summary }, enabled: true, expiresAt: null } }, T0);
			const { runner, fake, posted } = harness(file);
			fake.awake = false;
			await runner.fire([mention]);
			fake.now += 16 * 60_000;
			await runner.fire([reply]);
			expect([posted(), file.value[0]?.runs.map(({ at, triggeredBy }) => [at, triggeredBy])]).toEqual([[], [[T0 + HOUR, [mention, reply]]]]);

			fake.awake = true;
			fake.now += 60_000;
			await runner.tick();
			expect(posted()).toEqual([runText(summary, [mention, reply])]);
		});

		test("Run now starts at once, since the user asked", async () => {
			const file = fileWith(routinesPath());
			const { runner, fake, posted } = harness(file);
			fake.awake = false;
			await runner.runNow("r1");
			expect(posted()).toEqual([runText(summary, [])]);
		});
	});
});
