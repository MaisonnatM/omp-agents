/** Works out who a project's Pilot waits on, from its plan and the live sessions, for the plan's progress line. */
import { planProgress, type Project, stepSessionsRunning } from "../../../src/shared/projects";
import { awaitsCi, type RosterHost, stopOf } from "../../../src/shared/sessions";

/** What a Pilot waits for when nothing the page holds names who must act: the only thing that wakes it on its own. */
const NEXT_STEP = "Waits for the next step done";

/**
 * Who the Pilot of `project` waits on, as the plan's progress line says it: you, GitHub, or nothing left to start.
 * `null` while the project has no Pilot, or its Pilot is at work itself.
 */
export function pilotWait(project: Project, hosts: readonly RosterHost[]): string | null {
	const { pilot } = project;
	if (!pilot) return null;
	if (pilot.paused) return "Waits on you to resume it";
	const host = hosts.find(each => each.sessionId === pilot.sessionId);
	if (host) {
		const stop = stopOf(host);
		if (stop && stop.kind !== "turn-ended") return "Waits on your answer";
		if (!stop) return awaitsCi(host) ? "Waits on GitHub checks" : null;
	}
	const running = stepSessionsRunning(project, new Set(hosts.map(each => each.sessionId)));
	const steps = hosts.filter(each => running.has(each.sessionId));
	const stops = steps.map(stopOf);
	if (stops.some(stop => stop !== null && stop.kind !== "turn-ended")) return "Waits on your answer to a step session";
	const { done, total } = planProgress(project.steps);
	if (done === total) return "Nothing left to start";
	if (steps.some((step, i) => stops[i] === null && !awaitsCi(step))) return NEXT_STEP;
	// Its turn ended with its step not done, and no work under way: only a message from you moves it on.
	if (steps.some((step, i) => stops[i] !== null && project.steps.some(each => !each.done && each.sessionId === step.sessionId))) return "Waits on you: a step session stopped before its step was done";
	return steps.some(awaitsCi) ? "Waits on GitHub checks" : NEXT_STEP;
}
