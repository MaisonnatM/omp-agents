import { describe, expect, test } from "bun:test";
import { applyProjectChange, type Project as DashboardProject, EMPTY_PROJECTS, MAX_PROJECT_LOG, MAX_PROJECT_NAME, MAX_PROJECT_TEXT, type ProjectChange as DashboardChange, type ProjectList } from "../../src/shared/projects";
import { briefText, findDecision, findProject, findStep, listText, MAX_LOG, MAX_NAME, MAX_TEXT, nextBrief, type Project, type ProjectChange, projectOfSession, projectsIn, withWaiting } from "./agent/extensions/project/brief";

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

describe("the kit's copy of the dashboard's project list", () => {
	test("keeps the dashboard's project shape, its changes less set-pilot, which the inbox refuses, and its length limits", () => {
		const sameProject: Same<Project, Omit<DashboardProject, "createdAt">> = true;
		const sameChange: Same<ProjectChange, Exclude<DashboardChange, { op: "set-pilot" }>> = true;
		expect([sameProject, sameChange]).toEqual([true, true]);
		expect([MAX_NAME, MAX_TEXT, MAX_LOG]).toEqual([MAX_PROJECT_NAME, MAX_PROJECT_TEXT, MAX_PROJECT_LOG]);
	});

	test("folds every change as the dashboard's reducer does, leaving a refused one out", () => {
		const AT = "2026-11-20T10:00:00.000Z";
		const changes: ProjectChange[] = [
			{ op: "create", id: "p1", name: "Migration", goal: "", at: AT },
			{ op: "create", id: "p2", name: "Launch", goal: "Ship", at: AT, workspace: "/code/app" },
			{ op: "create", id: "p3", name: "Scratch", goal: "", at: AT },
			{ op: "delete", projectId: "p3" },
			{ op: "delete", projectId: "p3" },
			{ op: "set-workspace", projectId: "p1", workspace: "/code/api" },
			{ op: "set-workspace", projectId: "p2", workspace: null },
			{ op: "join", projectId: "p1", sessionId: "a" },
			{ op: "join", projectId: "p2", sessionId: "a" },
			{ op: "join", projectId: "p1", sessionId: "b" },
			{ op: "rename", projectId: "p1", name: "Postgres" },
			{ op: "set-goal", projectId: "p1", goal: "Move to Postgres" },
			{ op: "add-step", projectId: "p1", stepId: "s1", text: "Schema" },
			{ op: "add-step", projectId: "p1", stepId: "s2", text: "Backfill" },
			{ op: "add-step", projectId: "p1", stepId: "s2a", text: "Rows", parentId: "s2" },
			{ op: "add-step", projectId: "p1", stepId: "s3", text: "Cut over" },
			{ op: "set-step", projectId: "p1", stepId: "s1", done: true },
			{ op: "edit-step", projectId: "p1", stepId: "s2", text: "Backfill the rows" },
			{ op: "claim-steps", projectId: "p1", stepIds: ["s2", "gone"], sessionId: "a" },
			{ op: "remove-step", projectId: "p1", stepId: "s1" },
			{ op: "remove-step", projectId: "p1", stepId: "s2" },
			{ op: "restore-steps", projectId: "p1", index: 0, steps: [{ id: "s2", text: "Backfill the rows", done: false, sessionId: "a" }, { id: "s2a", text: "Rows", done: false, parentId: "s2" }] },
			{ op: "restore-steps", projectId: "p1", index: 0, steps: [{ id: "x", text: "Orphan", done: false, parentId: "gone" }] },
			{ op: "restore-steps", projectId: "p1", index: 9, steps: [{ id: "y", text: "Too deep", done: false, parentId: "s2a" }] },
			{ op: "add-decision", projectId: "p1", text: "Use pgvector" },
			{ op: "add-decision", projectId: "p1", text: "Keep MySQL" },
			{ op: "remove-decision", projectId: "p1", text: "Keep MySQL" },
			{ op: "log", projectId: "p1", at: AT, sessionId: "a", text: "Wrote it" },
			{ op: "log", projectId: "p1", at: AT, text: "Checked it" },
			...Array.from({ length: MAX_PROJECT_LOG }, (_, index): ProjectChange => ({ op: "log", projectId: "p1", at: AT, text: `Line ${index}` })),
			{ op: "archive", projectId: "p2", at: AT },
			{ op: "restore", projectId: "p2" },
			{ op: "archive", projectId: "p2", at: AT },
			{ op: "leave", sessionId: "b" },
			{ op: "release-steps", sessionId: "a" },
			{ op: "rename", projectId: "gone", name: "Nothing" },
			{ op: "join", projectId: "gone", sessionId: "a" },
		];
		const dashboard = changes.reduce<ProjectList>(
			(list, change) => {
				const next = applyProjectChange(list, change);
				return "ok" in next ? next.ok : list;
			},
			EMPTY_PROJECTS,
		);
		expect(withWaiting([], changes)).toEqual(dashboard.projects.map(({ createdAt: _, ...project }) => project));
	});
});

