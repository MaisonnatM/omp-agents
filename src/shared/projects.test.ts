import { describe, expect, test } from "bun:test";
import { applyProjectChange, EMPTY_PROJECTS, freeSteps, heldSteps, MAX_PROJECT_LOG, parseProjectChange, parseProjectList, type Project, type ProjectChange, type ProjectList, type ProjectStep, planProgress, projectState, stepGroups, stepNumbers, stepSessionsRunning, upNext } from "./projects";

function applyAll(list: ProjectList, changes: ProjectChange[]): ProjectList {
	return changes.reduce((current, change) => {
		const next = applyProjectChange(current, change);
		if ("error" in next) throw new Error(next.error);
		return next.ok;
	}, list);
}

const AT = "2026-11-20T10:00:00.000Z";
const twoProjects = applyAll(EMPTY_PROJECTS, [
	{ op: "create", id: "p1", name: "Migration", goal: "Move to Postgres", at: AT },
	{ op: "create", id: "p2", name: "Launch", goal: "", at: AT },
]);

describe("parse", () => {
	test("a change keeps only the fields its op names, trimmed", () => {
		expect(parseProjectChange({ op: "add-step", projectId: "p1", stepId: "s1", text: "  Write the schema ", extra: 1 })).toEqual({
			ok: { op: "add-step", projectId: "p1", stepId: "s1", text: "Write the schema" },
		});
	});

	test("a change missing a field, of an unknown op, or too long is refused", () => {
		expect(parseProjectChange({ op: "set-step", projectId: "p1", stepId: "s1" })).toHaveProperty("error");
		expect(parseProjectChange({ op: "delete-everything" })).toHaveProperty("error");
		expect(parseProjectChange({ op: "rename", projectId: "p1", name: "x".repeat(201) })).toHaveProperty("error");
	});

	test("the list round-trips through JSON", () => {
		expect(parseProjectList(JSON.parse(JSON.stringify(twoProjects)))).toEqual(twoProjects);
	});
});

describe("applyProjectChange", () => {
	test("a step is added, ticked, edited, and removed", () => {
		const list = applyAll(twoProjects, [
			{ op: "add-step", projectId: "p1", stepId: "s1", text: "Schema" },
			{ op: "add-step", projectId: "p1", stepId: "s2", text: "Backfill" },
			{ op: "set-step", projectId: "p1", stepId: "s1", done: true },
			{ op: "edit-step", projectId: "p1", stepId: "s2", text: "Backfill the rows" },
		]);
		expect(list.projects[0]!.steps).toEqual([
			{ id: "s1", text: "Schema", done: true },
			{ id: "s2", text: "Backfill the rows", done: false },
		]);
		expect(applyAll(list, [{ op: "remove-step", projectId: "p1", stepId: "s1" }]).projects[0]!.steps.map(step => step.id)).toEqual(["s2"]);
	});

	test("a change that changes nothing returns the same list, so a repeat writes nothing", () => {
		const list = applyAll(twoProjects, [
			{ op: "add-step", projectId: "p1", stepId: "s1", text: "Schema" },
			{ op: "set-step", projectId: "p1", stepId: "s1", done: true },
			{ op: "add-decision", projectId: "p1", text: "Use pgvector" },
			{ op: "log", projectId: "p1", at: AT, sessionId: "a", text: "Wrote the schema" },
			{ op: "join", projectId: "p1", sessionId: "a" },
			{ op: "archive", projectId: "p2", at: AT },
		]);
		const repeats: ProjectChange[] = [
			{ op: "create", id: "p1", name: "Other", goal: "", at: AT },
			{ op: "add-step", projectId: "p1", stepId: "s1", text: "Schema" },
			{ op: "set-step", projectId: "p1", stepId: "s1", done: true },
			{ op: "add-decision", projectId: "p1", text: "Use pgvector" },
			{ op: "log", projectId: "p1", at: AT, sessionId: "a", text: "Wrote the schema" },
			{ op: "join", projectId: "p1", sessionId: "a" },
			{ op: "archive", projectId: "p2", at: "2026-11-21T00:00:00.000Z" },
			{ op: "rename", projectId: "p1", name: "Migration" },
			{ op: "leave", sessionId: "nobody" },
		];
		for (const change of repeats) {
			const next = applyProjectChange(list, change);
			expect("ok" in next && next.ok).toBe(list);
		}
	});

	test("joining moves a session out of its other project, and leaving takes it out", () => {
		const joined = applyAll(twoProjects, [
			{ op: "join", projectId: "p1", sessionId: "a" },
			{ op: "join", projectId: "p2", sessionId: "a" },
		]);
		expect(joined.projects.map(project => project.sessionIds)).toEqual([[], ["a"]]);
		expect(applyAll(joined, [{ op: "leave", sessionId: "a" }]).projects.map(project => project.sessionIds)).toEqual([[], []]);
	});

	test("a change to a project or a step that does not exist is refused", () => {
		expect(applyProjectChange(twoProjects, { op: "join", projectId: "nope", sessionId: "a" })).toEqual({ error: "No project has id nope." });
		expect(applyProjectChange(twoProjects, { op: "set-step", projectId: "p1", stepId: "nope", done: true })).toEqual({ error: "Project Migration no longer has that step." });
	});

	test("archive, then restore, gives back the project as it was", () => {
		const archived = applyAll(twoProjects, [{ op: "archive", projectId: "p1", at: AT }]);
		expect(archived.projects[0]!.archivedAt).toBe(AT);
		expect(applyAll(archived, [{ op: "restore", projectId: "p1" }]).projects[0]).toEqual(twoProjects.projects[0]!);
	});
});

