/**
 * Projects: named efforts that span sessions and workspaces, each with a goal, a checklist plan, decisions, and a dated
 * log, which the server keeps in `project-list.json` and every session in a project reads at its start. The starter kit's
 * `templates/omp/agent/extensions/project.ts` reads the same file but cannot import `src/`, so it keeps its own copy of
 * the file's shape in `project/brief.ts`: change it with this one. See docs/architecture/projects.md.
 */
import { arrayOf, decoder, fields, type Guard, isBoolean, isNonEmpty, isObject, isSafeInteger, isString, nullable, optional, type Parsed, type Shape, tagged } from "../json";

/** A step of a plan, which keeps each sub-step right after its parent's earlier ones, so its order is the order the plan shows. */
export interface ProjectStep {
	id: string;
	text: string;
	/** More on the step than its one-line text: what it covers and when it is done; absent when it has none. */
	description?: string;
	done: boolean;
	/** The top-level step it sits under; a sub-step has none of its own, so a plan nests two levels at most. */
	parentId?: string;
	/** The session working on it: one started on the step, or one that claimed it; ending that session frees a step left to do. */
	sessionId?: string;
}

/** One dated line of a project's log, signed with the session that wrote it; one the page wrote has no session. */
export interface ProjectLogEntry {
	at: string;
	sessionId?: string;
	text: string;
}

export interface Project {
	id: string;
	name: string;
	goal: string;
	steps: ProjectStep[];
	decisions: string[];
	/** Oldest first, so a new line is appended. */
	log: ProjectLogEntry[];
	/** The sessions in the project, in the order they joined; a session is in one project at most. */
	sessionIds: string[];
	createdAt: string;
	/** When the project was archived, which drops it from the roster and from the briefs; absent while it is open. */
	archivedAt?: string;
	/** The Workspace directory it belongs to; absent, it belongs to every Workspace. */
	workspace?: string;
	/** The project's **Pilot**: the session that drives its plan to done, starting a step session per free step; absent when it has none. */
	pilot?: ProjectPilot;
	/** Whether the user asked for a notice once every step of the plan is done. */
	notifyWhenDone?: boolean;
}

/**
 * A project's **Pilot**: session `sessionId` drives the plan, starting at most `maxSessions` step sessions at once without
 * asking, and the dashboard wakes it whenever a step is done; while `paused`, it starts none and is not woken.
 */
export interface ProjectPilot {
	sessionId: string;
	paused: boolean;
	maxSessions: number;
}

/** The step sessions a Pilot runs at once unless the user picks another number. */
export const DEFAULT_PILOT_SESSIONS = 4;
/** The most step sessions a Pilot may run at once. */
export const MAX_PILOT_SESSIONS = 12;

/** What `POST /api/projects/pilot` answers: the new Pilot session, or why none started. */
export type PilotStart = { ok: true; sessionId: string } | { ok: false; error: string };

export interface ProjectList {
	projects: Project[];
}

export const EMPTY_PROJECTS: ProjectList = { projects: [] };

/**
 * A change to the projects. Each is idempotent: a step, a project, or a log line whose id or content is already there,
 * a step set to the state it is in, a join of a session already in that project, and a delete of a project already gone
 * change nothing, so a change sent twice, as a retried inbox file or a page's replay, lands once.
 */
export type ProjectChange =
	| { op: "create"; id: string; name: string; goal: string; at: string; workspace?: string }
	| { op: "rename"; projectId: string; name: string }
	| { op: "set-goal"; projectId: string; goal: string }
	| { op: "set-workspace"; projectId: string; workspace: string | null }
	| { op: "set-pilot"; projectId: string; pilot: ProjectPilot | null }
	| { op: "set-notify-when-done"; projectId: string; on: boolean }
	| { op: "archive"; projectId: string; at: string }
	| { op: "restore"; projectId: string }
	| { op: "delete"; projectId: string }
	| { op: "add-step"; projectId: string; stepId: string; text: string; parentId?: string; description?: string }
	| { op: "set-step"; projectId: string; stepId: string; done: boolean }
	| { op: "edit-step"; projectId: string; stepId: string; text: string }
	| { op: "set-step-description"; projectId: string; stepId: string; description: string }
	| { op: "remove-step"; projectId: string; stepId: string }
	| { op: "restore-steps"; projectId: string; index: number; steps: ProjectStep[] }
	| { op: "claim-steps"; projectId: string; stepIds: string[]; sessionId: string }
	| { op: "add-decision"; projectId: string; text: string }
	| { op: "remove-decision"; projectId: string; text: string }
	| { op: "log"; projectId: string; at: string; sessionId?: string; text: string }
	| { op: "join"; projectId: string; sessionId: string }
	| { op: "leave"; sessionId: string }
	| { op: "release-steps"; sessionId: string };