const migration: Project = {
	id: "p1",
	name: "Migration",
	goal: "Move the app to Postgres",
	steps: [
		{ id: "s1", text: "Write the schema", done: true },
		{ id: "s2", text: "Backfill the rows", done: false },
	],
	decisions: ["Use pgvector for embeddings"],
	log: Array.from({ length: 12 }, (_, index) => ({ at: `2026-11-${String(index + 1).padStart(2, "0")}T09:00:00.000Z`, sessionId: index === 11 ? "me" : "other", text: `Line ${index + 1}` })),
	sessionIds: ["me", "other"],
};
const launch: Project = { id: "p2", name: "Launch", goal: "", steps: [], decisions: [], log: [], sessionIds: [] };
const archived: Project = { ...launch, id: "p3", name: "Old", sessionIds: ["gone"], archivedAt: "2026-11-01T00:00:00.000Z" };

describe("briefText", () => {
	test("gives the goal, the plan with what is done, the decisions, and the 10 newest log lines", () => {
		const brief = briefText(migration, "me");
		expect(brief).toContain('This session is part of the project "Migration" (id p1)');
		expect(brief).toContain("Goal: Move the app to Postgres");
		expect(brief).toContain("Plan (1 of 2 done):\n1. [x] Write the schema\n2. [ ] Backfill the rows");
		expect(brief).toContain("Decisions:\n1. Use pgvector for embeddings");
		expect(brief).toContain("Latest log, oldest first (the last 10 of 12):\n- 2026-11-03 session other: Line 3");
		expect(brief).toContain("- 2026-11-12 this session: Line 12");
		expect(brief).not.toContain("Line 2\n");
		expect(brief).toContain("tick it with project_update");
	});

	test("says what an empty project lacks", () => {
		const brief = briefText(launch, "me");
		expect(brief).toContain("Goal: not set yet");
		expect(brief).toContain("Plan: no steps yet.");
		expect(brief).not.toContain("Decisions:");
		expect(brief).not.toContain("Latest log");
	});

	test("tells the Pilot session it drives the plan, and a session holding a step to report to the Pilot and end once its step lands", () => {
		const piloted: Project = { ...migration, pilot: { sessionId: "pilot", paused: false, maxSessions: 3 } };
		const pilot = briefText(piloted, "pilot");
		expect(pilot).toContain("This session is the project's Pilot");
		expect(pilot).toContain("at most 3 step sessions");
		expect(pilot).toContain("start_sessions");
		expect(pilot).toContain("with ask_for_session when the answer is for one step session");
		expect(pilot).not.toContain("claim it with project_update");
		expect(briefText({ ...piloted, pilot: { sessionId: "pilot", paused: true, maxSessions: 3 } }, "pilot")).toContain("The user paused the Pilot");
		const undone = piloted.steps.find(each => !each.done)?.id;
		const holding = (project: Project): Project => ({ ...project, steps: project.steps.map(each => (each.id === undone ? { ...each, sessionId: "me" } : each)) });
		const step = briefText(holding(piloted), "me");
		expect(step).toContain("resume_session, session pilot");
		expect(step).toContain("this session's id, me");
		expect(step).toContain("call end_session");
		expect(nextBrief(holding(migration), holding(piloted), "me")).toBe(step);
		expect(briefText(holding(migration), "me")).toContain("call end_session");
		expect(briefText(piloted, "me")).not.toContain("call end_session");
	});
});