describe("applyProjectChange, the page's edits", () => {
	test("rename and set-goal change only that field", () => {
		const list = applyAll(twoProjects, [
			{ op: "rename", projectId: "p1", name: "Postgres move" },
			{ op: "set-goal", projectId: "p2", goal: "Ship v1" },
		]);
		expect(list.projects.map(({ name, goal }) => ({ name, goal }))).toEqual([
			{ name: "Postgres move", goal: "Move to Postgres" },
			{ name: "Launch", goal: "Ship v1" },
		]);
	});

	test("a decision is added once, after the others, and removed by its text", () => {
		const list = applyAll(twoProjects, [
			{ op: "add-decision", projectId: "p1", text: "Use pgvector" },
			{ op: "add-decision", projectId: "p1", text: "Keep MySQL read-only" },
			{ op: "add-decision", projectId: "p1", text: "Use pgvector" },
		]);
		expect(list.projects[0]!.decisions).toEqual(["Use pgvector", "Keep MySQL read-only"]);
		const removed = applyAll(list, [{ op: "remove-decision", projectId: "p1", text: "Use pgvector" }]);
		expect(removed.projects[0]!.decisions).toEqual(["Keep MySQL read-only"]);
		expect(applyProjectChange(removed, { op: "remove-decision", projectId: "p1", text: "Use pgvector" })).toEqual({ ok: removed });
	});

	test("log lines append oldest first, a line the page wrote has no session, and the same text at another time is a new line", () => {
		const list = applyAll(twoProjects, [
			{ op: "log", projectId: "p1", at: AT, sessionId: "a", text: "Wrote the schema" },
			{ op: "log", projectId: "p1", at: AT, text: "Reviewed it" },
			{ op: "log", projectId: "p1", at: "2026-11-21T10:00:00.000Z", sessionId: "a", text: "Wrote the schema" },
		]);
		expect(list.projects[0]!.log).toEqual([
			{ at: AT, sessionId: "a", text: "Wrote the schema" },
			{ at: AT, text: "Reviewed it" },
			{ at: "2026-11-21T10:00:00.000Z", sessionId: "a", text: "Wrote the schema" },
		]);
		expect(parseProjectChange({ op: "log", projectId: "p1", at: AT, sessionId: "", text: "x" })).toHaveProperty("error");
	});

	test("editing a missing step is refused, removing one changes nothing, and any change to a missing project is refused", () => {
		expect(applyProjectChange(twoProjects, { op: "edit-step", projectId: "p1", stepId: "nope", text: "x" })).toEqual({ error: "Project Migration no longer has that step." });
		expect(applyProjectChange(twoProjects, { op: "remove-step", projectId: "p1", stepId: "nope" })).toEqual({ ok: twoProjects });
		for (const change of [
			{ op: "rename", projectId: "nope", name: "x" },
			{ op: "set-goal", projectId: "nope", goal: "x" },
			{ op: "archive", projectId: "nope", at: AT },
			{ op: "restore", projectId: "nope" },
			{ op: "add-step", projectId: "nope", stepId: "s1", text: "x" },
			{ op: "add-decision", projectId: "nope", text: "x" },
			{ op: "log", projectId: "nope", at: AT, text: "x" },
		] satisfies ProjectChange[])
			expect(applyProjectChange(twoProjects, change)).toEqual({ error: "No project has id nope." });
	});

	test("restoring an open project changes nothing", () => {
		expect(applyProjectChange(twoProjects, { op: "restore", projectId: "p1" })).toEqual({ ok: twoProjects });
	});
});

