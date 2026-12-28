import { fromPartial } from "@total-typescript/shoehorn";
import { expect, test } from "bun:test";
import type { Project, ProjectStep } from "../../../src/shared/projects";
import type { RosterHost, ScheduledCheck } from "../../../src/shared/sessions";
import { askingSteps, pilotWait } from "./pilot-wait";

const step = (id: string, change: Partial<ProjectStep> = {}): ProjectStep => ({ id, text: id, done: false, ...change });
const project = (steps: ProjectStep[], paused = false): Project => fromPartial({ id: "p", steps, sessionIds: ["pilot"], pilot: { sessionId: "pilot", paused, maxSessions: 4 } });
const host = (sessionId: string, change: Partial<RosterHost> = {}): RosterHost => fromPartial({ sessionId, status: "idle", requests: [], turnWaits: false, agents: [], scheduledCheck: null, ...change });
const checks = (state: "pending" | "passing"): ScheduledCheck => ({ kind: "pull-request", prs: [{ pr: { owner: "o", repo: "r", number: 1 }, checks: state }] });
const taken = [step("a", { sessionId: "s1" }), step("b", { sessionId: "s2" })];

test("a stopped Pilot, or one that asks something, waits on you, even while its step sessions work", () => {
	const working = host("s1", { status: "working" });
	expect(pilotWait(project(taken, true), [working])).toBe("Waits on you to resume it");
	expect(pilotWait(project(taken), [host("pilot", { status: "needs-input" }), working])).toBe("Waits on your answer");
});

test("a step whose session asks you something is named once per session, by its sub-step, until it is done", () => {
	const nested = [step("a", { sessionId: "s1" }), step("a1", { parentId: "a", sessionId: "s1", done: true }), step("a2", { parentId: "a", sessionId: "s1" }), step("a3", { parentId: "a", sessionId: "s1" }), step("b", { sessionId: "s2" })];
	const named = (steps: ProjectStep[], hosts: RosterHost[]) => askingSteps(project(steps), hosts).map(({ step, host }) => [step.id, host.sessionId]);
	const asks = host("s1", { status: "needs-input" });
	expect(named(nested, [asks, host("s2", { status: "working" }), host("stranger", { status: "needs-input" })])).toEqual([["a2", "s1"]]);
	expect(named(nested, [host("s1"), host("s2")])).toEqual([]);
	expect(named([step("b", { sessionId: "s1", done: true })], [asks])).toEqual([]);
});

test("a step session's question, which the plan names itself, silences the wait, and one that stopped short of its step waits on you", () => {
	expect(pilotWait(project(taken), [host("s1", { status: "needs-input" }), host("s2", { status: "working" })])).toBeNull();
	expect(pilotWait(project(taken), [host("s1"), host("s2", { scheduledCheck: checks("pending") })])).toBe("Waits on you: a step session stopped before its step was done");
});

test("it waits on GitHub only while every step session under way waits on checks still running", () => {
	const waiting = host("s1", { scheduledCheck: checks("pending") });
	expect(pilotWait(project(taken), [waiting])).toBe("Waits on GitHub checks");
	expect(pilotWait(project(taken), [waiting, host("s2", { status: "working" })])).toBe("Waits for the next step done");
	expect(pilotWait(project(taken), [host("s1", { scheduledCheck: checks("passing") })])).toBe("Waits on you: a step session stopped before its step was done");
	expect(pilotWait(project(taken), [host("pilot", { scheduledCheck: checks("pending") })])).toBe("Waits on GitHub checks");
});

test("a finished plan has nothing left to start, though a step with sub-steps is itself not ticked", () => {
	expect(pilotWait(project([step("a"), step("a1", { parentId: "a", done: true })]), [])).toBe("Nothing left to start");
});

test("with steps left and no session that says why, it claims no more than what wakes it, and a session outside the project changes nothing", () => {
	expect(pilotWait(project([step("a")]), [host("pilot"), host("stranger", { status: "needs-input" })])).toBe("Waits for the next step done");
});

test("a Pilot at work, or no Pilot, waits on no one", () => {
	expect(pilotWait(project(taken), [host("pilot", { status: "working" })])).toBeNull();
	expect(pilotWait({ ...project(taken), pilot: undefined }, [])).toBeNull();
});