/** The characters a project's name holds at most. */
export const MAX_PROJECT_NAME = 200;
/** The characters a goal, a step, a decision, or a log line holds at most. */
export const MAX_PROJECT_TEXT = 4000;
/** The log lines a project keeps at most, the newest ones. */
export const MAX_PROJECT_LOG = 500;

/** A string of at most `max` characters, and one with more than white space unless `blank` allows it. */
const textUpTo =
	(max: number, blank = false): Guard<string> =>
	(value): value is string =>
		isString(value) && (blank || isNonEmpty(value)) && value.length <= max;
const isName = textUpTo(MAX_PROJECT_NAME);
const isLine = textUpTo(MAX_PROJECT_TEXT);
const isGoal = textUpTo(MAX_PROJECT_TEXT, true);

export const isProjectStep: Guard<ProjectStep> = fields<ProjectStep>({
	id: isNonEmpty,
	text: isString,
	description: optional(isString),
	done: isBoolean,
	parentId: optional(isNonEmpty),
	sessionId: optional(isNonEmpty),
});
const isPilot: Guard<ProjectPilot> = fields<ProjectPilot>({
	sessionId: isNonEmpty,
	paused: isBoolean,
	maxSessions: (value): value is number => isSafeInteger(value) && value >= 1 && value <= MAX_PILOT_SESSIONS,
});
const isLogEntry: Guard<ProjectLogEntry> = fields<ProjectLogEntry>({ at: isNonEmpty, sessionId: optional(isNonEmpty), text: isString });
const isProject: Guard<Project> = fields<Project>({
	id: isNonEmpty,
	name: isNonEmpty,
	goal: isString,
	steps: arrayOf(isProjectStep),
	decisions: arrayOf(isString),
	log: arrayOf(isLogEntry),
	sessionIds: arrayOf(isNonEmpty),
	createdAt: isNonEmpty,
	archivedAt: optional(isNonEmpty),
	workspace: optional(isNonEmpty),
	pilot: optional(isPilot),
	notifyWhenDone: optional(isBoolean),
});

/** What `project-list.json` holds, or `null` for anything else. */
export const parseProjectList = decoder<ProjectList>(fields<ProjectList>({ projects: arrayOf(isProject) }));

/** Each op's fields and the guard of each, which both checks a change and names the fields it keeps. */
const CHANGE_SHAPES: { [Op in ProjectChange["op"]]: Shape<Omit<Extract<ProjectChange, { op: Op }>, "op">> } = {
	create: { id: isNonEmpty, name: isName, goal: isGoal, at: isNonEmpty, workspace: optional(isLine) },
	rename: { projectId: isNonEmpty, name: isName },
	"set-goal": { projectId: isNonEmpty, goal: isGoal },
	"set-workspace": { projectId: isNonEmpty, workspace: nullable(isLine) },
	"set-pilot": { projectId: isNonEmpty, pilot: nullable(isPilot) },
	"set-notify-when-done": { projectId: isNonEmpty, on: isBoolean },
	archive: { projectId: isNonEmpty, at: isNonEmpty },
	restore: { projectId: isNonEmpty },
	delete: { projectId: isNonEmpty },
	"add-step": { projectId: isNonEmpty, stepId: isNonEmpty, text: isLine, parentId: optional(isNonEmpty), description: optional(isGoal) },
	"set-step": { projectId: isNonEmpty, stepId: isNonEmpty, done: isBoolean },
	"edit-step": { projectId: isNonEmpty, stepId: isNonEmpty, text: isLine },
	"set-step-description": { projectId: isNonEmpty, stepId: isNonEmpty, description: isGoal },
	"remove-step": { projectId: isNonEmpty, stepId: isNonEmpty },
	"restore-steps": { projectId: isNonEmpty, index: isSafeInteger, steps: arrayOf(isProjectStep) },
	"claim-steps": { projectId: isNonEmpty, stepIds: arrayOf(isNonEmpty), sessionId: isNonEmpty },
	"add-decision": { projectId: isNonEmpty, text: isLine },
	"remove-decision": { projectId: isNonEmpty, text: isLine },
	log: { projectId: isNonEmpty, at: isNonEmpty, sessionId: optional(isNonEmpty), text: isLine },
	join: { projectId: isNonEmpty, sessionId: isNonEmpty },
	leave: { sessionId: isNonEmpty },
	"release-steps": { sessionId: isNonEmpty },
};