describe("sub-steps", () => {
	const nested = applyAll(twoProjects, [
		{ op: "add-step", projectId: "p1", stepId: "s1", text: "Schema" },
		{ op: "add-step", projectId: "p1", stepId: "s2", text: "Backfill" },
		{ op: "add-step", projectId: "p1", stepId: "s1a", text: "Tables", parentId: "s1" },
		{ op: "add-step", projectId: "p1", stepId: "s1b", text: "Indexes", parentId: "s1" },
	]);
	const steps = nested.projects[0]!.steps;

	test("a sub-step lands after its parent's last sub-step and is numbered under it", () => {
		expect(steps.map(step => step.id)).toEqual(["s1", "s1a", "s1b", "s2"]);
		expect([...stepNumbers(steps).values()]).toEqual(["1", "1.1", "1.2", "2"]);
	});

	test("a plan nests two levels at most, and a sub-step needs a parent that exists", () => {
		expect(applyProjectChange(nested, { op: "add-step", projectId: "p1", stepId: "x", text: "Deeper", parentId: "s1a" })).toEqual({ error: expect.stringContaining("two levels at most") });
		expect(applyProjectChange(nested, { op: "add-step", projectId: "p1", stepId: "x", text: "Orphan", parentId: "gone" })).toEqual({ error: expect.stringContaining("gone") });
	});

	test("removing a step removes its sub-steps", () => {
		expect(applyAll(nested, [{ op: "remove-step", projectId: "p1", stepId: "s1" }]).projects[0]!.steps.map(step => step.id)).toEqual(["s2"]);
	});

	test("a sub-step's parent survives the file's round trip", () => {
		expect(parseProjectList(JSON.parse(JSON.stringify(nested)))).toEqual(nested);
		expect(parseProjectChange({ op: "add-step", projectId: "p1", stepId: "x", text: "Tables", parentId: "s1" })).toEqual({ ok: { op: "add-step", projectId: "p1", stepId: "x", text: "Tables", parentId: "s1" } });
	});
});

