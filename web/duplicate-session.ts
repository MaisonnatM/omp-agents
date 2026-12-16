/** Finds the running session a new session's prompt would duplicate, which the New session dialog names before it starts. */
import type { RosterHost } from "../src/shared/sessions";

/** A title shorter than this matches only a whole prompt, so a short title such as "Fix CI" never claims a longer prompt that starts with it. */
const MIN_PREFIX = 20;

const normal = (text: string): string =>
	text
		.toLowerCase()
		.replace(/\s+/g, " ")
		.trim()
		.replace(/[….\s]+$/, "");

type Candidate = Pick<RosterHost, "sessionName" | "cwd" | "cwdDisplay" | "workspace"> & { firstPrompt?: string };

/**
 * The running session in workspace `cwd`, a path or its `~` display, that was started with `prompt`, or whose title is
 * `prompt` or the start of it when omp cut the title, so a new session started with that prompt would do the same work
 * again; `null` when none is.
 */
export function runningDuplicate<Host extends Candidate>(prompt: string, cwd: string, hosts: readonly Host[]): Host | null {
	const asked = normal(prompt);
	if (asked === "") return null;
	return (
		hosts.find(host => {
			if (![host.cwd, host.cwdDisplay, host.workspace?.cwd, host.workspace?.cwdDisplay].includes(cwd)) return false;
			if (host.firstPrompt !== undefined && normal(host.firstPrompt) === asked) return true;
			if (host.sessionName === null) return false;
			const title = normal(host.sessionName);
			return title === asked || (title.length >= MIN_PREFIX && asked.startsWith(title));
		}) ?? null
	);
}
