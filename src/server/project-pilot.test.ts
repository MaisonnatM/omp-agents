import { describe, expect, test } from "bun:test";
import { applyProjectChange, EMPTY_PROJECTS, type ProjectChange, type ProjectList } from "../shared/projects";
import type { NewSessionRequest } from "../shared/sessions";
import { ProjectPilots } from "./project-pilot";

const AT = "2026-12-05T10:00:00.000Z";

/** Pilots over a project list `changes` build, with session `pilot` its Pilot unless `paused` or `none`; `prompts` holds each wake sent. */
function setup(pilot: "running" | "paused" | "none" = "running") {
	let list: ProjectList = EMPTY_PROJECTS;
	const apply = (change: ProjectChange) => {
		const next = applyProjectChange(list, change);
		if ("error" in next) throw new Error(next.error);
		list = next.ok;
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
	const prompts: [string, string][] = [];
	const started: NewSessionRequest[] = [];
	const pilots = new ProjectPilots({
		projects: () => list,
		running: () => new Set(["pilot"]),
		apply,
		start: async request => (started.push(request as NewSessionRequest), { ok: true, instanceId: "n1", workspace: request.cwd, prompt: null }),
		sessionOf: instanceId => `s-${instanceId}`,
		workspaceOf: () => null,
		prompt: async (sessionId, text) => void prompts.push([sessionId, text]),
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
	return { pilots, prompts, started, tick, list: () => list };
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
});

describe("starting a project's Pilot", () => {
	test("starts a session in the Workspace with the kickoff, then makes it the Pilot keeping the cap", async () => {
		const { pilots, started, list } = setup();
		expect(await pilots.start("p1")).toEqual({ ok: true, sessionId: "s-n1" });
		expect(started[0]?.cwd).toBe("/code/api");
		expect(started[0]?.projectId).toBe("p1");
		expect(started[0]?.prompt).toContain("at most 2 step sessions");
		expect(list().projects[0]?.pilot).toEqual({ sessionId: "s-n1", paused: false, maxSessions: 2 });
	});

	test("refuses a project no open project has, starting nothing", async () => {
		const { pilots, started } = setup();
		expect(await pilots.start("missing")).toEqual({ ok: false, error: "No open project has that id." });
		expect(started).toEqual([]);
	});
});