describe("workspace, delete, restore-steps, claim-steps, and the log cap", () => {
	const nested = applyAll(twoProjects, [
		{ op: "add-step", projectId: "p1", stepId: "s1", text: "Schema" },
		{ op: "add-step", projectId: "p1", stepId: "s1a", text: "Tables", parentId: "s1" },
		{ op: "add-step", projectId: "p1", stepId: "s1b", text: "Indexes", parentId: "s1" },
		{ op: "add-step", projectId: "p1", stepId: "s2", text: "Backfill" },
		{ op: "add-step", projectId: "p1", stepId: "s3", text: "Cut over" },
		{ op: "set-step", projectId: "p1", stepId: "s1a", done: true },
		{ op: "claim-steps", projectId: "p1", stepIds: ["s1b"], sessionId: "a" },
	]);
	const ids = (list: ProjectList) => list.projects[0]!.steps.map(step => step.id);

	test("a project is created in a Workspace, moved to another, and cleared to every Workspace", () => {
		const created = applyAll(EMPTY_PROJECTS, [{ op: "create", id: "p1", name: "Migration", goal: "", at: AT, workspace: "/code/app" }]);
		expect(created.projects[0]!.workspace).toBe("/code/app");
		const moved = applyAll(created, [{ op: "set-workspace", projectId: "p1", workspace: "/code/api" }]);
		expect(moved.projects[0]!.workspace).toBe("/code/api");
		const cleared = applyAll(moved, [{ op: "set-workspace", projectId: "p1", workspace: null }]);
		expect("workspace" in cleared.projects[0]!).toBe(false);
		expect(applyProjectChange(cleared, { op: "set-workspace", projectId: "p1", workspace: null })).toEqual({ ok: cleared });
		expect(parseProjectChange({ op: "set-workspace", projectId: "p1", workspace: null })).toEqual({ ok: { op: "set-workspace", projectId: "p1", workspace: null } });
		expect(parseProjectList(JSON.parse(JSON.stringify(created)))).toEqual(created);
	});

	test("delete removes the project, and deleting a missing one changes nothing", () => {
		const deleted = applyAll(twoProjects, [{ op: "delete", projectId: "p1" }]);
		expect(deleted.projects.map(project => project.id)).toEqual(["p2"]);
		expect(applyProjectChange(deleted, { op: "delete", projectId: "p1" })).toEqual({ ok: deleted });
	});

	test("removed steps come back where they were, as they were, once", () => {
		const project = nested.projects[0]!;
		const index = project.steps.findIndex(step => step.id === "s1");
		const removed = project.steps.filter(step => step.id === "s1" || step.parentId === "s1");
		const without = applyAll(nested, [{ op: "remove-step", projectId: "p1", stepId: "s1" }]);
		const restore: ProjectChange = { op: "restore-steps", projectId: "p1", index, steps: removed };
		const back = applyAll(without, [restore]);
		expect(back).toEqual(nested);
		expect(applyProjectChange(back, restore)).toEqual({ ok: back });
		const subStep = project.steps.find(step => step.id === "s1b")!;
		const lone = applyAll(nested, [{ op: "remove-step", projectId: "p1", stepId: "s1b" }]);
		expect(applyAll(lone, [{ op: "restore-steps", projectId: "p1", index: 2, steps: [subStep] }])).toEqual(nested);
		expect(ids(applyAll(lone, [{ op: "restore-steps", projectId: "p1", index: 99, steps: [subStep] }]))).toEqual(["s1", "s1a", "s1b", "s2", "s3"]);
	});

	test("restore-steps refuses a sub-step whose parent is missing or is a sub-step", () => {
		const without = applyAll(nested, [{ op: "remove-step", projectId: "p1", stepId: "s1" }]);
		expect(applyProjectChange(without, { op: "restore-steps", projectId: "p1", index: 0, steps: [{ id: "s1a", text: "Tables", done: true, parentId: "s1" }] })).toEqual({ error: expect.stringContaining("s1") });
		expect(applyProjectChange(nested, { op: "restore-steps", projectId: "p1", index: 0, steps: [{ id: "x", text: "Deeper", done: false, parentId: "s1a" }] })).toEqual({ error: expect.stringContaining("two levels at most") });
	});

	test("claim-steps names the session on each step it knows, and a repeat changes nothing", () => {
		expect(nested.projects[0]!.steps.find(step => step.id === "s1b")?.sessionId).toBe("a");
		const claimed = applyAll(nested, [{ op: "claim-steps", projectId: "p1", stepIds: ["s2", "s3", "gone"], sessionId: "b" }]);
		expect(claimed.projects[0]!.steps.map(step => step.sessionId)).toEqual([undefined, undefined, "a", "b", "b"]);
		expect(applyProjectChange(claimed, { op: "claim-steps", projectId: "p1", stepIds: ["s2", "gone"], sessionId: "b" })).toEqual({ ok: claimed });
		expect(parseProjectList(JSON.parse(JSON.stringify(claimed)))).toEqual(claimed);
	});

	test("release-steps frees the steps a session left to do, in every project, keeps it on the steps it finished, and a repeat changes nothing", () => {
		const claimed = applyAll(nested, [
			{ op: "claim-steps", projectId: "p1", stepIds: ["s1a", "s2"], sessionId: "a" },
			{ op: "claim-steps", projectId: "p1", stepIds: ["s3"], sessionId: "b" },
		]);
		const released = applyAll(claimed, [{ op: "release-steps", sessionId: "a" }]);
		expect(released.projects[0]!.steps.map(step => step.sessionId)).toEqual([undefined, "a", undefined, undefined, "b"]);
		expect(applyProjectChange(released, { op: "release-steps", sessionId: "a" })).toEqual({ ok: released });
		expect(parseProjectChange({ op: "release-steps", sessionId: "a" })).toEqual({ ok: { op: "release-steps", sessionId: "a" } });
	});

	test("the log keeps only its newest lines", () => {
		const changes: ProjectChange[] = Array.from({ length: MAX_PROJECT_LOG + 2 }, (_, index) => ({ op: "log", projectId: "p1", at: AT, text: `Line ${index}` }));
		const log = applyAll(twoProjects, changes).projects[0]!.log;
		expect(log).toHaveLength(MAX_PROJECT_LOG);
		expect([log[0]!.text, log.at(-1)!.text]).toEqual(["Line 2", `Line ${MAX_PROJECT_LOG + 1}`]);
	});
});

