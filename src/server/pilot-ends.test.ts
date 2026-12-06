import { describe, expect, test } from "bun:test";
import type { Project, ProjectChange } from "../shared/projects";
import { PilotEnds } from "./pilot-ends";

const AT = "2026-12-06T10:00:00.000Z";

/** Project p1 with Pilot session `pilot` and step sessions `worker` and `done`; `other` runs outside it. */
const project = (paused = false): Project => ({
	id: "p1",
	name: "Migration",
	goal: "",
	steps: [
		{ id: "s1", text: "Schema", done: true, sessionId: "done" },
		{ id: "s2", text: "Backfill", done: false, sessionId: "worker" },
	],
	decisions: [],
	log: [],
	sessionIds: ["pilot", "worker", "done"],
	createdAt: AT,
	pilot: { sessionId: "pilot", paused, maxSessions: 3 },
});

/** The end tool of the session whose instance is `caller`, each instance `i-<id>` running session `<id>`; `ended` holds each end, `logged` each change. */
function setup(caller: string, paused = false, notHere: string[] = []) {
	const ended: string[] = [];
	const logged: ProjectChange[] = [];
	const ends = new PilotEnds({
		sessionIdOf: instanceId => instanceId.replace(/^i-/, ""),
		projects: () => ({ projects: [project(paused)] }),
		running: () => new Set(["pilot", "worker", "done", "other"]),
		end: async sessionId => !notHere.includes(sessionId) && (ended.push(sessionId), true),
		apply: change => (logged.push(change), true),
		now: () => Date.parse(AT),
	});
	const call = (sessions: unknown) => ends.join(caller).rpc.tools[0]!.execute({ sessions }, { toolCallId: "c1", signal: new AbortController().signal });
	return { call, ended, logged };
}

describe("the end_sessions tool", () => {
	test("ends the Pilot's own running step sessions and logs each on the project", async () => {
		const { call, ended, logged } = setup("i-pilot");
		const answer = await call(["done", "worker"]);
		expect(ended).toEqual(["done", "worker"]);
		expect(answer).toContain("- worker: ended; any step it left undone is free again.");
		expect(logged).toContainEqual({ op: "log", projectId: "p1", at: AT, sessionId: "pilot", text: "The Pilot ended session done." });
	});

	test("refuses the Pilot itself, a session outside its project, and one this dashboard does not run, still ending the rest", async () => {
		const { call, ended } = setup("i-pilot", false, ["worker"]);
		const answer = await call(["pilot", "other", "worker", "done"]);
		expect(ended).toEqual(["done"]);
		expect(answer).toContain('- pilot: not ended: it is not a running step session of project "Migration".');
		expect(answer).toContain('- other: not ended: it is not a running step session of project "Migration".');
		expect(answer).toContain("- worker: not ended: this dashboard does not run it.");
	});

	test("refuses every call from a session that is no Pilot, or from a paused Pilot", async () => {
		await expect(setup("i-worker").call(["done"])).rejects.toThrow("Only a project's Pilot session can end other sessions");
		await expect(setup("i-pilot", true).call(["done"])).rejects.toThrow("The user paused this Pilot");
	});
});