const isChange = tagged<ProjectChange, "op">("op", CHANGE_SHAPES);

/** A change as a page or an agent sent it, with only the fields its `op` names, its strings trimmed, or why it is none. */
export function parseProjectChange(value: unknown): Parsed<ProjectChange, { error: string }> {
	if (!isObject(value) || typeof value.op !== "string") return { error: "A project change needs an op." };
	if (!isChange(value))
		return { error: `A project ${value.op} change is missing a field, has one of the wrong type, or one too long: a name holds at most ${MAX_PROJECT_NAME} characters, and a goal or a line at most ${MAX_PROJECT_TEXT}.` };
	const kept = Object.keys(CHANGE_SHAPES[value.op]).flatMap(key => {
		const field = (value as Record<string, unknown>)[key];
		return field === undefined ? [] : [[key, typeof field === "string" ? field.trim() : field]];
	});
	return { ok: { op: value.op, ...Object.fromEntries(kept) } as ProjectChange };
}

/** The projects the roster and the briefs show: those not archived, oldest first. */
export const openProjects = (list: ProjectList): Project[] => list.projects.filter(project => project.archivedAt === undefined);

/** The open project session `sessionId` is the Pilot of, paused or not. */
export const pilotedBy = (list: ProjectList, sessionId: string): Project | undefined => openProjects(list).find(project => project.pilot?.sessionId === sessionId);

/** `item` with `key` set to `value`, the same object when it holds that value already. */
const set = <T, K extends keyof T>(item: T, key: K, value: T[K]): T => (item[key] === value ? item : { ...item, [key]: value });

type Edit = (project: Project) => Project | { error: string };

function editProject(list: ProjectList, projectId: string, edit: Edit): Parsed<ProjectList, { error: string }> {
	const index = list.projects.findIndex(project => project.id === projectId);
	const project = list.projects[index];
	if (!project) return { error: `No project has id ${projectId}.` };
	const edited = edit(project);
	if ("error" in edited) return edited;
	if (edited === project) return { ok: list };
	return { ok: { projects: list.projects.with(index, edited) } };
}

function editStep(project: Project, stepId: string, edit: (step: ProjectStep) => ProjectStep): Project | { error: string } {
	const index = project.steps.findIndex(step => step.id === stepId);
	const step = project.steps[index];
	if (!step) return { error: `Project ${project.name} has no step ${stepId}.` };
	const edited = edit(step);
	return edited === step ? project : { ...project, steps: project.steps.with(index, edited) };
}

/** `steps` with `step` added: a top-level step at the end, a sub-step after its parent's last one; or why not, when its parent is missing or a sub-step itself. */
function withStep(steps: readonly ProjectStep[], step: ProjectStep): ProjectStep[] | { error: string } {
	if (step.parentId === undefined) return [...steps, step];
	const parent = steps.find(each => each.id === step.parentId);
	if (!parent) return { error: `No step has id ${step.parentId} to hold a sub-step.` };
	if (parent.parentId !== undefined) return { error: "A sub-step holds no steps of its own: a plan nests two levels at most." };
	const after = steps.findLastIndex(each => each.id === parent.id || each.parentId === parent.id);
	return steps.toSpliced(after + 1, 0, step);
}

