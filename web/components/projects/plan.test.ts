import { describe, expect, test } from "bun:test";
import type { ProjectStep } from "../../../src/shared/projects";
import { stepGroups, upNext } from "./plan";

const steps: ProjectStep[] = [
	{ id: "s1", text: "Schema", done: false, sessionId: "a" },
	{ id: "s2", text: "Backfill", done: false },
	{ id: "s2a", text: "Rows", done: false, parentId: "s2", sessionId: "b" },
	{ id: "s2b", text: "Indexes", done: false, parentId: "s2" },
	{ id: "s3", text: "Cut over", done: false },
];
const next = (plan: ProjectStep[], running: string[]): string | null => upNext(stepGroups(plan), new Set(running))?.step.id ?? null;

describe("Up next", () => {
	test("passes over the steps a running session works on", () => {
		expect(next(steps, [])).toBe("s1");
		expect(next(steps, ["a"])).toBe("s2a");
		expect(next(steps, ["a", "b"])).toBe("s2b");
	});

	test("passes over a whole group whose step a running session works on, and offers nothing once running sessions hold every step left", () => {
		const held = steps.map(step => (step.id === "s2" ? { ...step, sessionId: "c" } : step.id === "s3" ? { ...step, sessionId: "d" } : step));
		expect(next(held, ["a", "c"])).toBe("s3");
		expect(next(held, ["a", "c", "d"])).toBeNull();
	});

	test("offers a step whose sub-steps are all done, and none once every step is", () => {
		const subStepsDone = steps.map(step => (step.parentId === "s2" || step.id === "s1" ? { ...step, done: true } : step));
		expect(next(subStepsDone, ["b"])).toBe("s2");
		expect(next(steps.map(step => ({ ...step, done: true })), [])).toBeNull();
	});
});
