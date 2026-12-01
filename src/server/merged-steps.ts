/**
 * The plan steps a pull request merged through the merge queue finishes: each open step that a running session holds
 * and opened the pull request from, or whose text names it, is ticked, with a line in its project's log.
 */
import { errorText } from "../json";
import { type PullRequest, pullRequestName, pullRequestUrl, samePullRequest } from "../shared/github";
import { MAX_PROJECT_TEXT, openProjects, type ProjectChange, type ProjectList, stepNumbers } from "../shared/projects";
import type { RosterHost } from "../shared/sessions";

type Host = Pick<RosterHost, "sessionId" | "pullRequests">;

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether `text` names `pr`: its address or `owner/repo#N`, and a bare `#N` too when `bare`, where the repository is known. */
export function namesPullRequest(text: string, pr: PullRequest, bare: boolean): boolean {
	const url = new RegExp(`${escaped(pullRequestUrl(pr))}(?!\\d)`, "i");
	const repo = `${escaped(pr.owner)}/${escaped(pr.repo)}`;
	const ref = new RegExp(`(?:^|[^\\w/#])(?:${repo})${bare ? "?" : ""}#${pr.number}(?!\\d)`, "i");
	return url.test(text) || ref.test(text);
}

/**
 * Ticks, at `at`, the open steps of the open projects `pr` finishes through `apply`: a step held by one of `hosts`, the
 * running sessions, that opened `pr`, or a step whose text names it, by a bare `#N` only in a project one of whose
 * sessions links `pr`. Each project whose steps it ticked gets one log line naming them; a change refused is logged
 * to the console and leaves the rest.
 */
export function tickMergedSteps(list: ProjectList, hosts: readonly Host[], pr: PullRequest, at: string, apply: (change: ProjectChange) => void): void {
	const linking = new Set(hosts.filter(host => host.pullRequests.some(linked => samePullRequest(linked, pr))).map(host => host.sessionId));
	const opened = new Set(hosts.filter(host => host.pullRequests.some(linked => linked.link === "submitted" && samePullRequest(linked, pr))).map(host => host.sessionId));
	const tried = (change: ProjectChange): boolean => {
		try {
			apply(change);
			return true;
		} catch (error) {
			console.error(`omp-agents: cannot tick the plan step ${pullRequestName(pr)} finished: ${errorText(error)}`);
			return false;
		}
	};
	for (const project of openProjects(list)) {
		const bare = project.sessionIds.some(id => linking.has(id)) || project.steps.some(step => step.sessionId !== undefined && linking.has(step.sessionId));
		const steps = project.steps.filter(step => !step.done && ((step.sessionId !== undefined && opened.has(step.sessionId)) || namesPullRequest(step.text, pr, bare)));
		const ticked = steps.filter(step => tried({ op: "set-step", projectId: project.id, stepId: step.id, done: true }));
		if (ticked.length === 0) continue;
		const numbers = stepNumbers(project.steps);
		const named = ticked.map(step => `${numbers.get(step.id) ?? "?"} ${step.text}`).join("; ");
		tried({ op: "log", projectId: project.id, at, text: `${pullRequestName(pr)} merged, so the dashboard ticked step ${named}.`.slice(0, MAX_PROJECT_TEXT) });
	}
}
