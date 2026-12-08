// The dashboard's project list as the kit's extensions read it: the file the dashboard server writes, with the changes
// still waiting in its project inbox folded in. `project` reads it for briefs and leaves its changes in the inbox;
// `end_session` reads it to refuse an end while the session holds a claimed step it has not ticked.
import { statSync } from "node:fs";
import { join } from "node:path";
import { CONFIG_DIR, inbox, readJson } from "../inbox/client";
import { type Project, type ProjectChange, projectsIn, withWaiting } from "./brief";

const LIST_FILE = join(CONFIG_DIR, "project-list.json");
/** The dashboard's project inbox, which the dashboard server applies and empties. */
export const PROJECT_INBOX = inbox<ProjectChange>(join(CONFIG_DIR, "project-inbox"));

// The list as last parsed, with the file's modification time and size then, so a read parses it again only once it changed.
let listed: { mtimeMs: number; size: number; projects: Project[] } | null = null;

/** Every project, counting the changes the dashboard has not applied yet. */
export function allProjects(): Project[] {
	const stat = statSync(LIST_FILE, { throwIfNoEntry: false });
	if (!stat) listed = null;
	else if (listed?.mtimeMs !== stat.mtimeMs || listed.size !== stat.size) listed = { mtimeMs: stat.mtimeMs, size: stat.size, projects: projectsIn(readJson(LIST_FILE)) };
	return withWaiting(listed?.projects ?? [], PROJECT_INBOX.waiting());
}
