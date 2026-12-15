import { describe, expect, test } from "bun:test";
import type { Project, ProjectChange } from "../shared/projects";
import { PilotEnds } from "./pilot-ends";

const AT = "2026-12-06T10:00:00.000Z";
const LONG_ID = "01a25f0c-fad9-7743-ab31-30aead05d243";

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

/**
 * The end tool of the session whose instance is `caller`, each instance `i-<id>` running session `<id>`; `ended` holds
 * each end with the project it was for, `logged` each change. `forks` maps a session to the one it forks, and `prompts`
 * are the user's prompts in each session.
 */
function setup(caller: string, { paused = false, notHere = [] as string[], forks = {} as Record<string, string>, prompts = {} as Record<string, string[]> } = {}) {
	const ended: string[] = [];
	const endedFor: (string | null)[] = [];
	const logged: ProjectChange[] = [];
	const ends = new PilotEnds({
		sessionIdOf: instanceId => instanceId.replace(/^i-/, ""),
		projects: () => ({ projects: [project(paused)] }),
		running: () => new Set(["pilot", "worker", "done", "other", "copy", "twin", LONG_ID]),
		titleOf: sessionId => ({ other: "Rework lobby sections", copy: "Rework lobby sections" })[sessionId] ?? null,
		forkOf: sessionId => forks[sessionId] ?? null,
		prompts: sessionId => prompts[sessionId] ?? [],
		end: async (sessionId, projectId) => {
			if (sessionId === "done" && notHere.includes("offline")) throw new Error("Windows is offline, so session done there cannot be ended now");
			return !notHere.includes(sessionId) && (ended.push(sessionId), endedFor.push(projectId), true);
		},
		apply: change => (logged.push(change), true),
		now: () => Date.parse(AT),
	});
	const call = (sessions: unknown) => ends.join(caller).rpc.tools[0]!.execute({ sessions }, { toolCallId: "c1", signal: new AbortController().signal });
	return { call, ended, endedFor, logged };
}

describe("the end_sessions tool", () => {
	test("ends the Pilot's own running step sessions and logs each on the project", async () => {
		const { call, ended, endedFor, logged } = setup("i-pilot");
		const answer = await call(["done", "worker"]);
		expect(ended).toEqual(["done", "worker"]);
		expect(endedFor).toEqual(["p1", "p1"]);
		expect(answer).toContain("- worker: ended; any step it left undone is free again.");
		expect(logged).toContainEqual({ op: "log", projectId: "p1", at: AT, sessionId: "pilot", text: "The Pilot ended session done." });
	});

	test("refuses the Pilot itself, a session outside its project, and one this dashboard does not run, still ending the rest", async () => {
		const { call, ended } = setup("i-pilot", { notHere: ["worker"] });
		const answer = await call(["pilot", "other", "worker", "done"]);
		expect(ended).toEqual(["done"]);
		expect(answer).toContain('- pilot: not ended: it is not a running step session of project "Migration".');
		expect(answer).toContain('- other: not ended: it is not a running step session of project "Migration".');
		expect(answer).toContain("- worker: not ended: this dashboard does not run it.");
	});

	test("says why a session on a computer that cannot take the end did not end, still ending the rest", async () => {
		const { call, ended, logged } = setup("i-pilot", { notHere: ["offline"] });
		const answer = await call(["done", "worker"]);
		expect(ended).toEqual(["worker"]);
		expect(answer).toContain("- done: not ended: Windows is offline, so session done there cannot be ended now.");
		expect(logged.some(change => change.op === "log" && change.text.includes("done"))).toBe(false);
	});

	test("refuses every call from a paused Pilot", async () => {
		await expect(setup("i-pilot", { paused: true }).call(["done"])).rejects.toThrow("The user paused this Pilot");
	});

	test("lets a session that is no Pilot end a session the user named in its prompts, by id or by exact title, as the user", async () => {
		const { call, ended, endedFor, logged } = setup("i-worker", { prompts: { worker: ["so I can close it?", 'merge your work with "rework lobby sections" and end it, and 01a25f0c-fad9 too'] } });
		const answer = await call(["other", LONG_ID, "pilot"]);
		expect(answer).toContain("- other: ended.");
		expect(answer).toContain(`- ${LONG_ID}: ended.`);
		expect(answer).toContain("- pilot: not ended: the user named it in none of this session's recent prompts");
		expect(ended).toEqual(["other", LONG_ID]);
		expect(endedFor).toEqual([null, null]);
		expect(logged).toEqual([]);
	});

	test("lets a session that is no Pilot end a copy of its own conversation: its fork's parent, a sibling fork, or its own fork", async () => {
		const { call, ended } = setup("i-copy", { forks: { copy: "twin", other: "twin", done: "copy" } });
		expect(await call(["twin", "other", "done"])).toBe("- twin: ended.\n- other: ended.\n- done: ended.");
		expect(ended).toEqual(["twin", "other", "done"]);
	});

	test("refuses a session that is no Pilot ending a session the user did not name and that copies another conversation, itself, or one that does not run", async () => {
		const { call, ended } = setup("i-worker", { forks: { copy: "twin" }, prompts: { worker: ["end the duplicate", "move it to the other branch"] } });
		const answer = await call(["copy", "worker", "gone"]);
		expect(answer).toBe(
			[
				"- copy: not ended: the user named it in none of this session's recent prompts, and it is no copy of this conversation; ask the user to end it in the dashboard.",
				"- worker: not ended: it is this session; end it with end_session.",
				"- gone: not ended: no running session has this id.",
			].join("\n"),
		);
		expect(ended).toEqual([]);
	});
});
