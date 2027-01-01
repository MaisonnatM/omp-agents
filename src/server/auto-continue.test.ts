import { afterEach, describe, expect, jest, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TurnFailure } from "../omp/turn-failure";
import type { PlanUsage, PlanWindow } from "../shared/models";
import type { ScheduledTarget } from "../shared/scheduled";
import { AutoContinue, continueWhen, occupiedBy, UNKNOWN_RESET_WAIT_MS } from "./auto-continue";
import { ScheduledFile } from "./scheduled-file";
import { ScheduledRunner } from "./scheduled-runner";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const NOW = Date.parse("2026-10-19T12:00:00Z");
const SECOND = 1000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const window = (label: string, resetsAt: number | null, exhausted: boolean): PlanWindow => ({ id: label, label, title: label, remaining: exhausted ? 0 : 0.5, resetsAt, exhausted });
const plan = (provider: string, name: string, account: string | null, windows: PlanWindow[]): PlanUsage => ({ provider, name, account, windows, extra: null, resetCredits: null });
const limit = (provider: string, retryAfterMs: number | null) => ({ kind: "usage-limit" as const, provider, retryAfterMs });

describe("continueWhen", () => {
	test("waits for the provider's used-up window, a minute after it resets, and names it", () => {
		const plans = [plan("anthropic", "Anthropic", "me", [window("5h", NOW + 2 * HOUR, true), window("7d", NOW + 90 * HOUR, false)]), plan("opencode-go", "Opencode Go", null, [window("monthly", NOW + HOUR, true)])];
		expect(continueWhen(limit("anthropic", 5 * HOUR), plans, NOW)).toEqual({ at: NOW + 2 * HOUR + MINUTE, reset: "Anthropic 5h", provider: "Anthropic" });
	});

	test("an account serves again only once all its used-up windows reset, and the soonest account wins", () => {
		const plans = [
			plan("anthropic", "Anthropic", "work", [window("5h", NOW + HOUR, true), window("7d", NOW + 30 * HOUR, true)]),
			plan("anthropic", "Anthropic", "home", [window("5h", NOW + 3 * HOUR, true)]),
		];
		expect(continueWhen(limit("anthropic", null), plans, NOW)).toEqual({ at: NOW + 3 * HOUR + MINUTE, reset: "Anthropic · home 5h", provider: "Anthropic" });
	});

	test("without a used-up window it waits as long as the provider's error said", () => {
		const plans = [plan("minimax-code", "Minimax Code", null, [window("4h", NOW + 3 * HOUR, false), window("7d", NOW - MINUTE, true)])];
		expect(continueWhen(limit("minimax-code", 20 * MINUTE), plans, NOW)).toEqual({ at: NOW + 21 * MINUTE, reset: "Minimax Code limit", provider: "Minimax Code" });
	});

	test("with no reset known, it tries again after a fixed wait and names no reset", () => {
		const unknownReset = [plan("cursor", "Cursor", null, [window("monthly", null, true)])];
		expect(continueWhen(limit("cursor", null), unknownReset, NOW)).toEqual({ at: NOW + UNKNOWN_RESET_WAIT_MS, reset: null, provider: "Cursor" });
		expect(continueWhen(limit("vercel-ai-gateway", null), [], NOW)).toEqual({ at: NOW + HOUR, reset: null, provider: "Vercel Ai Gateway" });
	});

	test("an account with nothing used up could serve now, so a blocked sibling's reset does not count", () => {
		const plans = [plan("anthropic", "Anthropic", "work", [window("5h", NOW + 30 * HOUR, true)]), plan("anthropic", "Anthropic", "home", [window("5h", NOW + HOUR, false)])];
		expect(continueWhen(limit("anthropic", 10 * MINUTE), plans, NOW)).toEqual({ at: NOW + 11 * MINUTE, reset: "Anthropic limit", provider: "Anthropic" });
		expect(continueWhen(limit("anthropic", null), plans, NOW)).toEqual({ at: NOW + UNKNOWN_RESET_WAIT_MS, reset: null, provider: "Anthropic" });
	});
});