const planSteps: ProjectStep[] = [
	{ id: "s1", text: "Schema", done: false, sessionId: "a" },
	{ id: "s2", text: "Backfill", done: false },
	{ id: "s2a", text: "Rows", done: false, parentId: "s2", sessionId: "b" },
	{ id: "s2b", text: "Indexes", done: false, parentId: "s2" },
	{ id: "s3", text: "Cut over", done: false },
];
const next = (plan: ProjectStep[], running: string[]): string | null => upNext(stepGroups(plan), new Set(running))?.step.id ?? null;

describe("Up next", () => {
	test("passes over the steps a running session works on", () => {
		expect(next(planSteps, [])).toBe("s1");
		expect(next(planSteps, ["a"])).toBe("s2a");
		expect(next(planSteps, ["a", "b"])).toBe("s2b");
	});

	test("passes over a whole group whose step a running session works on, and offers nothing once running sessions hold every step left", () => {
		const held = planSteps.map(step => (step.id === "s2" ? { ...step, sessionId: "c" } : step.id === "s3" ? { ...step, sessionId: "d" } : step));
		expect(next(held, ["a", "c"])).toBe("s3");
		expect(next(held, ["a", "c", "d"])).toBeNull();
	});

	test("offers a step whose sub-steps are all done, and none once every step is", () => {
		const subStepsDone = planSteps.map(step => (step.parentId === "s2" || step.id === "s1" ? { ...step, done: true } : step));
		expect(next(subStepsDone, ["b"])).toBe("s2");
		expect(next(planSteps.map(step => ({ ...step, done: true })), [])).toBeNull();
	});
});

