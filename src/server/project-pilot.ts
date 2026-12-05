/**
 * A project's **Pilot**: `POST /api/projects/:id/pilot` starts a new Pilot session in the project, and every step that
 * turns done in a project whose Pilot is not paused wakes that session, resuming it when it ended, so it starts the next
 * free steps. See docs/architecture/projects.md.
 */
import { errorText } from "../json";
import { DEFAULT_PILOT_SESSIONS, freeSteps, openProjects, type PilotStart, type Project, type ProjectChange, type ProjectList, planProgress, stepNumbers, stepSessionsRunning } from "../shared/projects";
import { newSessionRequest, type NewSessionRequest, type StartResult } from "../shared/sessions";
import { DASHBOARD_PROMPT_PREFIX } from "../shared/transcript";

export interface ProjectPilotsDeps {
	/** The project list as saved now. */
	projects(): ProjectList;
	/** The running sessions' ids. */
	running(): ReadonlySet<string>;
	/** Applies a project change and saves it; a refused change throws. */
	apply(change: ProjectChange): void;
	/** Starts `request`'s session, as the page's `start` does. */
	start(request: NewSessionRequest): Promise<StartResult>;
	/** The session id of live session `instanceId`, once it started. */
	sessionOf(instanceId: string): string | undefined;
	/** The Workspace session `sessionId` ran in, `null` when unknown. */
	workspaceOf(sessionId: string): string | null;
	/** Sends `text` to session `sessionId` as a follow-up, resuming it when it ended. */
	prompt(sessionId: string, text: string): Promise<void>;
	/** Whether this server acts: only the one that owns the unattended work wakes Pilots. */
	active(): boolean;
	now(): number;
}

/** What a project's Pilot looked like when {@link ProjectPilots.changed} last read it. */
interface Seen {
	done: ReadonlySet<string>;
	paused: boolean | null;
}

/** The first message of a new Pilot session for `project`, which runs at most `maxSessions` step sessions at once. */
export function pilotKickoff(project: Project, maxSessions: number): string {
	return [
		`You are the Pilot session of project "${project.name}" (id ${project.id}): drive its plan to done on your own.`,
		"1. Ask the user every question you need once, up front, in one ask call. Their answers approve the project's direction, so you and every step session add tests and run reviews without asking again.",
		"2. Write or refine the plan with project_update: one step per piece of work that lands on its own, each with a description of what it covers and when it is done, and the repository it works in.",
		`3. Start one session per step no other step waits on with start_sessions, each with projectId ${project.id}, the step's id in stepIds, its own branch, and the repository the step names as cwd. It starts them without asking the user; keep at most ${maxSessions} step sessions running, and start the rest as running ones finish.`,
		"4. Step sessions ask you when they are blocked, through a message naming their session id: answer each with resume_session, and ask the user, with ask, only what you cannot settle.",
		"5. You may add, split, or remove steps as the work shows the need; log every such change with project_update.",
		"6. The dashboard wakes you with a message whenever a step is done: check the plan's progress then, and start the next free steps.",
		"7. Once every step is done, log a summary of the project with project_update, then call end_session.",
	].join("\n");
}

export class ProjectPilots {
	readonly #deps: ProjectPilotsDeps;
	/** The list {@link changed} last read. */
	#list: ProjectList;
	/** Each project's done steps and Pilot state as {@link changed} last read them, by project id. */
	#seen = new Map<string, Seen>();
	/** The steps, as `projectId/stepId`, whose turning done woke a Pilot already, so each wakes it once. */
	#woken = new Set<string>();
	/** The wakes {@link changed} queued and the next microtask sends, by project id: the steps turned done, and whether the user resumed the Pilot. */
	#pending = new Map<string, { stepIds: string[]; resumed: boolean }>();

