import { describe, expect, test } from "bun:test";
import type { Project } from "../shared/projects";
import { PilotClaims } from "./pilot-claims";

/** Project "Importer" with sessions `s-me` (the caller, instance `i1`) and `s-old`, piloted by `pilot` when given; `running` lists the running sessions, and `made` each session that got the Pilot's kickoff after becoming the Pilot. */
function setup(pilot: string | null, running: string[]) {
	const made: string[] = [];
	const project = { id: "p1", name: "Importer", steps: [], decisions: [], sessionIds: ["s-me", "s-old"], ...(pilot === null ? {} : { pilot: { sessionId: pilot, paused: false, maxSessions: 4 } }) } as unknown as Project;
	let piloted: string | undefined;
	const claims = new PilotClaims({
		sessionIdOf: instanceId => (instanceId === "i1" ? "s-me" : undefined),
		running: () => new Set(running),
		core: {
			value: () => ({ projects: [project] }),
			apply: (_id, change) => {
				if (change.op === "set-pilot") piloted = change.pilot?.sessionId;
				return true;
			},
			promptSession: async sessionId => void made.push(`${piloted}: ${sessionId}`),
		},
	});
	const call = (instanceId = "i1") => claims.join(instanceId).rpc.tools[0]!.execute({}, { toolCallId: "c1", signal: new AbortController().signal });
	return { call, made };
}

describe("the become_pilot tool", () => {
	test("makes the caller its project's Pilot when the project has none, or its Pilot no longer runs", async () => {
		for (const pilot of [null, "s-old"]) {
			const { call, made } = setup(pilot, ["s-me"]);
			expect(await call()).toContain('now the Pilot of project "Importer"');
			expect(made).toEqual(["s-me: s-me"]);
		}
	});

	test("refuses while another Pilot session runs, and when the caller is the Pilot already", async () => {
		const running = setup("s-old", ["s-me", "s-old"]);
		expect(running.call()).rejects.toThrow("Session s-old is the Pilot");
		const self = setup("s-me", ["s-me"]);
		expect(self.call()).rejects.toThrow("is the Pilot of project \"Importer\" already");
		expect([...running.made, ...self.made]).toEqual([]);
	});

	test("refuses a session the dashboard did not start", async () => {
		const { call, made } = setup(null, []);
		expect(call("i9")).rejects.toThrow("not one the dashboard started");
		expect(made).toEqual([]);
	});
});
