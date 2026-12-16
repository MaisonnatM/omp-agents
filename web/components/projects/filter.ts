/** Which projects the sidebar shows: those of the selected Workspace. */
import type { Project } from "../../../src/shared/projects";

/** Whether `project` shows while Workspace `workspace` is selected: every project for every Workspace (`null`), else one of that Workspace or of none. */
export const inWorkspace = (project: Project, workspace: string | null): boolean => workspace === null || project.workspace === undefined || project.workspace === workspace;
