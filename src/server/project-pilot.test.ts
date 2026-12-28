import { describe, expect, test } from "bun:test";
import { applyProjectChange, EMPTY_PROJECTS, type ProjectChange, type ProjectList } from "../shared/projects";
import { type NewSessionRequest, SLEEP_CAUSES } from "../shared/sessions";
import { type CheckoutState, LINGER_MS, makePilot, ProjectPilots, pilotKickoff, type StepHost, startPilot } from "./project-pilot";

const AT = "2026-12-05T10:00:00.000Z";

/** A project list `changes` build, with session `pilot` its Pilot unless `paused` or `none`, and `apply` as the server's, refusing what the list refuses. */
function projects(pilot: "running" | "paused" | "none" = "running") {
	let list: ProjectList = EMPTY_PROJECTS;
	const apply = (change: ProjectChange): boolean => {
		const next = applyProjectChange(list, change);
		if ("error" in next) return false;
		list = next.ok;
		return true;
	};
	const changes: ProjectChange[] = [
		{ op: "create", id: "p1", name: "Migration", goal: "", at: AT },
		{ op: "set-workspace", projectId: "p1", workspace: "/code/api" },
		{ op: "add-step", projectId: "p1", stepId: "s1", text: "Schema" },
		{ op: "add-step", projectId: "p1", stepId: "s2", text: "Backfill" },
		{ op: "add-step", projectId: "p1", stepId: "s3", text: "Cut over" },
	];
	if (pilot !== "none") changes.push({ op: "set-pilot", projectId: "p1", pilot: { sessionId: "pilot", paused: pilot === "paused", maxSessions: 2 } });
	for (const change of changes) apply(change);
	return { apply, list: () => list };
}

/** Pilots over {@link projects}; `prompts` holds each wake sent, `inbox` the changes sessions left that the server has not applied yet, and `instances` the instance each running session runs as. */
function setup(pilot: "running" | "paused" | "none" = "running") {
	const { apply, list } = projects(pilot);
	const prompts: [string, string][] = [];
	const inbox: ProjectChange[] = [];
	const instances = new Map<string, string>();
	const hosts = new Map<string, StepHost>();
	const pilots: ProjectPilots = new ProjectPilots({
		projects: list,
		running: () => new Set(["pilot", ...instances.keys()]),
		instanceOf: sessionId => instances.get(sessionId) ?? null,
		apply,
		settle: async () => {
			for (const change of inbox.splice(0)) {
				apply(change);
				pilots.changed();
			}
		},
		prompt: async (sessionId, text) => void prompts.push([sessionId, text]),
		host: sessionId => hosts.get(sessionId) ?? null,
		checkout: async () => ({ dirty: false, merged: false }),
		end: async sessionId => (await pilots.ended(sessionId, "pilot"), true),
		active: () => true,
		now: () => Date.parse(AT),
	});
	/** Applies `changes` as one apply would, each pushing the list, then lets the queued wakes go out. */
	const tick = async (...changes: ProjectChange[]) => {
		for (const change of changes) {
			apply(change);
			pilots.changed();
		}
		await Promise.resolve();
	};
	return { pilots, prompts, tick, apply, list, inbox, instances, hosts };
}

const done = (stepId: string): ProjectChange => ({ op: "set-step", projectId: "p1", stepId, done: true });