/** An `AutoContinue` over `scheduled.json` in `dir`, a new directory by default; another over the same `dir` is the next server's. */
function harness(dir = mkdtempSync(join(tmpdir(), "omp-agents-continue-"))) {
	dirs.push(dir);
	const file = new ScheduledFile(join(dir, "scheduled.json"));
	const fake = { changes: 0, plans: [] as PlanUsage[], usageError: null as string | null, gate: null as Promise<void> | null, now: NOW, holds: null as string | null, sent: [] as string[], sending: Promise.resolve(), online: false, asked: [] as string[] };
	const runner = new ScheduledRunner({
		file,
		start: () => Promise.reject(new Error("A continue starts no session.")),
		reach: async sessionId => ({ prompt: async (_agentId, text) => void fake.sent.push(`${sessionId}: ${text}`) }),
		now: () => fake.now,
		onChange: () => {},
		holdsUnattended: () => fake.holds,
		isCalm: async () => true,
	});
	const auto = new AutoContinue({
		file,
		async plans() {
			await fake.gate;
			if (fake.usageError !== null) throw new Error(fake.usageError);
			return fake.plans;
		},
		now: () => fake.now,
		answers: async host => (fake.asked.push(host), fake.online),
		sendDue: (id, at) => (fake.sending = runner.sendDue(id, at)),
		onChange: () => void fake.changes++,
	});
	/** Usage reads wait until the returned function answers them. */
	const holdUsage = (): (() => void) => {
		const { promise, resolve } = Promise.withResolvers<void>();
		fake.gate = promise;
		return resolve;
	};
	const pending = () => file.value.map(send => [send.target, send.at, send.reset, send.state.phase]);
	return { dir, file, fake, auto, runner, holdUsage, pending };
}

const anthropic = (retryAfterMs: number | null) => limit("anthropic", retryAfterMs);
const continued = (sessionId: string, provider: string): ScheduledTarget => ({ kind: "continue", sessionId, provider, cause: "usage-limit" });