describe("lookups", () => {
	test("a session's project is the open one that lists it, counting the changes waiting in the inbox", () => {
		const projects = [migration, launch, archived];
		expect(projectOfSession(projects, "me")?.id).toBe("p1");
		expect(projectOfSession(projects, "gone")).toBeNull();
		expect(projectOfSession(withWaiting(projects, [{ op: "join", projectId: "p2", sessionId: "me" }]), "me")?.id).toBe("p2");
		expect(projectOfSession(withWaiting(projects, [{ op: "join", projectId: "p2", sessionId: "other-session" }]), "new")).toBeNull();
		const added = withWaiting(projects, [
			{ op: "join", projectId: "p2", sessionId: "new" },
			{ op: "add-step", projectId: "p2", stepId: "s9", text: "Ship it" },
			{ op: "set-step", projectId: "p2", stepId: "s9", done: true },
		]);
		expect(projectOfSession(added, "new")?.steps).toEqual([{ id: "s9", text: "Ship it", done: true }]);
	});

	test("the project list file loses a malformed project and reads as none when unreadable", () => {
		expect(projectsIn({ projects: [launch, { id: "p9", name: "No plan" }, null] })).toEqual([launch]);
		expect(projectsIn(null)).toEqual([]);
		expect(projectsIn({ projects: "nope" })).toEqual([]);
	});

	test("a project is found by id or by name ignoring case, archived ones included", () => {
		const projects = [migration, launch, archived];
		expect(findProject(projects, "p2")).toEqual({ project: launch });
		expect(findProject(projects, " migration ")).toEqual({ project: migration });
		expect(findProject(projects, "Old")).toEqual({ project: archived });
		expect(findProject(projects, "Nope")).toEqual({ error: 'No project has the id or name "Nope"; project_list lists them.' });
		expect(findProject([migration, { ...launch, name: "Migration" }], "Migration")).toEqual({ error: 'Several projects are named "Migration"; name one by its id: p1, p2.' });
	});

	test("a decision is found by its number in the brief or its exact text", () => {
		expect(findDecision(migration, "1")).toBe("Use pgvector for embeddings");
		expect(findDecision(migration, "Use pgvector for embeddings")).toBe("Use pgvector for embeddings");
		expect(findDecision(migration, "2")).toBeNull();
	});

	test("the list gives every project, open ones first, with its id, status, progress, and goal", () => {
		expect(listText([archived, migration, launch], "me")).toBe(
			[
				"- Migration (id p1), open, this session's project, 1 of 2 steps done, goal: Move the app to Postgres",
				"- Launch (id p2), open, 0 of 0 steps done",
				"- Old (id p3), archived, 0 of 0 steps done",
			].join("\n"),
		);
		expect(listText([], "me")).toBe("There is no project yet; create one with project_update.");
	});

	test("a step is found by its number in the brief or its exact text", () => {
		expect(findStep(migration, "2")?.id).toBe("s2");
		expect(findStep(migration, "Write the schema")?.id).toBe("s1");
		expect(findStep(migration, "3")).toBeNull();
	});
});

test("a brief credits a log line with no session to the user, and names no cut when the whole log fits", () => {
	const brief = briefText({ ...launch, log: [{ at: "2026-11-20T09:00:00.000Z", text: "Picked the vendor" }] }, "me");
	expect(brief).toContain("Latest log, oldest first:\n- 2026-11-20 the user: Picked the vendor");
});