describe("waking a project's Pilot", () => {
	test("sends one message for the steps several changes tick together, naming them and the free steps left", async () => {
		const { prompts, tick } = setup();
		await tick(done("s1"), done("s2"));
		expect(prompts).toHaveLength(1);
		const [sessionId, text] = prompts[0]!;
		expect(sessionId).toBe("pilot");
		expect(text).toStartWith("[omp-agents] Pilot of project");
		expect(text).toContain("Done: step 1 Schema (id s1); 2 Backfill (id s2).");
		expect(text).toContain("Free steps: 3 Cut over (id s3).");
	});

	test("wakes once per step, even when it is unticked and ticked again", async () => {
		const { prompts, tick } = setup();
		await tick(done("s1"));
		await tick({ op: "set-step", projectId: "p1", stepId: "s1", done: false });
		await tick(done("s1"));
		expect(prompts).toHaveLength(1);
	});

	test("tells the Pilot to sum up and end once every step is done", async () => {
		const { prompts, tick } = setup();
		await tick(done("s1"), done("s2"), done("s3"));
		expect(prompts[0]?.[1]).toContain("Every step is done");
	});

	test("wakes no Pilot that is paused or missing, and wakes a resumed one", async () => {
		for (const pilot of ["paused", "none"] as const) {
			const { prompts, tick } = setup(pilot);
			await tick(done("s1"));
			expect(prompts).toEqual([]);
		}
		const { prompts, tick } = setup("paused");
		await tick({ op: "set-pilot", projectId: "p1", pilot: { sessionId: "pilot", paused: false, maxSessions: 2 } });
		expect(prompts[0]?.[1]).toContain("The user resumed the Pilot.");
	});

	test("names a step session still running only once its steps have been done for a while, so the Pilot can end it", async () => {
		const { prompts, ended, wakeAfter } = await finishedStep({ status: "working" });
		expect(ended).toEqual([]);
		expect(prompts[0]).not.toContain("Still running");
		// Session `busy` finishes on this wake, so only `finished` has lingered.
		expect(await wakeAfter(LINGER_MS)).toContain("Still running though every step it took is done: session finished.");
	});

	test("does not name a finished step session on a wake just before it has lingered", async () => {
		const { wakeAfter } = await finishedStep({ status: "working" });
		expect(await wakeAfter(LINGER_MS - 1)).not.toContain("Still running");
	});
});

/** A step session at rest with its work landed, which {@link finishedStep} changes by `host`. */
const REST: StepHost = { sessionId: "finished", cwd: "/code/api", worktree: "/code/api-wt/schema", branch: null, land: { stage: "landed", returns: [] }, requests: [], status: "idle", turnWaits: false, agents: [], scheduledCheck: null };

/**
 * Session `finished` claims step `s1`, and `s3` too when `unticked`, `busy` claims `s2`, then `s1` turns done; `finished`
 * runs as `host` over {@link REST} in a checkout as `checkout` says. Returns the wakes sent, the sessions the dashboard
 * ended, the project's log, and `wakeAfter`, which turns `s2` done `ms` later and returns that wake.
 */
async function finishedStep(host: Partial<StepHost>, checkout: CheckoutState = { dirty: false, merged: false }, unticked = false) {
	const { apply, list } = projects();
	const prompts: string[] = [];
	const ended: string[] = [];
	const running = new Set(["pilot", "finished", "busy"]);
	let woken = Promise.withResolvers<void>();
	let now = Date.parse(AT);
	const pilots: ProjectPilots = new ProjectPilots({
		projects: list,
		running: () => running,
		instanceOf: sessionId => (running.has(sessionId) ? sessionId : null),
		apply,
		settle: async () => {},
		prompt: async (_, text) => {
			prompts.push(text);
			woken.resolve();
		},
		host: sessionId => (sessionId === "finished" ? { ...REST, ...host } : null),
		checkout: async () => checkout,
		end: async sessionId => {
			ended.push(sessionId);
			running.delete(sessionId);
			await pilots.ended(sessionId, "pilot");
			return true;
		},
		active: () => true,
		now: () => now,
	});
	apply({ op: "join", projectId: "p1", sessionId: "finished" });
	apply({ op: "claim-steps", projectId: "p1", stepIds: unticked ? ["s1", "s3"] : ["s1"], sessionId: "finished" });
	apply({ op: "claim-steps", projectId: "p1", stepIds: ["s2"], sessionId: "busy" });
	apply(done("s1"));
	pilots.changed();
	await woken.promise;
	const wakeAfter = async (ms: number): Promise<string> => {
		now += ms;
		woken = Promise.withResolvers<void>();
		apply(done("s2"));
		pilots.changed();
		await woken.promise;
		return prompts.at(-1)!;
	};
	return { prompts, ended, log: list().projects[0]!.log.map(entry => entry.text), wakeAfter };
}

