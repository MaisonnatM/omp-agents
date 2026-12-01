/** Which log lines of each project this browser has seen, so the Projects table and the sidebar mark a project whose log grew since you last opened its page. */
import { useStoredState } from "../../stored-state";
import type { Project } from "../../../src/shared/projects";

const SEEN_KEY = "omp-agents.projects-seen";

/** Each project's id to the time of the newest log line its page showed this browser. */
export type SeenProjects = Readonly<Record<string, string>>;

export function decodeSeen(raw: string | null): SeenProjects {
	try {
		const value: unknown = JSON.parse(raw ?? "{}");
		if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
		return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
	} catch {
		return {};
	}
}

/**
 * Whether `project` has log lines newer than the last one its page showed here. A project whose page you never opened is
 * unread once it has a line. Times compare as ISO strings; the log keeps its newest lines, so a count would stall at its cap.
 */
export function isUnread(project: Project, seen: SeenProjects): boolean {
	const last = project.log.at(-1)?.at;
	if (last === undefined) return false;
	const read = seen[project.id];
	return read === undefined || last > read;
}

/** The projects' seen log lines, and a function that marks `project`'s log read up to its newest line. */
export function useSeenProjects(): [SeenProjects, (project: Project) => void] {
	const [seen, setSeen] = useStoredState(SEEN_KEY, decodeSeen, JSON.stringify);
	const markRead = (project: Project): void => {
		const last = project.log.at(-1)?.at;
		if (last !== undefined && isUnread(project, seen)) setSeen(prev => ({ ...prev, [project.id]: last }));
	};
	return [seen, markRead];
}
