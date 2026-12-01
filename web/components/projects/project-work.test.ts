import { expect, test } from "bun:test";
import type { LinkedPullRequest } from "../../../src/shared/github";
import type { PastSession, RosterHost, SessionBranch } from "../../../src/shared/sessions";
import { projectSessions } from "./project-work";

const project = { sessionIds: ["saved", "live", "forgotten"] };
const pr = (owner: string, number: number): LinkedPullRequest => ({ owner, repo: "app", number, link: "submitted" });
const host = (sessionId: string, pullRequests: LinkedPullRequest[], issues: string[], branch: SessionBranch | null = null) =>
	({ sessionId, sessionName: `${sessionId} host`, cwdDisplay: "~/code/app", pullRequests, issues, branch }) as unknown as RosterHost;
const past = (sessionId: string, pullRequests: LinkedPullRequest[], issues: string[]) => ({ sessionId, title: `${sessionId} copy`, cwdDisplay: "~/code/app", pullRequests, issues, branch: null }) as unknown as PastSession;

test("a project's sessions list the running ones first; a past or unknown one has no host and keeps its place after them", () => {
	const live = host("live", [], []);
	const sessions = projectSessions(project.sessionIds, { hosts: [live, host("elsewhere", [pr("acme", 9)], ["ENG-9"])], past: [past("saved", [], [])] });
	expect(sessions.map(({ id, name, host }) => ({ id, name, host }))).toEqual([
		{ id: "live", name: "live host", host: live },
		{ id: "saved", name: "saved copy", host: null },
		{ id: "forgotten", name: "Session", host: null },
	]);
});

test("each session keeps its own pull requests, with its branch's, its issues, and a branch other than the default", () => {
	const branch: SessionBranch = { name: "fix/login", linked: true, defaultBranch: "main", pullRequest: { owner: "acme", repo: "app", number: 5 } };
	const [live, saved] = projectSessions(project.sessionIds, {
		hosts: [host("live", [pr("acme", 1), pr("acme", 2), pr("acme", 1)], ["ENG-1", "ENG-1"], branch)],
		past: [past("saved", [pr("other", 1)], ["ENG-2"])],
	});
	expect(live).toMatchObject({
		branch: "fix/login",
		issues: ["ENG-1"],
		pullRequests: [
			{ owner: "acme", repo: "app", number: 1 },
			{ owner: "acme", repo: "app", number: 2 },
			{ owner: "acme", repo: "app", number: 5 },
		],
	});
	expect(saved).toMatchObject({ branch: null, issues: ["ENG-2"], pullRequests: [{ owner: "other", repo: "app", number: 1 }] });
});

test("a session on the default branch shows no branch", () => {
	const [live] = projectSessions(["live"], { hosts: [host("live", [], [], { name: "main", linked: false, defaultBranch: "main", pullRequest: null })], past: [] });
	expect(live?.branch).toBeNull();
});

test("a session still live is read from the roster, not from its saved copy", () => {
	const [live] = projectSessions(["live"], { hosts: [host("live", [pr("acme", 3)], [])], past: [past("live", [pr("acme", 4)], ["ENG-4"])] });
	expect(live?.pullRequests).toEqual([{ owner: "acme", repo: "app", number: 3 }]);
	expect(live?.issues).toEqual([]);
});