describe("Pilot", () => {
	const pilot = { sessionId: "pilot", paused: false, maxSessions: 4 };

	test("set-pilot sets, changes, and clears the Pilot, changing nothing when it is already so, and keeps only its fields", () => {
		const on = applyAll(twoProjects, [{ op: "set-pilot", projectId: "p1", pilot }]);
		expect(on.projects[0]?.pilot).toEqual(pilot);
		expect(applyAll(on, [{ op: "set-pilot", projectId: "p1", pilot: { ...pilot } }])).toBe(on);
		const paused = applyAll(on, [{ op: "set-pilot", projectId: "p1", pilot: { ...pilot, paused: true } }]);
		expect(paused.projects[0]?.pilot?.paused).toBe(true);
		const off = applyAll(paused, [{ op: "set-pilot", projectId: "p1", pilot: null }]);
		expect(off.projects[0]).not.toHaveProperty("pilot");
		expect(applyAll(off, [{ op: "set-pilot", projectId: "p1", pilot: null }])).toBe(off);
		expect(parseProjectList(JSON.parse(JSON.stringify(on)))).toEqual(on);
		const parsed = parseProjectChange({ op: "set-pilot", projectId: "p1", pilot: { ...pilot, extra: 1 } });
		expect(applyAll(twoProjects, ["ok" in parsed ? parsed.ok : { op: "leave", sessionId: "x" }]).projects[0]?.pilot).toEqual(pilot);
	});

	test("refuses a Pilot cap outside 1 to 12", () => {
		for (const maxSessions of [0, 13, 2.5]) expect(parseProjectChange({ op: "set-pilot", projectId: "p1", pilot: { ...pilot, maxSessions } })).toHaveProperty("error");
	});

	test("counts the running sessions in the project or on its steps left, less the Pilot, and frees the steps no running session holds", () => {
		const project: Project = {
			id: "p1",
			name: "Migration",
			goal: "",
			steps: [
				{ id: "s1", text: "Schema", done: true, sessionId: "a" },
				{ id: "s2", text: "Backfill", done: false, sessionId: "b" },
				{ id: "s3", text: "Cut over", done: false, sessionId: "gone" },
				{ id: "s4", text: "Clean up", done: false },
			],
			decisions: [],
			log: [],
			sessionIds: ["pilot", "a", "c", "ended"],
			createdAt: AT,
			pilot,
		};
		const running = new Set(["pilot", "a", "b", "c"]);
		expect([...stepSessionsRunning(project, running)].toSorted()).toEqual(["a", "b", "c"]);
		expect(freeSteps(project).map(step => step.id)).toEqual(["s4"]);
		expect(heldSteps(project, running).map(step => step.id)).toEqual(["s3"]);
	});
});

describe("planProgress and projectState", () => {
	const plan: ProjectStep[] = [
		{ id: "a", text: "A", done: false },
		{ id: "a1", text: "A1", done: true, parentId: "a" },
		{ id: "a2", text: "A2", done: false, parentId: "a", sessionId: "s1" },
		{ id: "b", text: "B", done: true },
	];
	const project = (steps: ProjectStep[], extra: Partial<Project> = {}): Project => ({ id: "p", name: "P", goal: "", steps, decisions: [], log: [], sessionIds: [], createdAt: AT, ...extra });

	test("a step with sub-steps counts once per sub-step, not once more for itself", () => {
		expect(planProgress(plan)).toEqual({ done: 2, total: 3 });
		expect(planProgress([])).toEqual({ done: 0, total: 0 });
	});

	test("a project runs while a session on it or on a step runs, stalls with steps left and none running, and is done once every step is", () => {
		expect(projectState(project(plan), new Set(["s1"]))).toBe("running");
		expect(projectState(project(plan, { sessionIds: ["s2"] }), new Set(["s2"]))).toBe("running");
		expect(projectState(project(plan), new Set())).toBe("stalled");
		expect(projectState(project(plan.map(step => ({ ...step, done: true }))), new Set())).toBe("done");
		expect(projectState(project([]), new Set())).toBe("idle");
		expect(projectState(project(plan, { archivedAt: AT }), new Set(["s1"]))).toBe("archived");
	});
});