/**
 * `steps` with `restored` put back verbatim at flat `index`, clamped to the plan, less any step whose id it holds
 * already; or why not, when a sub-step's parent is in neither or is a sub-step itself. Each sub-step then moves up to
 * its parent's group, the rest keeping their order, so a removed step comes back where it was.
 */
function withRestored(steps: readonly ProjectStep[], index: number, restored: readonly ProjectStep[]): readonly ProjectStep[] | { error: string } {
	const ids = new Set(steps.map(step => step.id));
	const added = restored.filter(step => !ids.has(step.id) && ids.add(step.id));
	if (added.length === 0) return steps;
	const all = steps.toSpliced(Math.min(Math.max(index, 0), steps.length), 0, ...added);
	const byId = new Map(all.map(step => [step.id, step]));
	for (const step of added) {
		if (step.parentId === undefined) continue;
		const parent = byId.get(step.parentId);
		if (!parent) return { error: `No step has id ${step.parentId} to hold a sub-step.` };
		if (parent.parentId !== undefined) return { error: "A sub-step holds no steps of its own: a plan nests two levels at most." };
	}
	return all.filter(step => step.parentId === undefined).flatMap(top => [top, ...all.filter(step => step.parentId === top.id)]);
}

/** Each step's number in the plan: `2` for its second top-level step, `2.1` for the first sub-step under that one. */
export function stepNumbers(steps: readonly ProjectStep[]): Map<string, string> {
	const numbers = new Map<string, string>();
	const subSteps = new Map<string, number>();
	let top = 0;
	for (const step of steps) {
		if (step.parentId === undefined) {
			top += 1;
			numbers.set(step.id, String(top));
			continue;
		}
		const count = (subSteps.get(step.parentId) ?? 0) + 1;
		subSteps.set(step.parentId, count);
		numbers.set(step.id, `${numbers.get(step.parentId)}.${count}`);
	}
	return numbers;
}

/** A top-level step with its sub-steps; it is complete once it and every sub-step are done. */
export interface StepGroup {
	step: ProjectStep;
	subSteps: ProjectStep[];
	done: number;
	complete: boolean;
}

/** The plan's groups in its order, the complete ones last. */
export function stepGroups(steps: readonly ProjectStep[]): StepGroup[] {
	const groups = steps
		.filter(step => step.parentId === undefined)
		.map((step): StepGroup => {
			const subSteps = steps.filter(each => each.parentId === step.id);
			const done = subSteps.filter(each => each.done).length;
			return { step, subSteps, done, complete: step.done && done === subSteps.length };
		});
	return [...groups.filter(group => !group.complete), ...groups.filter(group => group.complete)];
}

/** How much of the plan is done, counting the steps work happens on: each sub-step, and each top-level step with none, so a step split in three counts three times, not four. */
export function planProgress(steps: readonly ProjectStep[]): { done: number; total: number } {
	const parents = new Set(steps.flatMap(step => (step.parentId === undefined ? [] : [step.parentId])));
	const leaves = steps.filter(step => !parents.has(step.id));
	return { done: leaves.filter(step => step.done).length, total: leaves.length };
}

/**
 * Where a project stands, as its row on the Projects page says: archived; running while a session in it, or on one of
 * its steps, runs (`running` holds the running sessions' ids); stalled while steps are left and none runs; done once
 * every step is; idle with no plan yet.
 */
export type ProjectState = "archived" | "running" | "stalled" | "done" | "idle";

export function projectState(project: Project, running: ReadonlySet<string>): ProjectState {
	if (project.archivedAt !== undefined) return "archived";
	if (project.sessionIds.some(id => running.has(id)) || project.steps.some(step => step.sessionId !== undefined && running.has(step.sessionId))) return "running";
	const { done, total } = planProgress(project.steps);
	if (total === 0) return "idle";
	return done === total ? "done" : "stalled";
}

/**
 * The step Up next offers, in the first open group whose step no running session works on: its first sub-step left to
 * do that no running session works on, else the step itself once no sub-step is left; `running` holds the running sessions' ids.
 */
