import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { isCalmLoad } from "../calm";
import { flushJsonFiles } from "../fs";
import type { ScheduledTarget } from "../shared/scheduled";
import { newSessionRequest, type StartRequest, type StartResult } from "../shared/sessions";
import { ScheduledFile } from "./scheduled-file";
import { ScheduledRunner, STOPPED_WHILE_SENDING } from "./scheduled-runner";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const T0 = Date.parse("2026-10-12T12:00:00Z");
const MINUTE = 60_000;

function scheduledPath(): string {
	const dir = mkdtempSync(join(tmpdir(), "omp-agents-scheduled-"));
	dirs.push(dir);
	return join(dir, "omp-agents", "scheduled.json");
}

const message = (sessionId: string, text: string): ScheduledTarget => ({ kind: "message", sessionId, text });

/** A runner over a fresh file with a fake clock, starter, and live sessions keyed by session id. */
function harness(path = scheduledPath()) {
	const file = new ScheduledFile(path);
	const fake = {
		now: T0,
		/** Live sessions by session id, with what each received. */
		live: new Map<string, string[]>(),
		requests: [] as StartRequest[],
		failWith: null as string | null,
		changes: 0,
		holds: null as string | null,
		load: 0,
		battery: false,
		/** What a start, a resume, or a prompt under way waits on, such as a promise that never settles for a server stopped meanwhile. */
		stuck: null as Promise<void> | null,
		/** Settles once a session received its first prompt. */
		prompted: Promise.withResolvers<void>(),
	};
	const recipient = (sessionId: string) => {
		const received = fake.live.get(sessionId);
		if (!received) return null;
		return {
			async prompt(_agentId: string | null, text: string) {
				received.push(text);
				fake.prompted.resolve();
				await fake.stuck;
			},
		};
	};
	const start = async (request: StartRequest): Promise<StartResult> => {
		fake.requests.push(request);
		await fake.stuck;
		if (fake.failWith !== null) return { ok: false, error: fake.failWith };
		const instanceId = `i${fake.requests.length}`;
		const sessionId = request.kind === "resume" ? request.sessionId : `new-${instanceId}`;
		if (!fake.live.has(sessionId)) fake.live.set(sessionId, []);
		return { ok: true, instanceId, workspace: "/work/webapp", prompt: null };
	};
	const runner = new ScheduledRunner({
		file,
		start,
		async reach(sessionId) {
			if (!fake.live.has(sessionId)) {
				const result = await start({ kind: "resume", sessionId });
				if (!result.ok) throw new Error(`Cannot resume the session: ${result.error}`);
			}
			return recipient(sessionId)!;
		},
		now: () => fake.now,
		onChange: () => void fake.changes++,
		holdsUnattended: () => fake.holds,
		isCalm: async () => isCalmLoad({ average: fake.load, cores: 10 }) && !fake.battery,
	});
	const add = (id: string, at: number, target: ScheduledTarget) => file.apply({ op: "add", send: { id, at, reset: null, target } }, T0);
	return { file, fake, runner, add };
}