test("sub-steps fold as the dashboard's reducer folds them, and the brief numbers and finds them under their step", () => {
	const changes: ProjectChange[] = [
		{ op: "create", id: "p1", name: "Migration", goal: "", at: "2026-11-20T10:00:00.000Z" },
		{ op: "add-step", projectId: "p1", stepId: "s1", text: "Schema" },
		{ op: "add-step", projectId: "p1", stepId: "s2", text: "Backfill" },
		{ op: "add-step", projectId: "p1", stepId: "s1a", text: "Tables", parentId: "s1" },
		{ op: "add-step", projectId: "p1", stepId: "deep", text: "Too deep", parentId: "s1a" },
		{ op: "add-step", projectId: "p1", stepId: "s1b", text: "Indexes", parentId: "s1" },
	];
	const [kit] = withWaiting([], changes);
	const dashboard = changes.reduce<ProjectList>((list, change) => {
		const next = applyProjectChange(list, change);
		return "ok" in next ? next.ok : list;
	}, EMPTY_PROJECTS);
	expect(kit!.steps).toEqual(dashboard.projects[0]!.steps);
	expect(briefText(kit!, "me")).toContain("sub-step of step 2):\n1. [ ] Schema\n   1.1. [ ] Tables\n   1.2. [ ] Indexes\n2. [ ] Backfill");
	expect(findStep(kit!, "1.2")?.id).toBe("s1b");
	expect(findStep(kit!, "2")?.id).toBe("s2");
});

describe("nextBrief", () => {
	const briefed = { ...migration, steps: [...migration.steps, { id: "s3", text: "Cut over", done: false }] };

	test("gives the whole brief first, and again once the goal, the plan's steps, or the decisions changed", () => {
		expect(nextBrief(null, briefed, "me")).toBe(briefText(briefed, "me"));
		for (const changed of [
			{ ...briefed, goal: "Move to MySQL" },
			{ ...briefed, decisions: [] },
			{ ...briefed, steps: [...briefed.steps, { id: "s4", text: "Clean up", done: false }] },
			{ ...briefed, steps: briefed.steps.map(step => (step.id === "s2" ? { ...step, text: "Backfill" } : step)) },
			{ ...launch, sessionIds: ["me"] },
		])
			expect(nextBrief(briefed, changed, "me")).toBe(briefText(changed, "me"));
	});

	test("otherwise says only the steps ticked, unticked, or taken up, by number, and the log lines others added", () => {
		const now: Project = {
			...briefed,
			steps: [
				{ id: "s1", text: "Write the schema", done: false },
				{ id: "s2", text: "Backfill the rows", done: true },
				{ id: "s3", text: "Cut over", done: false, sessionId: "other" },
			],
			log: [
				...briefed.log,
				{ at: "2026-11-13T09:00:00.000Z", sessionId: "other", text: "Backfilled" },
				{ at: "2026-11-13T10:00:00.000Z", sessionId: "me", text: "Mine" },
			],
		};
		expect(nextBrief(briefed, now, "me")).toBe(
			['The project "Migration" changed since this session\'s last brief:', "Ticked: 2.", "Unticked: 1.", "Session other works on 3.", "New log lines:", "- 2026-11-13 session other: Backfilled"].join("\n"),
		);
		expect(nextBrief(briefed, { ...briefed, sessionIds: ["me"], log: [...briefed.log, { at: "2026-11-13T10:00:00.000Z", sessionId: "me", text: "Mine" }] }, "me")).toBeNull();
	});

	test("says which steps no session works on any more, once the session on them ended", () => {
		const held = { ...briefed, steps: briefed.steps.map(step => (step.id === "s3" ? { ...step, sessionId: "other" } : step)) };
		expect(nextBrief(held, briefed, "me")).toBe(['The project "Migration" changed since this session\'s last brief:', "No session works on 3 any more."].join("\n"));
	});

	test("the brief names who works on a step not done yet", () => {
		const claimed = { ...briefed, steps: briefed.steps.map(step => (step.id === "s3" ? { ...step, sessionId: "me" } : step.id === "s2" ? { ...step, sessionId: "other" } : step)) };
		expect(briefText(claimed, "me")).toContain("2. [ ] Backfill the rows (session other works on it)\n3. [ ] Cut over (this session works on it)");
	});
});