describe("a step session whose every step is done", () => {
	test("the dashboard ends it once it sits idle, landed, with nothing uncommitted, and the Pilot is not told to", async () => {
		const { prompts, ended, log } = await finishedStep({});
		expect(ended).toEqual(["finished"]);
		expect(log).toContain("The dashboard ended step session finished: every step it took is done and its work landed.");
		expect(prompts).toHaveLength(1);
		expect(prompts[0]).toContain("Done: step 1 Schema");
		expect(prompts[0]).not.toContain("Still running");
	});

	test("a branch merged on its default branch counts as landed without a land call", async () => {
		const { ended, prompts } = await finishedStep({ land: null }, { dirty: false, merged: true });
		expect(ended).toEqual(["finished"]);
		expect(prompts[0]).not.toContain("Still running");
	});

	test.each([
		["its checkout holds uncommitted changes", {}, { dirty: true, merged: false }],
		["its turn still runs", { status: "working" as const }, undefined],
		["a subagent of it still runs", { agents: [{ status: "running" }] as StepHost["agents"] }, undefined],
		["its work never landed", { land: { stage: "checks" as const, returns: [] } }, { dirty: false, merged: false }],
	])("stays, and the Pilot is told once it lingers, while %s", async (_, host, checkout) => {
		const { ended, log, wakeAfter } = await finishedStep(host, checkout);
		expect(ended).toEqual([]);
		expect(log.some(text => text.startsWith("The dashboard ended"))).toBe(false);
		expect(await wakeAfter(LINGER_MS)).toContain("Still running though every step it took is done: session finished.");
	});

	test("stays while a step it took is not ticked", async () => {
		const { ended, prompts } = await finishedStep({}, undefined, true);
		expect(ended).toEqual([]);
		expect(prompts[0]).not.toContain("Still running");
	});
});