describe("AutoContinue", () => {
	test("a retry waiting on a host that could not be reached goes within a minute of the host answering", async () => {
		jest.useFakeTimers();
		try {
			const { fake, auto, pending } = harness();
			const minute = async () => {
				fake.now += MINUTE;
				jest.advanceTimersByTime(MINUTE);
				for (let i = 0; i < 10; i++) await Promise.resolve();
				await fake.sending;
			};
			const offline = { kind: "transient" as const, provider: "anthropic", unreachable: "api.anthropic.com" };
			auto.turnEnded("s1", offline);
			auto.turnStarted("s1");
			for (let i = 0; i < 5; i++) {
				auto.turnEnded("s1", offline);
				if (i < 4) auto.turnStarted("s1");
			}
			expect(pending()[0]?.[1]).toBe(NOW + HOUR);
			await minute();
			expect(fake.asked).toEqual(["api.anthropic.com"]);
			expect(fake.sent).toEqual([]);
			fake.online = true;
			await minute();
			expect(fake.sent).toEqual(["s1: continue"]);
			await minute();
			expect(fake.asked).toHaveLength(2);
		} finally {
			jest.useRealTimers();
		}
	});

	test("a limit schedules one continue per session, from the usage read then, replacing the one it waited on", async () => {
		const { fake, auto, pending } = harness();
		fake.plans = [plan("anthropic", "Anthropic", null, [window("5h", NOW + 2 * HOUR, true)])];
		await auto.limited("s1", anthropic(null));
		fake.plans = [plan("anthropic", "Anthropic", null, [window("5h", NOW + 4 * HOUR, true)])];
		await auto.limited("s1", anthropic(null));
		await auto.limited("s2", limit("opencode-go", 30 * MINUTE));
		expect(pending()).toEqual([
			[continued("s2", "Opencode Go"), NOW + 31 * MINUTE, "Opencode Go limit", "waiting"],
			[continued("s1", "Anthropic"), NOW + 4 * HOUR + MINUTE, "Anthropic 5h", "waiting"],
		]);
		// Each limit schedules from the provider's error at once, then from the usage read.
		expect(fake.changes).toBe(6);
	});

	test("a usage read that fails still schedules from the provider's error", async () => {
		const { fake, auto, pending } = harness();
		fake.usageError = "omp usage timed out";
		await auto.limited("s1", anthropic(2 * HOUR));
		expect(pending()).toEqual([[continued("s1", "Anthropic"), NOW + 2 * HOUR + MINUTE, "Anthropic limit", "waiting"]]);
	});

	test("the session is held from the limit, before the usage read answers, until its continue goes", async () => {
		const { file, auto, holdUsage } = harness();
		const answer = holdUsage();
		const limited = auto.limited("s1", anthropic(HOUR));
		expect(auto.held("s1")).toBe(true);
		answer();
		await limited;
		const id = file.value[0]!.id;
		file.claim(id);
		expect(auto.held("s1")).toBe(true);
		file.sent(id);
		expect(auto.held("s1")).toBe(false);
	});

	test("after a restart, a session whose continue waits in the file is still held, so its merge cleanup counts it on its task", async () => {
		const before = harness();
		await before.auto.limited("s1", anthropic(HOUR));
		before.file.flush();

		const after = harness(before.dir);
		expect([after.auto.held("s1"), occupiedBy("idle", after.auto.held("s1")), after.auto.held("s2")]).toEqual([true, true, false]);
		after.file.apply({ op: "remove", id: after.file.value[0]!.id }, NOW);
		expect(after.auto.held("s1")).toBe(false);
	});

	test("a restart while the usage read runs keeps the session held and its continue scheduled from the provider's error", async () => {
		const before = harness();
		before.holdUsage();
		void before.auto.limited("s1", anthropic(HOUR));
		before.file.flush();

		const after = harness(before.dir);
		expect([after.auto.held("s1"), after.pending()]).toEqual([true, [[continued("s1", "Anthropic"), NOW + HOUR + MINUTE, "Anthropic limit", "waiting"]]]);
	});

	test("a continue the page cancels holds no more, and neither does one that fails, while one under way still holds", async () => {
		const { file, auto } = harness();
		await auto.limited("s1", anthropic(HOUR));
		await auto.limited("s2", anthropic(HOUR));
		const [first, second] = file.value;
		file.apply({ op: "remove", id: first!.id }, NOW);
		file.claim(second!.id);
		expect([auto.held("s1"), auto.held("s2")]).toEqual([false, true]);
		file.failed(second!.id, "Cannot resume the session", NOW);
		expect([auto.held("s2"), file.value.map(send => send.state.phase)]).toEqual([false, ["failed"]]);
	});

	test("cancel drops that session's continue, leaving the others and plain scheduled messages", async () => {
		const { file, fake, auto, pending } = harness();
		file.apply({ op: "add", send: { id: "mine", at: NOW + HOUR, reset: null, target: { kind: "message", sessionId: "s1", text: "and then this" } } }, NOW);
		await auto.limited("s1", anthropic(HOUR));
		await auto.limited("s2", anthropic(HOUR));
		const changes = fake.changes;
		auto.cancel("s1");
		auto.cancel("s3");
		expect(pending()).toEqual([
			[{ kind: "message", sessionId: "s1", text: "and then this" }, NOW + HOUR, null, "waiting"],
			[continued("s2", "Anthropic"), NOW + HOUR + MINUTE, "Anthropic limit", "waiting"],
		]);
		expect([fake.changes - changes, auto.held("s1"), auto.held("s2")]).toEqual([1, false, true]);
	});

	test("a cancel while the usage read runs keeps the continue from being scheduled and holds the session no more", async () => {
		const { auto, holdUsage, pending } = harness();
		const answer = holdUsage();
		const limited = auto.limited("s1", anthropic(HOUR));
		auto.cancel("s1");
		answer();
		await limited;
		expect([pending(), auto.held("s1")]).toEqual([[], false]);
	});

	test("a continue under way stays when the session hits the limit again, beside the new one, and a cancel leaves it", async () => {
		const { file, auto, pending } = harness();
		await auto.limited("s1", anthropic(HOUR));
		file.claim(file.value[0]!.id);
		await auto.limited("s1", anthropic(2 * HOUR));
		auto.cancel("s1");
		expect([pending(), auto.held("s1")]).toEqual([[[continued("s1", "Anthropic"), NOW + HOUR + MINUTE, "Anthropic limit", "sending"]], true]);
	});

	const dropped: TurnFailure = { kind: "transient", provider: "openai-codex" };
	/** Ends a turn of `s1` on `failure`; the seconds until the continue it then waits on, or `false` when it waits on none. */
	const endTurn = (file: ScheduledFile, auto: AutoContinue, failure: TurnFailure | null): number | false => {
		auto.turnEnded("s1", failure);
		const waiting = file.value.find(send => send.target.kind === "continue" && send.target.sessionId === "s1" && send.state.phase === "waiting");
		return waiting ? (waiting.at - NOW) / SECOND : false;
	};

	test("a transient fault holds the session for a retry, and faults in a row wait 10 seconds, then 2, 4, 8, and 16 minutes, then an hour 12 times; the next leaves it idle", () => {
		const { file, auto, pending } = harness();
		expect([endTurn(file, auto, dropped), pending(), auto.held("s1")]).toEqual([
			10,
			[[{ kind: "continue", sessionId: "s1", provider: "OpenAI Codex", cause: "transient" }, NOW + 10 * SECOND, null, "waiting"]],
			true,
		]);
		const waits = [];
		for (let fault = 0; fault < 17; fault++) {
			const id = file.value[0]!.id;
			file.claim(id);
			file.sent(id);
			auto.turnStarted("s1");
			waits.push(endTurn(file, auto, dropped));
		}
		expect([waits, pending(), auto.held("s1")]).toEqual([[120, 240, 480, 960, ...Array(12).fill(3600), false], [], false]);
		expect(endTurn(file, auto, dropped)).toBe(10);
	});

	describe("the first retry's timer", () => {
		afterEach(() => void jest.useRealTimers());

		/** A harness whose `s1` just dropped its connection, on fake timers that `pass` moves with its clock. */
		const droppedHarness = () => {
			jest.useFakeTimers();
			const h = harness();
			h.auto.turnEnded("s1", dropped);
			const pass = async (ms: number): Promise<void> => {
				h.fake.now += ms;
				jest.advanceTimersByTime(ms);
				await h.fake.sending;
			};
			return { ...h, pass };
		};

		test("sends the continue after 10 seconds with no minute tick, once, and leaves the second retry to the tick", async () => {
			const { file, fake, auto, runner, pass } = droppedHarness();
			await pass(10 * SECOND - 1);
			expect(fake.sent).toEqual([]);
			await pass(1);
			expect([fake.sent, file.value]).toEqual([["s1: continue"], []]);
			await runner.tick();
			await pass(MINUTE);
			expect(fake.sent).toEqual(["s1: continue"]);

			auto.turnStarted("s1");
			auto.turnEnded("s1", dropped);
			await pass(2 * MINUTE);
			expect(fake.sent).toHaveLength(1);
			await runner.tick();
			expect(fake.sent).toHaveLength(2);
		});

		test("a minute tick at the same moment does not send it twice", async () => {
			const { fake, runner, pass } = droppedHarness();
			fake.now += 10 * SECOND;
			await Promise.all([runner.tick(), pass(10 * SECOND)]);
			expect(fake.sent).toEqual(["s1: continue"]);
		});

		test("sends nothing once a turn started, the page canceled or moved the continue, or the server stopped", async () => {
			const stops: ((auto: AutoContinue, file: ScheduledFile) => void)[] = [
				auto => auto.turnStarted("s1"),
				(_auto, file) => void file.apply({ op: "remove", id: file.value[0]!.id }, NOW),
				(_auto, file) => void file.apply({ op: "update", send: { ...file.value[0]!, at: NOW + HOUR } }, NOW),
				auto => auto.stop(),
			];
			for (const stop of stops) {
				const h = droppedHarness();
				stop(h.auto, h.file);
				await h.pass(10 * SECOND);
				expect(h.fake.sent).toEqual([]);
			}
		});

		test("leaves the continue to a later tick while unattended work waits", async () => {
			const { fake, runner, pass } = droppedHarness();
			fake.holds = "The computer is busy.";
			await pass(10 * SECOND);
			expect(fake.sent).toEqual([]);
			fake.holds = null;
			await runner.tick();
			expect(fake.sent).toEqual(["s1: continue"]);
		});
	});

	test("a turn that ends cleanly or on a usage limit, an edited prompt, and End session start the retries over; a turn start does not", async () => {
		const { file, auto } = harness();
		const waits = [endTurn(file, auto, dropped)];
		auto.turnStarted("s1");
		waits.push(endTurn(file, auto, dropped));
		auto.turnStarted("s1");
		waits.push(endTurn(file, auto, null));
		auto.turnStarted("s1");
		waits.push(endTurn(file, auto, dropped));
		auto.turnStarted("s1");
		waits.push(endTurn(file, auto, dropped));
		auto.cancel("s1");
		waits.push(endTurn(file, auto, dropped));
		await auto.limited("s1", anthropic(HOUR));
		auto.turnStarted("s1");
		waits.push(endTurn(file, auto, dropped));
		expect(waits).toEqual([10, 120, false, 10, 120, 10, 10]);
	});
});
