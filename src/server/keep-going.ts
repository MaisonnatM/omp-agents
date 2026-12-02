/**
 * **Keep going**, a project's switch: while it is on, a pull request going from draft to ready for review hands the
 * session that submitted it, when that session holds a step left to do, the plan's next free step. The pull request list the activity check reads
 * feeds {@link KeepGoing.learn}, which remembers each pull request's last state in memory, so a transition acts once.
 */
import { errorText } from "../json";
import { prKey, type PullRequestList, type PullRequestSummary, pullRequestName, samePullRequest } from "../shared/github";
import { keepGoingStep, openProjects, type ProjectChange, type ProjectList, stepNumbers } from "../shared/projects";
import type { RosterHost } from "../shared/sessions";
import { DASHBOARD_PROMPT_PREFIX } from "../shared/transcript";

export interface KeepGoingDeps {
	/** The project list as saved now. */
	projects(): ProjectList;
	/** The live sessions' roster rows, with the pull requests each worked on. */
	hosts(): RosterHost[];
	/** Applies a project change and saves it; a refused change throws. */
	apply(change: ProjectChange): void;
	/** Sends `text` to session `sessionId` as a follow-up, resuming it when it ended. */
	prompt(sessionId: string, text: string): Promise<void>;
	/** Whether this server acts: only the one that owns the unattended work does. */
	active(): boolean;
	now(): number;
}

export class KeepGoing {
	readonly #deps: KeepGoingDeps;
	/** Each listed pull request's state in the last list that held it, by {@link prKey}. */
	#seen = new Map<string, PullRequestSummary["state"]>();

	constructor(deps: KeepGoingDeps) {
		this.#deps = deps;
	}

	/** Whether an open project with Keep going on has a step a session holds, so the owner's activity check reads the pull requests for it. */
	wanted(): boolean {
		return openProjects(this.#deps.projects()).some(project => project.keepGoing === true && project.steps.some(step => !step.done && step.sessionId !== undefined));
	}

	/** Remembers each pull request's state in `list` and, on the owner, hands the next step to the sessions that submitted each that went from draft to ready for review. */
	learn(list: PullRequestList): void {
		const turnedReady: PullRequestSummary[] = [];
		for (const repo of list.repos) {
			if (!("pullRequests" in repo)) continue;
			for (const pr of repo.pullRequests) {
				const key = prKey(pr);
				if (this.#seen.get(key) === "draft" && pr.state === "open") turnedReady.push(pr);
				this.#seen.set(key, pr.state);
			}
		}
		if (turnedReady.length === 0 || !this.#deps.active()) return;
		const hosts = this.#deps.hosts();
		const running = new Set(hosts.map(host => host.sessionId));
		for (const pr of turnedReady)
			for (const sessionId of new Set(hosts.filter(host => host.pullRequests.some(link => link.link === "submitted" && samePullRequest(link, pr))).map(host => host.sessionId))) this.#handOn(sessionId, pr, running);
	}

	/** Claims the next free step of the Keep going project where session `sessionId` holds a step left to do, logs it, and tells the session to start it. */
	#handOn(sessionId: string, pr: PullRequestSummary, running: ReadonlySet<string>): void {
		const project = openProjects(this.#deps.projects()).find(each => each.keepGoing === true && each.steps.some(step => !step.done && step.sessionId === sessionId));
		if (!project) return;
		const next = keepGoingStep(project, running, sessionId);
		if (!next) return;
		const number = stepNumbers(project.steps).get(next.step.id) ?? "";
		const name = pullRequestName(pr);
		try {
			this.#deps.apply({ op: "claim-steps", projectId: project.id, stepIds: next.stepIds, sessionId });
			this.#deps.apply({ op: "log", projectId: project.id, at: new Date(this.#deps.now()).toISOString(), sessionId, text: `Keep going: ${name} is ready for review, so this session took step ${number}, ${next.step.text}.` });
		} catch (err) {
			console.error(`omp-agents: Keep going could not hand step ${number} of ${project.name} to session ${sessionId}: ${errorText(err)}`);
			return;
		}
		const text = `${DASHBOARD_PROMPT_PREFIX} Your pull request ${name} is ready for review, and project ${project.name} has Keep going on, so you now hold step ${number}: ${next.step.text}. Start it now.`;
		this.#deps.prompt(sessionId, text).catch((err: unknown) => {
			console.error(`omp-agents: Keep going could not prompt session ${sessionId}: ${errorText(err)}`);
			try {
				this.#deps.apply({ op: "log", projectId: project.id, at: new Date(this.#deps.now()).toISOString(), sessionId, text: `Keep going could not tell this session to start step ${number}: ${errorText(err)}` });
			} catch (logErr) {
				console.error(`omp-agents: Keep going could not log on ${project.name}: ${errorText(logErr)}`);
			}
		});
	}
}
