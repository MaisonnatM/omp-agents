import { describe, expect, test } from "bun:test";
import type { Project } from "../shared/projects";
import type { UserAnswer, UserRequest } from "../shared/sessions";
import { PilotAsks } from "./pilot-asks";

/** Project p1 with Pilot session `pilot`, whose step sessions are `worker` and, its step done, `done`; `other` works outside it. */
const project = (): Project => ({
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
	createdAt: "2026-12-06T10:00:00.000Z",
	pilot: { sessionId: "pilot", paused: false, maxSessions: 3 },
});

const picks = (...selected: string[]): UserAnswer => ({ kind: "ask", answers: [{ id: "q0", selected, custom: null }] });
const QUESTION = { question: "Keep the old rows?", options: [{ label: "Keep them" }, { label: "Drop them", description: "Frees 4 GB" }] };

/** The tool of session `caller`, whose user answers `reply`; `sent` holds each prompt a session got, and `fail` refuses them all. */
function setup(reply: UserAnswer | ((projects: Project[]) => UserAnswer), { caller = "pilot", fail = false } = {}) {
	const asked: UserRequest[] = [];
	const sent: [string, string][] = [];
	let attempts = 0;
	const projects = [project()];
	const asks = new PilotAsks({
		session: sessionId => ({ sessionId, ask: async request => (asked.push(request), typeof reply === "function" ? reply(projects) : reply) }),
		projects: () => ({ projects }),
		titleOf: sessionId => (sessionId === "worker" ? "Backfill the orders" : null),
		prompt: async (sessionId, text) => {
			attempts++;
			if (fail) throw new Error("its folder is gone");
			sent.push([sessionId, text]);
		},
	});
	const call = (session: string, questions: unknown = [QUESTION]) => asks.join(caller).rpc.tools[0]!.execute({ session, questions }, { toolCallId: "c1", signal: new AbortController().signal });
	return { call, asked, sent, attempts: () => attempts };
}

describe("the ask_for_session tool", () => {
	test("names the receiving session on the card, then sends it the question and the answer once, and gives the Pilot the same answer", async () => {
		const { call, asked, sent } = setup(picks("Drop them"));
		const result = await call("worker");
		expect(asked[0]).toMatchObject({ kind: "ask", questions: [{ question: "Keep the old rows?", header: "Answer goes to Backfill the orders" }] });
		expect(sent).toHaveLength(1);
		expect(sent[0]![0]).toBe("worker");
		expect(sent[0]![1]).toContain("Question: Keep the old rows?\n\nAnswer: Drop them");
		expect(result).toContain("Question: Keep the old rows?\n\nAnswer: Drop them");
		expect(result).toContain("do not send it again");
	});

	test("sends a typed answer word for word, line breaks included", async () => {
		const typed = "Keep 2025,\n  drop the rest — « sauf les litiges »";
		const { call, sent } = setup({ kind: "ask", answers: [{ id: "q0", selected: [], custom: typed }] });
		await call("worker");
		expect(sent[0]![1]).toContain(`Answer: ${typed}`);
	});

	// A dismissed question, a stopped turn, and a wait that runs out all resolve as a cancel.
	test("sends nothing when the question is cancelled or left blank, and tells the Pilot", async () => {
		for (const reply of [{ kind: "cancel" } as const, picks()]) {
			const { call, attempts } = setup(reply);
			expect(await call("worker")).toBe("The user gave no answer, so nothing went to session worker.");
			expect(attempts()).toBe(0);
		}
	});

	test("tells the Pilot the answer and why it did not arrive when the delivery fails, without trying again", async () => {
		const { call, attempts } = setup(picks("Keep them"), { fail: true });
		const result = await call("worker");
		expect(attempts()).toBe(1);
		expect(result).toContain("Answer: Keep them");
		expect(result).toContain("did not reach session worker: its folder is gone.");
		expect(result).not.toContain("do not send it again");
	});

	test("sends nothing to a session that lost its step while the question was open", async () => {
		const { call, attempts } = setup(projects => {
			projects[0] = { ...projects[0]!, steps: projects[0]!.steps.map(step => ({ ...step, done: true })) };
			return picks("Keep them");
		});
		expect(await call("worker")).toContain("did not reach session worker");
		expect(attempts()).toBe(0);
	});

	test("asks nothing for a session outside the Pilot's steps left to do, the Pilot itself, or a caller that is no Pilot", async () => {
		const { call, asked } = setup(picks("Keep them"));
		for (const session of ["other", "done", "pilot"]) await expect(call(session)).rejects.toThrow(`Session ${session} holds no step left to do in project "Migration".`);
		expect(asked).toEqual([]);
		const step = setup(picks("Keep them"), { caller: "worker" });
		await expect(step.call("worker")).rejects.toThrow("not a project's Pilot");
		expect(step.asked).toEqual([]);
	});

	test("refuses a question with no option to pick or two alike", async () => {
		const { call, asked } = setup(picks());
		await expect(call("worker", [{ question: "Why?", options: [] }])).rejects.toThrow("needs at least one option");
		await expect(call("worker", [{ question: "Which?", options: [{ label: "A" }, { label: "A" }] }])).rejects.toThrow("two options with the same label");
		expect(asked).toEqual([]);
	});
});