describe("ScheduledRunner", () => {
	test("a due message reaches its live session and leaves the list; a later one waits", async () => {
		const { file, fake, runner, add } = harness();
		fake.live.set("s1", []);
		add("due", T0 + MINUTE, message("s1", "continue"));
		add("later", T0 + 5 * MINUTE, message("s1", "and then this"));
		fake.now = T0 + 2 * MINUTE;
		await runner.tick();
		expect(fake.live.get("s1")).toEqual(["continue"]);
		expect(fake.requests).toEqual([]);
		expect(file.value.map(send => [send.id, send.state.phase])).toEqual([["later", "waiting"]]);
	});

	test("a message to a session that is not running resumes it, then reaches the resumed session", async () => {
		const { file, fake, runner, add } = harness();
		add("m", T0, message("s-past", "the plan reset, carry on"));
		await runner.tick();
		expect(fake.requests).toEqual([{ kind: "resume", sessionId: "s-past" }]);
		expect(fake.live.get("s-past")).toEqual(["the plan reset, carry on"]);
		expect(file.value).toEqual([]);
	});

	test("a due continue sends `continue` to its session, resuming it when it is not running", async () => {
		const { file, fake, runner, add } = harness();
		fake.live.set("s1", []);
		add("live", T0, { kind: "continue", sessionId: "s1", provider: "Anthropic", cause: "usage-limit" });
		add("past", T0, { kind: "continue", sessionId: "s-past", provider: "OpenAI Codex", cause: "transient" });
		await runner.tick();
		expect([fake.live.get("s1"), fake.live.get("s-past"), fake.requests]).toEqual([["continue"], ["continue"], [{ kind: "resume", sessionId: "s-past" }]]);
		expect(file.value).toEqual([]);
	});

	test("due sends wait while unattended work is held, listed as waiting, and Send now still sends one", async () => {
		const { file, fake, runner, add } = harness();
		fake.live.set("s1", []);
		add("m", T0, message("s1", "Run the evals\nthen report"));
		add("c", T0 + MINUTE, { kind: "continue", sessionId: "s1", provider: "Anthropic", cause: "usage-limit" });
		add("later", T0 + 5 * MINUTE, message("s1", "and then this"));
		fake.now = T0 + 2 * MINUTE;
		fake.holds = "The computer is busy, so unattended work waits until its load eases.";
		await runner.tick();
		expect(fake.live.get("s1")).toEqual([]);
		expect(runner.waiting()).toEqual([
			{ kind: "message", label: "Run the evals", since: T0 },
			{ kind: "continue", label: "Anthropic", since: T0 + MINUTE },
		]);
		await runner.sendNow("m");
		expect(fake.live.get("s1")).toEqual(["Run the evals\nthen report"]);
		fake.holds = null;
		await runner.tick();
		expect(fake.live.get("s1")).toEqual(["Run the evals\nthen report", "continue"]);
		expect(file.value.map(send => send.id)).toEqual(["later"]);
	});

	test("a send for a calm computer waits while it is busy or on battery, holds back no other send, and goes once it is calm and plugged in", async () => {
		const { file, fake, runner, add } = harness();
		fake.live.set("s1", []);
		file.apply({ op: "add", send: { id: "calm", at: T0, reset: null, calm: true, target: message("s1", "audit, then merge") } }, T0);
		add("plain", T0 + MINUTE, message("s1", "check CI"));
		fake.now = T0 + MINUTE;
		fake.load = 40;
		await runner.tick();
		expect(fake.live.get("s1")).toEqual(["check CI"]);
		fake.load = 2;
		fake.battery = true;
		await runner.tick();
		expect(file.value.map(send => [send.id, send.state.phase])).toEqual([["calm", "waiting"]]);
		fake.battery = false;
		await runner.tick();
		await runner.tick();
		expect(fake.live.get("s1")).toEqual(["check CI", "audit, then merge"]);
		expect(file.value).toEqual([]);
	});

	test("a send for a calm computer that is canceled while it waits never goes, and Send now sends one while the computer is busy", async () => {
		const { file, fake, runner } = harness();
		fake.live.set("s1", []);
		for (const id of ["canceled", "now"]) file.apply({ op: "add", send: { id, at: T0, reset: null, calm: true, target: message("s1", id) } }, T0);
		fake.load = 40;
		await runner.tick();
		file.apply({ op: "remove", id: "canceled" }, T0);
		await runner.sendNow("now");
		fake.load = 2;
		await runner.tick();
		expect(fake.live.get("s1")).toEqual(["now"]);
		expect(file.value).toEqual([]);
	});

	test("a start that fails stays with its error until Send now tries again", async () => {
		const { file, fake, runner, add } = harness();
		const request = newSessionRequest("/work/webapp", "Pick up the migration.");
		add("s", T0, { kind: "start", request });
		fake.failWith = "Out of credits.";
		await runner.tick();
		expect(file.value.map(send => send.state)).toEqual([{ phase: "failed", error: "Out of credits.", at: T0 }]);

		await runner.tick();
		expect(fake.requests).toHaveLength(1);

		fake.failWith = null;
		await runner.sendNow("s");
		expect(fake.requests).toEqual([request, request]);
		expect(file.value).toEqual([]);
	});

	test("two sends of the same message at once deliver it once", async () => {
		const { fake, runner, add } = harness();
		fake.live.set("s1", []);
		add("m", T0 + MINUTE, message("s1", "once"));
		await Promise.all([runner.sendNow("m"), runner.sendNow("m"), runner.tick()]);
		expect(fake.live.get("s1")).toEqual(["once"]);
	});

	test("a take refused while the send is under way leaves it to go once", async () => {
		const { file, fake, runner, add } = harness();
		fake.live.set("s1", []);
		add("m", T0, message("s1", "already going"));
		const sending = runner.sendNow("m");
		expect(() => file.apply({ op: "take", id: "m" }, T0)).toThrow("It is already sending.");
		await sending;
		expect(fake.live.get("s1")).toEqual(["already going"]);
		expect(file.value).toEqual([]);
	});

	test("a message or a start that a stopped server may have delivered fails instead of going again", async () => {
		const path = scheduledPath();
		const stopped = harness(path);
		stopped.fake.live.set("s1", []);
		stopped.fake.stuck = new Promise(() => {});
		stopped.add("m", T0, message("s1", "maybe sent"));
		stopped.add("s", T0, { kind: "start", request: newSessionRequest("/work/webapp", "Pick up the migration.") });
		void stopped.runner.sendNow("m");
		void stopped.runner.sendNow("s");
		await stopped.fake.prompted.promise;
		expect([stopped.fake.live.get("s1"), stopped.fake.requests.length]).toEqual([["maybe sent"], 1]);

		const { file, fake, runner } = harness(path);
		fake.live.set("s1", []);
		fake.now = T0 + MINUTE;
		runner.recover();
		await runner.tick();
		expect([fake.live.get("s1"), fake.requests]).toEqual([[], []]);
		const failed = { phase: "failed", error: STOPPED_WHILE_SENDING, at: T0 + MINUTE } as const;
		expect(file.value.map(send => send.state)).toEqual([failed, failed]);
	});

	test("a message whose session was still resuming when the server stopped goes from the next server, once", async () => {
		const path = scheduledPath();
		const stopped = harness(path);
		stopped.fake.stuck = new Promise(() => {});
		stopped.add("m", T0, message("s-past", "check the pull request"));
		void stopped.runner.tick();
		expect(stopped.fake.requests).toHaveLength(1);

		const { file, fake, runner } = harness(path);
		runner.recover();
		await runner.tick();
		runner.recover();
		await runner.tick();
		expect(fake.live.get("s-past")).toEqual(["check the pull request"]);
		expect(file.value).toEqual([]);
	});

	test("a message one server resumes a session for, which another server takes back as it starts, still goes once", async () => {
		const path = scheduledPath();
		const first = harness(path);
		const resumed = Promise.withResolvers<void>();
		first.fake.stuck = resumed.promise;
		first.add("m", T0, message("s-past", "once"));
		const sending = first.runner.sendNow("m");

		const second = harness(path);
		second.fake.live = first.fake.live;
		second.runner.recover();
		await second.runner.tick();
		resumed.resolve();
		await sending;
		expect(first.fake.live.get("s-past")).toEqual(["once"]);
		expect(new ScheduledFile(path).value).toEqual([]);
	});

	test("a claim that cannot persist delivers nothing and remains dirty until storage recovers", async () => {
		const path = scheduledPath();
		const { file, fake, runner, add } = harness(path);
		fake.live.set("s1", []);
		add("m", T0, message("s1", "once"));
		renameSync(path, `${path}.saved`);
		mkdirSync(path);
		try {
			await expect(runner.sendNow("m")).rejects.toThrow("Cannot persist the shared-file change.");
			expect(fake.live.get("s1")).toEqual([]);
			expect(fake.changes).toBe(0);
		} finally {
			rmSync(path, { recursive: true });
			renameSync(`${path}.saved`, path);
		}
		flushJsonFiles();
		expect(new ScheduledFile(path).value.map(send => send.state.phase)).toEqual(["sending"]);
		await runner.tick();
		expect(fake.live.get("s1")).toEqual([]);
		runner.recover();
		await runner.sendNow("m");
		expect(fake.live.get("s1")).toEqual(["once"]);
		expect(file.value).toEqual([]);
	});
});

