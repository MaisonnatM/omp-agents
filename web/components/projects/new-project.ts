import type { Project } from "../../../src/shared/projects";
import { hashForProject } from "../../routing";
import type { DashboardActions } from "../dashboard-context";

/** The name a new project starts with, for you to type over. */
const NEW_PROJECT_NAME = "New project";

/** The project {@link createProject} made last, until its page takes it to select its name. */
let justCreated: string | null = null;

/**
 * Creates a project named "New project" in Workspace `workspace`, or every Workspace for `null`, and opens its page,
 * whose name field {@link takeJustCreated} selects for you to type over.
 */
export function createProject(changeModule: DashboardActions["changeModule"], workspace: string | null): void {
	const id = crypto.randomUUID();
	justCreated = id;
	changeModule("projects", { op: "create", id, name: NEW_PROJECT_NAME, goal: "", at: new Date().toISOString(), ...(workspace === null ? {} : { workspace }) });
	location.hash = hashForProject(id);
}

/** Whether project `id` is the one {@link createProject} just made; true once, for the page that opens it. */
export function takeJustCreated(id: string): boolean {
	if (id !== justCreated) return false;
	justCreated = null;
	return true;
}

/** Whether a new project was left as it was made: its default name, and no goal, steps, decisions, log, or sessions; leaving its page deletes it. */
export const isUntouched = (project: Project): boolean =>
	project.name === NEW_PROJECT_NAME && project.goal === "" && project.steps.length === 0 && project.decisions.length === 0 && project.log.length === 0 && project.sessionIds.length === 0;
