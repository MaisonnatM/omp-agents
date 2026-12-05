/**
 * The changes omp's `project_update` leaves for the projects, one JSON file per call in a directory, so the server stays
 * the only writer of the project list and a session can change any project while the dashboard is down. An agent may
 * make every change the Projects page makes but `set-pilot`, which only the page and the Pilot's start make; a malformed
 * change, `set-pilot`, or one the list refuses, is set aside whole with the reason, which the project it names logs, and
 * a file is deleted only once `apply` says its change reached the list's file.
 */
import { errorText, isNonEmpty, isObject } from "../json";
import { MAX_PROJECT_TEXT, type ProjectChange, type ProjectList, parseProjectChange } from "../shared/projects";
import { type InboxOptions, JsonInboxDir } from "./json-inbox";

/** Logs on the project `value` names, when it is in the list, that an agent's change to it was set aside, and why. Never throws. */
function logSetAside(state: () => ProjectList, apply: (change: ProjectChange) => boolean, value: unknown, why: string): void {
	if (!isObject(value) || !isNonEmpty(value.projectId)) return;
	const { projectId } = value;
	if (!state().projects.some(project => project.id === projectId)) return;
	const op = isNonEmpty(value.op) ? `${value.op} ` : "";
	const text = `An agent's ${op}change was set aside: ${why}`.replace(/\s+/g, " ").slice(0, MAX_PROJECT_TEXT);
	try {
		apply({ op: "log", projectId, at: new Date().toISOString(), ...(isNonEmpty(value.sessionId) ? { sessionId: value.sessionId } : {}), text });
	} catch (err) {
		console.error(`omp-agents: project ${projectId} could not log a change set aside: ${errorText(err)}`);
	}
}

export class ProjectsInbox extends JsonInboxDir<ProjectChange> {
	constructor(dir: string, state: () => ProjectList, apply: (change: ProjectChange) => boolean, options?: InboxOptions) {
		super(
			dir,
			{
				parse(_name, value) {
					const change = parseProjectChange(value);
					if ("ok" in change && change.ok.op !== "set-pilot") return { item: change.ok };
					const why = "ok" in change ? "only the Projects page starts, stops, or changes a project's Pilot" : change.error;
					logSetAside(state, apply, value, why);
					return { invalid: why };
				},
				apply(change) {
					try {
						return apply(change);
					} catch (err) {
						logSetAside(state, apply, change, errorText(err));
						throw err;
					}
				},
			},
			options,
		);
	}
}
