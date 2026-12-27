/**
 * Settings sync's Projects item: each project as every machine keeps it, with its name, goal, decisions, archive time,
 * Workspace, and plan. A project's sessions, its log, and who works on each step name this machine's sessions, so they
 * stay here.
 */
import { arrayOf, decoder, fields, type Guard, isNonEmpty, isString, optional } from "./json";
import { isProjectStep, type Project, type ProjectList, type ProjectStep } from "./shared/projects";

/** A step as sync carries it: without the session working on it. */
export type CarriedStep = Omit<ProjectStep, "sessionId">;

export interface CarriedProject {
	id: string;
	name: string;
	goal: string;
	decisions: string[];
	createdAt: string;
	archivedAt?: string;
	workspace?: string;
	steps: CarriedStep[];
}

const isCarriedProject: Guard<CarriedProject> = fields<CarriedProject>({
	id: isNonEmpty,
	name: isNonEmpty,
	goal: isString,
	decisions: arrayOf(isString),
	createdAt: isNonEmpty,
	archivedAt: optional(isNonEmpty),
	workspace: optional(isNonEmpty),
	steps: arrayOf(isProjectStep),
});

const decodeProjects = decoder<CarriedProject[]>(arrayOf(isCarriedProject));

/** The projects `value` holds, or `null` when it holds anything else, repeats a project or a step id, or nests a step under one that is no top-level step of its project. */
export function parseProjects(value: unknown): CarriedProject[] | null {
	const projects = decodeProjects(value);
	if (!projects) return null;
	if (new Set(projects.map(project => project.id)).size !== projects.length) return null;
	for (const { steps } of projects) {
		if (new Set(steps.map(step => step.id)).size !== steps.length) return null;
		const topSteps = new Set(steps.filter(step => step.parentId === undefined).map(step => step.id));
		if (steps.some(step => step.parentId !== undefined && !topSteps.has(step.parentId))) return null;
	}
	return projects;
}

/** The projects of `list` as sync carries them, in the list's order. */
export function portableProjects(list: ProjectList): CarriedProject[] {
	return list.projects.map(({ id, name, goal, decisions, createdAt, archivedAt, workspace, steps }) => ({
		id,
		name,
		goal,
		decisions,
		createdAt,
		...(archivedAt === undefined ? {} : { archivedAt }),
		...(workspace === undefined ? {} : { workspace }),
		steps: steps.map(({ sessionId: _, ...step }) => step),
	}));
}

/** `list` with exactly `projects` as its projects, each keeping the sessions, the log, the steps' sessions, the Pilot, and the notice when done this machine had in it; the same object when nothing changes. */
export function withProjects(list: ProjectList, projects: readonly CarriedProject[]): ProjectList {
	const here = new Map(list.projects.map(project => [project.id, project]));
	const next: ProjectList = {
		projects: projects.map((carried): Project => {
			const local = here.get(carried.id);
			const working = new Map(local?.steps.flatMap(step => (step.sessionId ? [[step.id, step.sessionId]] : [])));
			// Only the remote's session is dropped, so a field a step gains later is carried too.
			const steps = (carried.steps as ProjectStep[]).map(({ sessionId: _, ...step }): ProjectStep => {
				const sessionId = working.get(step.id);
				return { ...step, ...(sessionId ? { sessionId } : {}) };
			});
			return {
				...carried,
				steps,
				log: local?.log ?? [],
				sessionIds: local?.sessionIds ?? [],
				...(local?.pilot ? { pilot: local.pilot } : {}),
				...(local?.notifyWhenDone ? { notifyWhenDone: true } : {}),
			};
		}),
	};
	return Bun.deepEquals(next, list) ? list : next;
}