describe("a session of a piloted project ending", () => {
	test("leaves the project without a Pilot, with a log line, once the Pilot ends itself, so nothing wakes it again", async () => {
		const { pilots, prompts, tick, list } = setup();
		await pilots.ended("pilot", "self");
		expect(list().projects[0]?.pilot).toBeUndefined();
		expect(list().projects[0]?.log.at(-1)?.text).toBe("The Pilot, session pilot, ended.");
		await tick(done("s1"));
		expect(prompts).toEqual([]);
	});

	test("keeps a Pilot you archived or the dashboard stopped, and still wakes it, so prompting it again keeps it driving", async () => {
		for (const cause of ["user", ...SLEEP_CAUSES] as const) {
			const { pilots, prompts, tick, list } = setup();
			await pilots.ended("pilot", cause);
			await tick(done("s1"));
			expect(list().projects[0]?.pilot?.sessionId).toBe("pilot");
			expect(prompts.map(([sessionId]) => sessionId)).toEqual(["pilot"]);
		}
	});

	test("wakes the Pilot when a step session ends before its step is done, naming the step free again", async () => {
		const { pilots, prompts, apply, list } = setup();
		apply({ op: "claim-steps", projectId: "p1", stepIds: ["s2"], sessionId: "worker" });
		await pilots.ended("worker", "self");
		await Promise.resolve();
		expect(prompts).toHaveLength(1);
		expect(prompts[0]?.[1]).toContain("Free again, as its session ended before it was done: step 2 Backfill (id s2).");
		expect(list().projects[0]?.steps[1]?.sessionId).toBeUndefined();
		expect(list().projects[0]?.pilot?.sessionId).toBe("pilot");
	});

	test("keeps the step of a session resumed while its end settled, telling the Pilot nothing, then or once the new run stops", async () => {
		for (const cause of ["merge", "user", ...SLEEP_CAUSES] as const) {
			const { pilots, prompts, apply, list, instances } = setup();
			apply({ op: "claim-steps", projectId: "p1", stepIds: ["s2"], sessionId: "worker" });
			const ending = pilots.ended("worker", cause, "i1");
			instances.set("worker", "i2");
			await ending;
			instances.delete("worker");
			pilots.check();
			await Promise.resolve();
			expect(prompts).toEqual([]);
			expect(list().projects[0]?.steps[1]?.sessionId).toBe("worker");
		}
	});

	test("frees the step of an ended session still shutting down only once it stopped, telling the Pilot once", async () => {
		const { pilots, prompts, apply, list, instances } = setup();
		apply({ op: "claim-steps", projectId: "p1", stepIds: ["s2"], sessionId: "worker" });
		instances.set("worker", "i1");
		await pilots.ended("worker", "user", "i1");
		pilots.check();
		await Promise.resolve();
		expect(prompts).toEqual([]);
		expect(list().projects[0]?.steps[1]?.sessionId).toBe("worker");
		instances.delete("worker");
		pilots.check();
		pilots.check();
		await Promise.resolve();
		expect(prompts).toHaveLength(1);
		expect(prompts[0]?.[1]).toContain("Free again, as its session ended before it was done: step 2 Backfill (id s2).");
		expect(list().projects[0]?.steps[1]?.sessionId).toBeUndefined();
	});

	test("tells the Pilot to check a freed step's PR before starting a fresh session for it", () => {
		const text = pilotKickoff(setup().list().projects[0]!, 2);
		expect(text).toContain("`gh pr list --head <its branch> --state all`");
		expect(text).toContain("if its PR merged, tick the step yourself");
		expect(text).toContain("open with auto-merge on, watch it");
		expect(text).toContain("only otherwise start a fresh session");
	});

	test("applies the changes a step session left before it ended, so a step it ticked is done, not free again", async () => {
		const { pilots, prompts, apply, list, inbox } = setup();
		apply({ op: "claim-steps", projectId: "p1", stepIds: ["s2"], sessionId: "worker" });
		inbox.push(done("s2"));
		await pilots.ended("worker", "self");
		await Promise.resolve();
		expect(prompts).toHaveLength(1);
		expect(prompts[0]?.[1]).toContain("Done: step 2 Backfill (id s2).");
		expect(prompts[0]?.[1]).not.toContain("Free again");
		expect(list().projects[0]?.steps[1]).toMatchObject({ done: true, sessionId: "worker" });
	});

	test("keeps a step with the session the dashboard stopped while idle, waking the Pilot to resume that session rather than start another", async () => {
		for (const cause of SLEEP_CAUSES) {
			const { pilots, prompts, apply } = setup();
			apply({ op: "claim-steps", projectId: "p1", stepIds: ["s2"], sessionId: "worker" });
			await pilots.ended("worker", cause);
			await Promise.resolve();
			const text = prompts[0]?.[1];
			expect(text).toContain("Its session stopped while idle, before it was done: step 2 Backfill (id s2).");
			expect(text).toContain("Held by a session that is not running: step 2 Backfill (id s2) by session worker.");
			expect(text).toContain("Free steps: 1 Schema (id s1); 3 Cut over (id s3).");
		}
	});

	test("tells a busy Pilot of a stopped session once it is free, and only if that session has not run again", async () => {
		for (const resumed of [true, false]) {
			const { pilots, prompts, apply, instances, hosts } = setup();
			apply({ op: "claim-steps", projectId: "p1", stepIds: ["s2"], sessionId: "worker" });
			hosts.set("pilot", { ...REST, sessionId: "pilot", status: "working" });
			await pilots.ended("worker", "discard");
			await Promise.resolve();
			expect(prompts).toEqual([]);
			if (resumed) instances.set("worker", "again");
			hosts.set("pilot", { ...REST, sessionId: "pilot" });
			pilots.check();
			pilots.check();
			await Promise.resolve();
			expect(prompts).toHaveLength(resumed ? 0 : 1);
			if (!resumed) expect(prompts[0]?.[1]).toContain("Its session stopped while idle, before it was done: step 2 Backfill (id s2).");
		}
	});

	test("names a step freed and a step held apart when both land in one wake", async () => {
		const { pilots, prompts, apply } = setup();
		apply({ op: "claim-steps", projectId: "p1", stepIds: ["s2"], sessionId: "worker" });
		apply({ op: "claim-steps", projectId: "p1", stepIds: ["s3"], sessionId: "sleeper" });
		await Promise.all([pilots.ended("sleeper", "discard"), pilots.ended("worker", "self")]);
		await Promise.resolve();
		expect(prompts).toHaveLength(1);
		const text = prompts[0]?.[1];
		expect(text).toContain("Free again, as its session ended before it was done: step 2 Backfill (id s2).");
		expect(text).toContain("Held by a session that is not running: step 3 Cut over (id s3) by session sleeper.");
		expect(text).toContain("Free steps: 1 Schema (id s1); 2 Backfill (id s2).");
	});

	test("wakes no Pilot for a session that ends holding no step left to do", async () => {
		const { pilots, prompts } = setup();
		await pilots.ended("worker", "user");
		await Promise.resolve();
		expect(prompts).toEqual([]);
	});

	test("wakes no one when the Pilot itself ended the step session", async () => {
		const { pilots, prompts, apply } = setup();
		apply({ op: "claim-steps", projectId: "p1", stepIds: ["s2"], sessionId: "worker" });
		await pilots.endStep("worker", "p1");
		await Promise.resolve();
		expect(prompts).toEqual([]);
	});
});

