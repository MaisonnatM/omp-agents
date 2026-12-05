/** The Projects module's server half: the project list, the inbox the starter kit's `project_update` leaves changes in, and the route that starts a project's Pilot. See docs/architecture/projects.md. */
import { join } from "node:path";
import type { StoredModule } from "./modules";
import { configDir } from "./paths";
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
	/** `POST /api/projects/<id>/pilot`, with any JSON body, starts a new Pilot session for project `<id>` and answers `PilotStart`. */
	routes: ({ write }, core) => ({
		"/api/projects/:id/pilot": {
			POST: (req, server) => {
				const [, , , id] = new URL(req.url).pathname.split("/");
				return write(
					() => null,
					() => core.startPilot(decodeURIComponent(id ?? "")),
				)(req, server);
			},
		},
	}),
};