export function upNext(groups: readonly StepGroup[], running: ReadonlySet<string>): { group: StepGroup; step: ProjectStep } | null {
	const held = (step: ProjectStep): boolean => !step.done && step.sessionId !== undefined && running.has(step.sessionId);
	for (const group of groups) {
		if (group.complete || held(group.step)) continue;
		const left = group.subSteps.filter(step => !step.done);
		const step = left.length === 0 ? group.step : left.find(each => !held(each));
		if (step) return { group, step };
	}
	return null;
}

/**
 * The running sessions that count against project `project`'s Pilot cap: those in the project and those on one of its
 * steps left to do, less the Pilot session itself; `running` holds the running sessions' ids.
 */
export function stepSessionsRunning(project: Project, running: ReadonlySet<string>): Set<string> {
	const ids = new Set([...project.sessionIds, ...project.steps.flatMap(step => (!step.done && step.sessionId !== undefined ? [step.sessionId] : []))].filter(id => running.has(id)));
	if (project.pilot) ids.delete(project.pilot.sessionId);
	return ids;
}

/** How many more step sessions project `project`'s Pilot may start now, under its cap; 0 when it has no Pilot. */
export const pilotRoom = (project: Project, running: ReadonlySet<string>): number =>
	project.pilot ? Math.max(0, project.pilot.maxSessions - stepSessionsRunning(project, running).size) : 0;

/** The steps left to do that no session holds, in plan order: what a woken Pilot may start next. */
export const freeSteps = (project: Project): ProjectStep[] => project.steps.filter(step => !step.done && step.sessionId === undefined);

/** The steps left to do held by a session that is not running, such as one the dashboard stopped while idle, in plan order: the Pilot resumes that session rather than start another. */
export const heldSteps = (project: Project, running: ReadonlySet<string>): ProjectStep[] =>
	project.steps.filter(step => !step.done && step.sessionId !== undefined && !running.has(step.sessionId));

