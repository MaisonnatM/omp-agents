/** The Projects module's server half: the project list, the inbox the starter kit's `project_update` leaves changes in, and the route that starts or makes a project's Pilot.. */
import { join } from "node:path";
import { isNonEmpty, isObject } from "./json";
import type { StoredModule } from "./modules";
import { configDir } from "./paths";
import { fail } from "./server/http";
import { makePilot, startPilot } from "./server/project-pilot";
import { ProjectsFile } from "./server/projects-file";
import { ProjectsInbox } from "./server/projects-inbox";
import { parseProjectChange, type ProjectChange, type ProjectList } from "./shared/projects";

/** The projects; not `projects.json`, which an older version kept the workspaces in and the server still moves at startup. */
const PROJECTS_FILE = join(configDir, "project-list.json");
/** Where the starter kit's project tools leave their changes, one JSON file each, so the server stays the only writer of {@link PROJECTS_FILE}. */
const PROJECTS_INBOX = join(configDir, "project-inbox");

export const PROJECTS_MODULE: StoredModule<"projects", ProjectList, ProjectChange> = {
	id: "projects",
	store: {
		open: () => new ProjectsFile(PROJECTS_FILE),
		parse(value) {
			const change = parseProjectChange(value);
			return "ok" in change ? change.ok : null;
		},
		inbox: (state, apply, options) => new ProjectsInbox(PROJECTS_INBOX, state, apply, options),
	},
	/**
	 * `GET /api/projects` answers the project list, plans included, which another computer's dashboard paired with this
	 * one reads through its device key; `POST /api/projects/pilot`, with `{ projectId }`, starts a new Pilot session for
	 * that project, or, with a `sessionId` too, makes that session of the project its Pilot, and answers `PilotStart`.
	 */
	routes: ({ get, write }, core) => ({
		"/api/projects": { GET: get(() => Response.json(core.value("projects"))) },
		"/api/projects/pilot": {
			POST: write(
				body => {
					if (!isObject(body) || !isNonEmpty(body.projectId)) return fail(400, "Name the project as projectId.");
					const { projectId, sessionId } = body;
					if (sessionId === undefined) return { projectId, sessionId };
					return isNonEmpty(sessionId) ? { projectId, sessionId } : fail(400, "Name the session as sessionId, or leave it out.");
				},
				({ projectId, sessionId }) => (sessionId === undefined ? startPilot(core, projectId, Date.now()) : makePilot(core, projectId, sessionId, Date.now())),
			),
		},
	}),
};
