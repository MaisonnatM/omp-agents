import { describe, expect, test } from "bun:test";
import type { LinkedPullRequest } from "../shared/github";
import { applyProjectChange, type Project, type ProjectChange, type ProjectList } from "../shared/projects";
import { namesPullRequest, tickMergedSteps } from "./merged-steps";

const PR = { owner: "acme", repo: "app", number: 12 };
const AT = "2026-12-01T10:00:00.000Z";

const project = (steps: Project["steps"], overrides: Partial<Project> = {}): Project => ({
	id: "p1",
	name: "Launch",
	goal: "",
	steps,
	decisions: [],
	log: [],
	sessionIds: [],
	createdAt: AT,
	...overrides,
});

const host = (sessionId: string, pullRequests: LinkedPullRequest[]) => ({ sessionId, pullRequests });

/** `list` after the merge of `PR` ticks its steps, applying each change as the dashboard does, and refusing `refused`. */
function ticked(list: ProjectList, hosts: ReturnType<typeof host>[], refused: (change: ProjectChange) => boolean = () => false): ProjectList {
	let after = list;
	tickMergedSteps(list, hosts, PR, AT, change => {
		if (refused(change)) throw new Error("refused");
		const result = applyProjectChange(after, change);
		if (!("ok" in result)) throw new Error(result.error);
		after = result.ok;
	});
	return after;
}

describe("namesPullRequest", () => {
	test("a step names a pull request by its address or owner/repo#N, by #N only where the repository is known, never by a longer number or another repository's", () => {
		expect(namesPullRequest("Ship acme/app#12", PR, false)).toBe(true);
		expect(namesPullRequest("See https://github.com/acme/app/pull/12", PR, false)).toBe(true);
		expect(namesPullRequest("Merge #12 once approved", PR, false)).toBe(false);
		expect(namesPullRequest("Merge #12 once approved", PR, true)).toBe(true);
		expect(namesPullRequest("Merge #123", PR, true)).toBe(false);
		expect(namesPullRequest("Ship other/app#12", PR, true)).toBe(false);
		expect(namesPullRequest("https://github.com/acme/app/pull/120", PR, true)).toBe(false);
	});
});

describe("tickMergedSteps", () => {
	test("the merge ticks the step whose session opened the pull request and the step that names it, with one log line", () => {
		const list: ProjectList = {
			projects: [
				project([
					{ id: "s1", text: "Build the API", done: false, sessionId: "a" },
					{ id: "s2", text: "Docs for #12", done: false },
					{ id: "s3", text: "Release", done: false, sessionId: "b" },
				]),
			],
		};
		const after = ticked(list, [host("a", [{ ...PR, link: "submitted" }]), host("b", [{ ...PR, link: "worked" }])]);
		expect(after.projects[0]!.steps.map(step => step.done)).toEqual([true, true, false]);
		expect(after.projects[0]!.log).toEqual([{ at: AT, text: "acme/app#12 merged, so the dashboard ticked step 1 Build the API; 2 Docs for #12." }]);
	});

	test("a bare #N ticks a step only in a project one of whose sessions links the pull request", () => {
		const list: ProjectList = { projects: [project([{ id: "s1", text: "Merge #12", done: false }])] };
		expect(ticked(list, [host("a", [{ ...PR, link: "worked" }])])).toEqual(list);
		const linked: ProjectList = { projects: [project([{ id: "s1", text: "Merge #12", done: false }], { sessionIds: ["a"] })] };
		expect(ticked(linked, [host("a", [{ ...PR, link: "worked" }])]).projects[0]!.steps[0]!.done).toBe(true);
	});

	test("a step already done, an archived project, and a session that holds no step change nothing", () => {
		const list: ProjectList = {
			projects: [project([{ id: "s1", text: "Merge acme/app#12", done: true }]), project([{ id: "s2", text: "Merge acme/app#12", done: false }], { id: "p2", archivedAt: AT })],
		};
		expect(ticked(list, [host("a", [{ ...PR, link: "submitted" }])])).toEqual(list);
	});

	test("the log names only the steps it could tick", () => {
		const list: ProjectList = {
			projects: [
				project([
					{ id: "s1", text: "Merge acme/app#12", done: false },
					{ id: "s2", text: "Docs for acme/app#12", done: false },
				]),
			],
		};
		const after = ticked(list, [], change => change.op === "set-step" && change.stepId === "s1");
		expect(after.projects[0]!.steps.map(step => step.done)).toEqual([false, true]);
		expect(after.projects[0]!.log).toEqual([{ at: AT, text: "acme/app#12 merged, so the dashboard ticked step 2 Docs for acme/app#12." }]);
	});
});