/** `list` after `change`, the same object when the change changes nothing, or why the list refuses it. */
export function applyProjectChange(list: ProjectList, change: ProjectChange): Parsed<ProjectList, { error: string }> {
	switch (change.op) {
		case "create": {
			if (list.projects.some(project => project.id === change.id)) return { ok: list };
			const project: Project = {
				id: change.id,
				name: change.name,
				goal: change.goal,
				steps: [],
				decisions: [],
				log: [],
				sessionIds: [],
				createdAt: change.at,
				...(change.workspace ? { workspace: change.workspace } : {}),
			};
			return { ok: { projects: [...list.projects, project] } };
		}
		case "rename":
			return editProject(list, change.projectId, project => set(project, "name", change.name));
		case "set-goal":
			return editProject(list, change.projectId, project => set(project, "goal", change.goal));
		case "set-workspace":
			return editProject(list, change.projectId, project => {
				if (change.workspace) return set(project, "workspace", change.workspace);
				if (project.workspace === undefined) return project;
				const { workspace: _, ...everywhere } = project;
				return everywhere;
			});
		case "set-pilot":
			return editProject(list, change.projectId, project => {
				const { pilot } = change;
				if (pilot) {
					const { sessionId, paused, maxSessions } = pilot;
					const was = project.pilot;
					return was && was.sessionId === sessionId && was.paused === paused && was.maxSessions === maxSessions ? project : { ...project, pilot: { sessionId, paused, maxSessions } };
				}
				if (project.pilot === undefined) return project;
				const { pilot: _, ...off } = project;
				return off;
			});
		case "set-notify-when-done":
			return editProject(list, change.projectId, project => {
				if (change.on) return set(project, "notifyWhenDone", true);
				if (project.notifyWhenDone === undefined) return project;
				const { notifyWhenDone: _, ...off } = project;
				return off;
			});
		case "archive":
			return editProject(list, change.projectId, project => set(project, "archivedAt", project.archivedAt ?? change.at));
		case "restore":
			return editProject(list, change.projectId, project => {
				if (project.archivedAt === undefined) return project;
				const { archivedAt: _, ...open } = project;
				return open;
			});
		case "delete":
			return { ok: list.projects.some(project => project.id === change.projectId) ? { projects: list.projects.filter(project => project.id !== change.projectId) } : list };
		case "add-step":
			return editProject(list, change.projectId, project => {
				if (project.steps.some(step => step.id === change.stepId)) return project;
				const steps = withStep(project.steps, {
					id: change.stepId,
					text: change.text,
					...(change.description ? { description: change.description } : {}),
					done: false,
					...(change.parentId ? { parentId: change.parentId } : {}),
				});
				return "error" in steps ? steps : { ...project, steps };
			});
		case "set-step":
			return editProject(list, change.projectId, project => editStep(project, change.stepId, step => set(step, "done", change.done)));
		case "edit-step":
			return editProject(list, change.projectId, project => editStep(project, change.stepId, step => set(step, "text", change.text)));
		case "set-step-description":
			return editProject(list, change.projectId, project =>
				editStep(project, change.stepId, step => {
					if (change.description) return set(step, "description", change.description);
					if (step.description === undefined) return step;
					const { description: _, ...bare } = step;
					return bare;
				}),
			);
		case "remove-step":
			return editProject(list, change.projectId, project =>
				project.steps.some(step => step.id === change.stepId) ? { ...project, steps: project.steps.filter(step => step.id !== change.stepId && step.parentId !== change.stepId) } : project,
			);
		case "restore-steps":
			return editProject(list, change.projectId, project => {
				const steps = withRestored(project.steps, change.index, change.steps);
				if ("error" in steps) return steps;
				return steps === project.steps ? project : { ...project, steps: [...steps] };
			});
		case "claim-steps": {
			const claimed = new Set(change.stepIds);
			return editProject(list, change.projectId, project => {
				if (!project.steps.some(step => claimed.has(step.id) && step.sessionId !== change.sessionId)) return project;
				return { ...project, steps: project.steps.map(step => (claimed.has(step.id) ? set(step, "sessionId", change.sessionId) : step)) };
			});
		}
		case "add-decision":
			return editProject(list, change.projectId, project => (project.decisions.includes(change.text) ? project : { ...project, decisions: [...project.decisions, change.text] }));
		case "remove-decision":
			return editProject(list, change.projectId, project =>
				project.decisions.includes(change.text) ? { ...project, decisions: project.decisions.filter(text => text !== change.text) } : project,
			);
		case "log": {
			const entry: ProjectLogEntry = { at: change.at, ...(change.sessionId ? { sessionId: change.sessionId } : {}), text: change.text };
			const same = (each: ProjectLogEntry) => each.at === entry.at && each.text === entry.text && each.sessionId === entry.sessionId;
			return editProject(list, change.projectId, project => (project.log.some(same) ? project : { ...project, log: [...project.log, entry].slice(-MAX_PROJECT_LOG) }));
		}
		case "join": {
			const target = list.projects.find(project => project.id === change.projectId);
			if (!target) return { error: `No project has id ${change.projectId}.` };
			if (target.sessionIds.includes(change.sessionId)) return { ok: list };
			const left = leave(list, change.sessionId);
			return editProject(left, change.projectId, project => ({ ...project, sessionIds: [...project.sessionIds, change.sessionId] }));
		}
		case "leave":
			return { ok: leave(list, change.sessionId) };
		case "release-steps":
			return { ok: release(list, change.sessionId) };
	}
}

/** `list` with session `sessionId` in no project, the same object when it was in none. */
function leave(list: ProjectList, sessionId: string): ProjectList {
	if (!list.projects.some(project => project.sessionIds.includes(sessionId))) return list;
	return { projects: list.projects.map(project => (project.sessionIds.includes(sessionId) ? { ...project, sessionIds: project.sessionIds.filter(id => id !== sessionId) } : project)) };
}

/** `list` with session `sessionId` on no step left to do, in every project, the same object when it held none; a done step keeps who did it. */
function release(list: ProjectList, sessionId: string): ProjectList {
	const holds = (step: ProjectStep): boolean => !step.done && step.sessionId === sessionId;
	if (!list.projects.some(project => project.steps.some(holds))) return list;
	const free = (step: ProjectStep): ProjectStep => {
		if (!holds(step)) return step;
		const { sessionId: _, ...freed } = step;
		return freed;
	};
	return { projects: list.projects.map(project => (project.steps.some(holds) ? { ...project, steps: project.steps.map(free) } : project)) };
}
