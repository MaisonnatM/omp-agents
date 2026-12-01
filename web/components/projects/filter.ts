/** Which projects a page or the sidebar shows: those of the selected Workspace, and those a search finds. */
import { everyWord } from "../../../src/shared/every-word";
import type { Project } from "../../../src/shared/projects";

/** Whether `project` shows while Workspace `workspace` is selected: every project for every Workspace (`null`), else one of that Workspace or of none. */
export const inWorkspace = (project: Project, workspace: string | null): boolean => workspace === null || project.workspace === undefined || project.workspace === workspace;

/** A test of whether a project's name, goal, steps, decisions, or log hold every word of `query`; a blank query matches every project. */
export function projectSearch(query: string): (project: Project) => boolean {
	const matches = everyWord(query);
	return project => matches([project.name, project.goal, ...project.steps.map(step => step.text), ...project.decisions, ...project.log.map(entry => entry.text)].join("\n"));
}
