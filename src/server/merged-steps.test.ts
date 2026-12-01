import { describe, expect, test } from "bun:test";
import type { LinkedPullRequest } from "../shared/github";
import { applyProjectChange, type Project, type ProjectChange, type ProjectList } from "../shared/projects";
import { mergedStepChanges, namesPullRequest } from "./merged-steps";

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

/** `list` after every change, as the dashboard applies them one by one. */
function applied(list: ProjectList, changes: ProjectChange[]): ProjectList {
	return changes.reduce((each, change) => {
		const result = applyProjectChange(each, change);
		if (!("ok" in result)) throw new Error(result.error);
		return result.ok;
	}, list);
}

describe("namesPullRequest", () => {
	test("a step names a pull request by its address, owner/repo#N, or #N, never by a longer number or another repository's", () => {
		expect(namesPullRequest("Merge #12 once approved", PR)).toBe(true);
		expect(namesPullRequest("Ship acme/app#12", PR)).toBe(true);
		expect(namesPullRequest("See https://github.com/acme/app/pull/12", PR)).toBe(true);
		expect(namesPullRequest("Merge #123", PR)).toBe(false);
		expect(namesPullRequest("Ship other/app#12", PR)).toBe(false);
		expect(namesPullRequest("https://github.com/acme/app/pull/120", PR)).toBe(false);
	});
});

describe("mergedStepChanges", () => {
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
		const hosts = [host("a", [{ ...PR, link: "submitted" }]), host("b", [{ ...PR, link: "worked" }])];
		const after = applied(list, mergedStepChanges(list, hosts, PR, AT));
		expect(after.projects[0]!.steps.map(step => step.done)).toEqual([true, true, false]);
		expect(after.projects[0]!.log).toEqual([{ at: AT, text: "acme/app#12 merged, so the dashboard ticked step 1 Build the API; 2 Docs for #12." }]);
	});

	test("a step already done, an archived project, and a session that holds no step change nothing", () => {
		const list: ProjectList = {
			projects: [project([{ id: "s1", text: "Merge #12", done: true }]), project([{ id: "s2", text: "Merge #12", done: false }], { id: "p2", archivedAt: AT })],
		};
		expect(mergedStepChanges(list, [host("a", [{ ...PR, link: "submitted" }])], PR, AT)).toEqual([]);
	});
});