describe("starting a project's Pilot", () => {
	/** A core over {@link projects} whose `startSession` records each request and answers `answer`, and whose `promptSession` records each message; `refuse` makes it refuse `set-pilot`. */
	function core(answer: "started" | "failed" = "started", refuse = false) {
		const { apply, list } = projects();
		const started: NewSessionRequest[] = [];
		const prompts: [string, string][] = [];
		return {
			started,
			prompts,
			list,
			core: {
				startSession: async (request: NewSessionRequest) => (started.push(request), answer === "started" ? { ok: true as const, sessionId: "s-new" } : { ok: false as const, error: "No room." }),
				workspaceOf: () => null,
				promptSession: async (sessionId: string, text: string) => void prompts.push([sessionId, text]),
				value: () => list(),
				apply: (_id: "projects", change: ProjectChange) => !(refuse && change.op === "set-pilot") && apply(change),
			},
		};
	}

	test("starts a session in the Workspace with the kickoff, then makes it the Pilot keeping the cap, with its done notice on", async () => {
		const { core: pilotCore, started, list } = core();
		expect(await startPilot(pilotCore, "p1", Date.parse(AT))).toEqual({ ok: true, sessionId: "s-new" });
		expect(started[0]?.cwd).toBe("/code/api");
		expect(started[0]?.projectId).toBe("p1");
		expect(started[0]?.prompt).toContain("at most 2 step sessions");
		const project = list().projects[0];
		expect(project?.pilot).toEqual({ sessionId: "s-new", paused: false, maxSessions: 2 });
		expect(project?.notifyWhenDone).toBe(true);
		expect(project?.log.at(-1)).toEqual({ at: AT, text: "Started the Pilot, session s-new." });
	});

	test("refuses a project no open project has, starting nothing", async () => {
		const { core: pilotCore, started } = core();
		expect(await startPilot(pilotCore, "missing", Date.parse(AT))).toEqual({ ok: false, error: "No open project has that id." });
		expect(started).toEqual([]);
	});

	test("answers why the session did not start, or why it could not become the Pilot", async () => {
		expect(await startPilot(core("failed").core, "p1", Date.parse(AT))).toEqual({ ok: false, error: "No room." });
		const refused = core("started", true);
		expect(await startPilot(refused.core, "p1", Date.parse(AT))).toEqual({ ok: false, error: "The Pilot session s-new started but could not become the project's Pilot." });
		expect(refused.list().projects[0]?.pilot?.sessionId).toBe("pilot");
	});

	test("makes a session already in the project the Pilot, keeping the cap, and wakes it with the kickoff", async () => {
		const { core: pilotCore, started, prompts, list } = core();
		pilotCore.apply("projects", { op: "join", projectId: "p1", sessionId: "s-old" });
		expect(await makePilot(pilotCore, "p1", "s-old", Date.parse(AT))).toEqual({ ok: true, sessionId: "s-old" });
		expect(started).toEqual([]);
		expect(prompts).toHaveLength(1);
		expect(prompts[0]?.[0]).toBe("s-old");
		expect(prompts[0]?.[1]).toContain("at most 2 step sessions");
		const project = list().projects[0];
		expect(project?.pilot).toEqual({ sessionId: "s-old", paused: false, maxSessions: 2 });
		expect(project?.notifyWhenDone).toBe(true);
		expect(project?.log.at(-1)).toEqual({ at: AT, text: "Made session s-old the Pilot." });
	});

	test("makes no session the Pilot that is not in the project, and keeps the Pilot before when its kickoff cannot be sent", async () => {
		const outside = core();
		expect(await makePilot(outside.core, "p1", "s-elsewhere", Date.parse(AT))).toEqual({ ok: false, error: "That session is not in the project." });
		expect(outside.prompts).toEqual([]);
		const unreachable = core();
		unreachable.core.apply("projects", { op: "join", projectId: "p1", sessionId: "s-old" });
		unreachable.core.promptSession = async () => {
			throw new Error("Session gone.");
		};
		expect(await makePilot(unreachable.core, "p1", "s-old", Date.parse(AT))).toEqual({ ok: false, error: "Session s-old could not be woken as the Pilot: Session gone." });
		expect(unreachable.list().projects[0]?.pilot?.sessionId).toBe("pilot");
	});
});
