/** What a project's sessions are and touched, which its page lists. */
import { type PullRequest, uniquePullRequests } from "../../../src/shared/github";
import type { RosterHost } from "../../../src/shared/sessions";
import { hostLabel, type KnownSessions, pastLabel } from "../../labels";

/** A session of a project, read once from the roster: its live host while it runs, else its saved copy, or neither once the dashboard forgets it. */
export interface ProjectSession {
	id: string;
	name: string;
	/** Its live host; `null` once it ended. */
	host: RosterHost | null;
	/** The branch it works on, `null` when none or the repository's default branch. */
	branch: string | null;
	/** The Linear issues it links. */
	issues: string[];
	/** The pull requests it links and its branch heads, each once. */
	pullRequests: PullRequest[];
}

/** A project's sessions `sessionIds`, the running ones first, each part in the project's order, from every live and past session; a session still live is read from the roster, not from its saved copy. */
export function projectSessions(sessionIds: readonly string[], { hosts, past }: KnownSessions): ProjectSession[] {
	const live = new Map(hosts.map(host => [host.sessionId, host]));
	const saved = new Map(past.map(session => [session.sessionId, session]));
	const sessions = sessionIds.map((id): ProjectSession => {
		const host = live.get(id) ?? null;
		const copy = host ? undefined : saved.get(id);
		const facts = host ?? copy;
		const branch = facts?.branch ?? null;
		const name = host ? hostLabel(host) : copy ? pastLabel(copy) : "Session";
		return {
			id,
			name,
			host,
			branch: branch && branch.name !== branch.defaultBranch ? branch.name : null,
			issues: [...new Set(facts?.issues ?? [])],
			pullRequests: uniquePullRequests([...(facts?.pullRequests ?? []), ...(branch?.pullRequest ? [branch.pullRequest] : [])]),
		};
	});
	return [...sessions.filter(session => session.host !== null), ...sessions.filter(session => session.host === null)];
}
