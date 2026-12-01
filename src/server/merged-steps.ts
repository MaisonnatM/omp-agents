/**
 * The plan steps a pull request merged with **Merge when approved** finishes: each open step that a running session
 * holds and opened the pull request from, or whose text names it, is ticked, with a line in its project's log.
 */
import { type PullRequest, pullRequestName, pullRequestUrl, samePullRequest } from "../shared/github";
import { MAX_PROJECT_TEXT, openProjects, type ProjectChange, type ProjectList, stepNumbers } from "../shared/projects";
import type { RosterHost } from "../shared/sessions";

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether `text` names `pr`: its address, `owner/repo#N`, or a bare `#N`. */
export function namesPullRequest(text: string, pr: PullRequest): boolean {
	const url = new RegExp(`${escaped(pullRequestUrl(pr))}(?!\\d)`, "i");
	const ref = new RegExp(`(?:^|[^\\w/#])(?:${escaped(pr.owner)}/${escaped(pr.repo)})?#${pr.number}(?!\\d)`, "i");
	return url.test(text) || ref.test(text);
}

/**
 * The changes that tick the open steps of the open projects `pr` finishes, at `at`: a step held by one of `hosts`, the
 * running sessions, that opened `pr`, or a step whose text names it; then one log line per project that names them.
 */
export function mergedStepChanges(list: ProjectList, hosts: readonly Pick<RosterHost, "sessionId" | "pullRequests">[], pr: PullRequest, at: string): ProjectChange[] {
	const opened = new Set(hosts.filter(host => host.pullRequests.some(linked => linked.link === "submitted" && samePullRequest(linked, pr))).map(host => host.sessionId));
	return openProjects(list).flatMap(project => {
		const steps = project.steps.filter(step => !step.done && ((step.sessionId !== undefined && opened.has(step.sessionId)) || namesPullRequest(step.text, pr)));
		if (steps.length === 0) return [];
		const numbers = stepNumbers(project.steps);
		const named = steps.map(step => `${numbers.get(step.id) ?? "?"} ${step.text}`).join("; ");
		return [
			...steps.map((step): ProjectChange => ({ op: "set-step", projectId: project.id, stepId: step.id, done: true })),
			{ op: "log", projectId: project.id, at, text: `${pullRequestName(pr)} merged, so the dashboard ticked step ${named}.`.slice(0, MAX_PROJECT_TEXT) },
		];
	});
}