describe("ScheduledFile", () => {
	test("a send another server added and its state survive a reload on this one", () => {
		const path = scheduledPath();
		const mine = new ScheduledFile(path);
		const theirs = new ScheduledFile(path);
		theirs.apply({ op: "add", send: { id: "a", at: T0, reset: "Anthropic 5h", target: message("s1", "go") } }, T0);
		theirs.failed("a", "Cannot resume the session: gone", T0);
		mine.apply({ op: "add", send: { id: "b", at: T0 - MINUTE, reset: null, target: message("s2", "first") } }, T0);
		expect(new ScheduledFile(path).value).toEqual([
			{ id: "b", at: T0 - MINUTE, reset: null, target: message("s2", "first"), createdAt: T0, state: { phase: "waiting" } },
			{ id: "a", at: T0, reset: "Anthropic 5h", target: message("s1", "go"), createdAt: T0, state: { phase: "failed", error: "Cannot resume the session: gone", at: T0 } },
		]);
	});

	test("a send under way cannot be removed, and a removed one is gone", () => {
		const file = new ScheduledFile(scheduledPath());
		file.apply({ op: "add", send: { id: "a", at: T0, reset: null, target: message("s1", "go") } }, T0);
		file.apply({ op: "add", send: { id: "b", at: T0, reset: null, target: message("s1", "too") } }, T0);
		file.claim("a");
		expect(file.apply({ op: "remove", id: "a" }, T0)).toBe(false);
		expect(file.apply({ op: "remove", id: "b" }, T0)).toBe(true);
		expect(file.value.map(send => send.id)).toEqual(["a"]);
	});

	test("a kept start reads back as a new session's start, and a file holding a send the page could not add moves aside", () => {
		const path = scheduledPath();
		const request = newSessionRequest("/work/app", "Review the plan", { skill: "review", projectId: "p1" });
		const start: ScheduledTarget = { kind: "start", request };
		new ScheduledFile(path).apply({ op: "add", send: { id: "a", at: T0, reset: null, target: start } }, T0);
		expect(new ScheduledFile(path).value).toEqual([{ id: "a", at: T0, reset: null, target: start, createdAt: T0, state: { phase: "waiting" } }]);

		const withImage = { ...request, images: [{ data: "aGk=", mimeType: "image/png" }] };
		writeFileSync(path, JSON.stringify({ sends: [{ id: "b", at: T0, reset: null, target: { kind: "start", request: withImage }, createdAt: T0, state: { phase: "waiting" } }] }));
		expect(new ScheduledFile(path).value).toEqual([]);
		expect(existsSync(`${path}.invalid`)).toBe(true);
	});

	test("a send at a time that is not a whole millisecond moves the file aside", () => {
		const path = scheduledPath();
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, JSON.stringify({ sends: [{ id: "a", at: T0 + 0.5, reset: null, target: message("s1", "go"), createdAt: T0, state: { phase: "waiting" } }] }));
		expect(new ScheduledFile(path).value).toEqual([]);
		expect(existsSync(`${path}.invalid`)).toBe(true);
	});

	test("a take writes a waiting or failed send off at once, and refuses one under way or gone, which stays as it was", () => {
		const path = scheduledPath();
		const file = new ScheduledFile(path);
		const onDisk = (): unknown => JSON.parse(readFileSync(path, "utf8"));
		// Each send is named for the phase it ends up in.
		const stored = (...ids: string[]) => ({ sends: ids.map(id => ({ id, state: { phase: id } })) });
		for (const id of ["waiting", "failed", "sending"]) file.apply({ op: "add", send: { id, at: T0, reset: null, target: message("s1", id) } }, T0);
		file.failed("failed", "Cannot resume the session: gone", T0);
		file.claim("sending");
		expect(file.apply({ op: "take", id: "waiting" }, T0)).toBe(true);
		expect(onDisk()).toMatchObject(stored("failed", "sending"));

		expect(() => file.apply({ op: "take", id: "sending" }, T0)).toThrow("It is already sending.");
		expect(() => file.apply({ op: "take", id: "waiting" }, T0)).toThrow("It is no longer scheduled.");
		expect(onDisk()).toMatchObject(stored("failed", "sending"));

		expect(file.apply({ op: "take", id: "failed" }, T0)).toBe(true);
		expect(onDisk()).toMatchObject(stored("sending"));
	});
});
