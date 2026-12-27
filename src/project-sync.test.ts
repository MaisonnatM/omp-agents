import { expect, test } from "bun:test";
import { parseProjects, portableProjects, withProjects } from "./project-sync";
import type { Project, ProjectList } from "./shared/projects";

const here: Project = {
	id: "p1",
	name: "Migration",
	goal: "Move to Postgres",
	steps: [
		{ id: "s1", text: "Schema", done: true, sessionId: "local" },
		{ id: "s1a", text: "Tables", done: false, parentId: "s1" },
	],
	decisions: [],
	log: [{ at: "2026-11-20T10:00:00.000Z", sessionId: "local", text: "Started" }],
	sessionIds: ["local"],
	createdAt: "2026-11-20T10:00:00.000Z",
	workspace: "/code/app",
};
const list: ProjectList = { projects: [here] };

test("sync carries the Workspace and the plan, but not who works on a step", () => {
	const carried = portableProjects(list);
	expect(carried[0]!.workspace).toBe("/code/app");
	expect(carried[0]!.steps).toEqual([
		{ id: "s1", text: "Schema", done: true },
		{ id: "s1a", text: "Tables", done: false, parentId: "s1" },
	]);
	expect(parseProjects(JSON.parse(JSON.stringify(carried)))).toEqual(carried);
});

test("a synced plan keeps this machine's sessions on its steps, its log, and its sessions", () => {
	expect(withProjects(list, portableProjects(list))).toBe(list);
	const remote = portableProjects(list).map(project => ({ ...project, steps: project.steps.map(step => ({ ...step, done: true, sessionId: "remote" })) }));
	const merged = withProjects(list, remote).projects[0]!;
	expect(merged.steps.map(step => [step.done, step.sessionId])).toEqual([
		[true, "local"],
		[true, undefined],
	]);
	expect([merged.log, merged.sessionIds]).toEqual([here.log, here.sessionIds]);
});

test("a sync that changes one step keeps every step's description and this machine's notice when done", () => {
	const described: Project = { ...here, notifyWhenDone: true, steps: here.steps.map(step => ({ ...step, description: `What ${step.text} covers` })) };
	const before: ProjectList = { projects: [described] };
	expect(withProjects(before, portableProjects(before))).toBe(before);
	const remote = portableProjects(before).map(project => ({ ...project, steps: project.steps.map(step => ({ ...step, done: true })) }));
	expect(withProjects(before, remote).projects[0]).toEqual({ ...described, steps: described.steps.map(step => ({ ...step, done: true })) });
});
