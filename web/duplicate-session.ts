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

/** The first line of `text` that holds more than spaces, normalized. */
const firstLine = (text: string): string => normal(text.trim().split("\n", 1)[0] ?? "");

type Candidate = Pick<RosterHost, "sessionName" | "cwd" | "cwdDisplay" | "workspace"> & { firstPrompt?: string };

/**
 * The running session in workspace `cwd`, a path or its `~` display, that would do the same work again as a new session
 * started with `prompt`; `null` when none is. It was started with `prompt`, or with one whose first line is `prompt`'s
 * when that line is at least {@link MIN_PREFIX} long, or its title is `prompt`, `prompt`'s first line, or the start of
 * `prompt` when omp cut the title.
 */
export function runningDuplicate<Host extends Candidate>(prompt: string, cwd: string, hosts: readonly Host[]): Host | null {
	const asked = normal(prompt);
	if (asked === "") return null;
	const line = firstLine(prompt);
	return (
		hosts.find(host => {
			if (![host.cwd, host.cwdDisplay, host.workspace?.cwd, host.workspace?.cwdDisplay].includes(cwd)) return false;
			if (host.firstPrompt !== undefined && (normal(host.firstPrompt) === asked || (line.length >= MIN_PREFIX && firstLine(host.firstPrompt) === line))) return true;
			if (host.sessionName === null) return false;
			const title = normal(host.sessionName);
			return title === asked || title === line || (title.length >= MIN_PREFIX && asked.startsWith(title));
		}) ?? null
	);
}