	constructor(deps: ProjectPilotsDeps) {
		this.#deps = deps;
		this.#list = deps.projects();
		for (const project of this.#list.projects) this.#seen.set(project.id, seenOf(project));
	}

	/** Starts a new Pilot session for project `projectId`, joined to it, and makes it the project's Pilot; a Pilot before it runs on until it ends. */
	async start(projectId: string): Promise<PilotStart> {
		const project = openProjects(this.#deps.projects()).find(each => each.id === projectId);
		if (!project) return { ok: false, error: "No open project has that id." };
		const cwd = project.workspace ?? project.sessionIds.toReversed().map(id => this.#deps.workspaceOf(id)).find(each => each !== null);
		if (!cwd) return { ok: false, error: "Set the project's Workspace first, so the Pilot knows where to start." };
		const maxSessions = project.pilot?.maxSessions ?? DEFAULT_PILOT_SESSIONS;
		const result = await this.#deps.start(newSessionRequest(cwd, pilotKickoff(project, maxSessions), { projectId }));
		if (!result.ok) return { ok: false, error: result.error };
		const sessionId = this.#deps.sessionOf(result.instanceId);
		if (!sessionId) return { ok: false, error: "The Pilot session exited as it started." };
		try {
			this.#deps.apply({ op: "set-pilot", projectId, pilot: { sessionId, paused: false, maxSessions } });
			this.#deps.apply({ op: "log", projectId, at: new Date(this.#deps.now()).toISOString(), text: `Started the Pilot, session ${sessionId}.` });
		} catch (err) {
			return { ok: false, error: `The Pilot session started but could not become the project's Pilot: ${errorText(err)}` };
		}
		return { ok: true, sessionId };
	}

	/**
	 * The project list may have changed: queues a wake for each Pilot not paused whose project has steps that turned done
	 * since the last read, or whose user resumed it, and sends each one message once the changes applied together are in.
	 */
	changed(): void {
		const list = this.#deps.projects();
		if (list === this.#list) return;
		this.#list = list;
		const act = this.#deps.active();
		for (const project of list.projects) {
			const was = this.#seen.get(project.id);
			const now = seenOf(project);
			this.#seen.set(project.id, now);
			if (!was || !act || !project.pilot || project.pilot.paused || project.archivedAt !== undefined) continue;
			const stepIds = [...now.done].filter(id => !was.done.has(id) && !this.#woken.has(`${project.id}/${id}`));
			const resumed = was.paused === true;
			if (stepIds.length === 0 && !resumed) continue;
			for (const id of stepIds) this.#woken.add(`${project.id}/${id}`);
			const pending = this.#pending.get(project.id);
			if (pending) {
				pending.stepIds.push(...stepIds);
				pending.resumed ||= resumed;
				continue;
			}
			if (this.#pending.size === 0) queueMicrotask(() => this.#flush());
			this.#pending.set(project.id, { stepIds, resumed });
		}
	}

	/** Sends each queued wake to its project's Pilot, logging on the project when the Pilot cannot be told. */
	#flush(): void {
		const pending = [...this.#pending];
		this.#pending.clear();
		const running = this.#deps.running();
		for (const [projectId, wake] of pending) {
			const project = openProjects(this.#deps.projects()).find(each => each.id === projectId);
			const pilot = project?.pilot;
			if (!project || !pilot || pilot.paused) continue;
			this.#deps.prompt(pilot.sessionId, wakeText(project, wake.stepIds, wake.resumed, running)).catch((err: unknown) => {
				console.error(`omp-agents: cannot wake the Pilot of ${project.name}: ${errorText(err)}`);
				try {
					this.#deps.apply({ op: "log", projectId, at: new Date(this.#deps.now()).toISOString(), text: `Could not wake the Pilot, session ${pilot.sessionId}: ${errorText(err)}` });
				} catch (logErr) {
					console.error(`omp-agents: cannot log on ${project.name}: ${errorText(logErr)}`);
				}
			});
		}
	}
}

const seenOf = (project: Project): Seen => ({ done: new Set(project.steps.flatMap(step => (step.done ? [step.id] : []))), paused: project.pilot?.paused ?? null });

/** The message that wakes `project`'s Pilot: the steps `stepIds` done, or the user's resume, and what is left. */
function wakeText(project: Project, stepIds: readonly string[], resumed: boolean, running: ReadonlySet<string>): string {
	const numbers = stepNumbers(project.steps);
	const named = (ids: readonly string[]) =>
		ids.flatMap(id => {
			const step = project.steps.find(each => each.id === id);
			return step ? [`${numbers.get(id)} ${step.text} (id ${id})`] : [];
		});
	const lines = [`${DASHBOARD_PROMPT_PREFIX} Pilot of project "${project.name}" (id ${project.id}):`];
	if (resumed) lines.push("The user resumed the Pilot.");
	const done = named(stepIds);
	if (done.length > 0) lines.push(`Done: step ${done.join("; ")}.`);
	const progress = planProgress(project.steps);
	if (progress.total > 0 && progress.done === progress.total) {
		lines.push("Every step is done: log a summary of the project with project_update, then call end_session.");
		return lines.join("\n");
	}
	const free = named(freeSteps(project, running).map(step => step.id));
	const room = Math.max(0, (project.pilot?.maxSessions ?? DEFAULT_PILOT_SESSIONS) - stepSessionsRunning(project, running).size);
	if (free.length === 0) lines.push("No step is free: running sessions hold every step left, so wait for the next message.");
	else lines.push(`Free steps: ${free.join("; ")}.`, `${room} more step session${room === 1 ? "" : "s"} may run now: start the free steps no other step waits on with start_sessions.`);
	return lines.join("\n");
}
