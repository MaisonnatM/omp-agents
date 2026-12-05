/**
 * A project's **Pilot**: {@link startPilot}, behind `POST /api/projects/pilot`, starts a new Pilot session in the project,
 * and {@link ProjectPilots} wakes that session, resuming it when it ended, whenever a step of its project turns done or a
 * step session ends with its step left undone, so it starts the next free steps; once you or the Pilot end its session,
 * the project has no Pilot, while one the dashboard only put to sleep stays its Pilot. See docs/architecture/projects.md.
 */
import { errorText } from "../json";
import type { ModuleCore } from "../modules";
import { DEFAULT_PILOT_SESSIONS, freeSteps, openProjects, type PilotStart, type Project, type ProjectChange, type ProjectList, pilotRoom, planProgress, stepNumbers } from "../shared/projects";
import { type EndCause, newSessionRequest } from "../shared/sessions";
import { DASHBOARD_PROMPT_PREFIX } from "../shared/transcript";

export interface ProjectPilotsDeps {
	/** The project list as saved now. */
	projects(): ProjectList;
	/** The running sessions' ids. */
	running(): ReadonlySet<string>;
	/** Applies a project change and writes it now; `false` when the list refuses it or it does not reach the disk. */
	apply(change: ProjectChange): boolean;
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

/** A wake queued for a project's Pilot: the steps that turned done, the steps an ended session left undone, and whether the user resumed it. */
interface Wake {
	done: string[];
	freed: string[];
	resumed: boolean;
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
		"6. The dashboard wakes you with a message whenever a step is done, or a step session ends before its step is: check the plan's progress then, and start the next free steps.",
		"7. Once every step is done, log a summary of the project with project_update, then call end_session.",
	].join("\n");
}

/** What starting a Pilot reads of the core: {@link ModuleCore} with its module state narrowed to the projects. */
export interface PilotCore extends Pick<ModuleCore, "startSession" | "workspaceOf"> {
	value(id: "projects"): ProjectList;
	apply(id: "projects", change: ProjectChange): boolean;
}

/**
 * Starts a new Pilot session for project `projectId`, joined to it, makes it the project's Pilot keeping the cap the
 * project had, and turns on the project's done notice, so the bell says when the Pilot finished the plan; a Pilot before
 * it runs on until it ends.
 */
export async function startPilot(core: PilotCore, projectId: string, now: number): Promise<PilotStart> {
	const project = openProjects(core.value("projects")).find(each => each.id === projectId);
	if (!project) return { ok: false, error: "No open project has that id." };
	const cwd = project.workspace ?? project.sessionIds.toReversed().map(id => core.workspaceOf(id)).find(each => each !== null);
	if (!cwd) return { ok: false, error: "Set the project's Workspace first, so the Pilot knows where to start." };
	const maxSessions = project.pilot?.maxSessions ?? DEFAULT_PILOT_SESSIONS;
	const started = await core.startSession(newSessionRequest(cwd, pilotKickoff(project, maxSessions), { projectId }));
	if (!started.ok) return started;
	const { sessionId } = started;
	if (!core.apply("projects", { op: "set-pilot", projectId, pilot: { sessionId, paused: false, maxSessions } }))
		return { ok: false, error: `The Pilot session ${sessionId} started but could not become the project's Pilot.` };
	core.apply("projects", { op: "set-notify-when-done", projectId, on: true });
	core.apply("projects", { op: "log", projectId, at: new Date(now).toISOString(), text: `Started the Pilot, session ${sessionId}.` });
	return { ok: true, sessionId };
}

export class ProjectPilots {
	readonly #deps: ProjectPilotsDeps;
	/** The list {@link changed} last read. */
	#list: ProjectList;
	/** Each project's done steps and Pilot state as {@link changed} last read them, by project id. */
	#seen = new Map<string, Seen>();
	/** The steps, as `projectId/stepId`, whose turning done woke a Pilot already, so each wakes it once. */
	#woken = new Set<string>();
	/** The wakes the next microtask sends, by project id. */
	#pending = new Map<string, Wake>();

	constructor(deps: ProjectPilotsDeps) {
		this.#deps = deps;
		this.#list = deps.projects();
		for (const project of this.#list.projects) this.#seen.set(project.id, seenOf(project));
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
			const done = [...now.done].filter(id => !was.done.has(id) && !this.#woken.has(`${project.id}/${id}`));
			const resumed = was.paused === true;
			if (done.length === 0 && !resumed) continue;
			for (const id of done) this.#woken.add(`${project.id}/${id}`);
			this.#queue(project.id, { done, freed: [], resumed });
		}
	}

	/**
	 * Session `sessionId` is ending for `cause`. An end you or the session make leaves a project it is the Pilot of without
	 * one, and wakes the Pilot, unless paused, of an open project whose steps it leaves undone, as they are free again. A
	 * session the dashboard stops while idle, {@link SLEEPS}, only sleeps: it stays its project's Pilot and keeps its steps,
	 * and the next wake resumes it.
	 */
	ended(sessionId: string, cause: EndCause): void {
		if (SLEEPS[cause]) return;
		const at = new Date(this.#deps.now()).toISOString();
		for (const project of this.#deps.projects().projects) {
			const { pilot } = project;
			if (!pilot) continue;
			if (pilot.sessionId === sessionId) {
				if (this.#deps.apply({ op: "set-pilot", projectId: project.id, pilot: null })) this.#deps.apply({ op: "log", projectId: project.id, at, text: `The Pilot, session ${sessionId}, ended.` });
				continue;
			}
			const freed = project.steps.flatMap(step => (!step.done && step.sessionId === sessionId ? [step.id] : []));
			if (freed.length > 0 && !pilot.paused && project.archivedAt === undefined && this.#deps.active()) this.#queue(project.id, { done: [], freed, resumed: false });
		}
	}

	/** Adds `wake` to project `projectId`'s queued one, and has the next microtask send every queued wake. */
	#queue(projectId: string, wake: Wake): void {
		const pending = this.#pending.get(projectId);
		if (pending) {
			pending.done.push(...wake.done);
			pending.freed.push(...wake.freed);
			pending.resumed ||= wake.resumed;
			return;
		}
		if (this.#pending.size === 0) queueMicrotask(() => this.#flush());
		this.#pending.set(projectId, wake);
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
			this.#deps.prompt(pilot.sessionId, wakeText(project, wake, running)).catch((err: unknown) => {
				console.error(`omp-agents: cannot wake the Pilot of ${project.name}: ${errorText(err)}`);
				this.#deps.apply({ op: "log", projectId, at: new Date(this.#deps.now()).toISOString(), text: `Could not wake the Pilot, session ${pilot.sessionId}: ${errorText(err)}` });
			});
		}
	}
}

/** Whether each end only puts the session to sleep: the stops the dashboard makes on its own while it idles, which a prompt resumes. */
const SLEEPS: Record<EndCause, boolean> = { user: false, self: false, merge: false, idle: true, memory: true, discard: true };

const seenOf = (project: Project): Seen => ({ done: new Set(project.steps.flatMap(step => (step.done ? [step.id] : []))), paused: project.pilot?.paused ?? null });

/** The message that wakes `project`'s Pilot: the steps done, the steps freed, or the user's resume, and what is left, a step held by a sleeping session apart. */
function wakeText(project: Project, wake: Wake, running: ReadonlySet<string>): string {
	const numbers = stepNumbers(project.steps);
	const named = (ids: readonly string[]) =>
		ids.flatMap(id => {
			const step = project.steps.find(each => each.id === id);
			return step ? [`${numbers.get(id)} ${step.text} (id ${id})`] : [];
		});
	const lines = [`${DASHBOARD_PROMPT_PREFIX} Pilot of project "${project.name}" (id ${project.id}):`];
	if (wake.resumed) lines.push("The user resumed the Pilot.");
	const done = named(wake.done);
	if (done.length > 0) lines.push(`Done: step ${done.join("; ")}.`);
	const freed = named(wake.freed);
	if (freed.length > 0) lines.push(`Free again, as its session ended before it was done: step ${freed.join("; ")}.`);
	const progress = planProgress(project.steps);
	if (progress.total > 0 && progress.done === progress.total) {
		lines.push("Every step is done: log a summary of the project with project_update, then call end_session.");
		return lines.join("\n");
	}
	const open = freeSteps(project, running);
	const asleep = open.filter(step => step.sessionId !== undefined && !wake.freed.includes(step.id));
	const free = named(open.flatMap(step => (asleep.includes(step) ? [] : [step.id])));
	const room = pilotRoom(project, running);
	if (asleep.length > 0)
		lines.push(`Held by a session that is not running: step ${asleep.map(step => `${named([step.id]).join("")} by session ${step.sessionId}`).join("; ")}. Resume that session with resume_session; never start another for its step.`);
	if (free.length === 0) lines.push(asleep.length > 0 ? "No other step is free, so wait for the next message." : "No step is free: running sessions hold every step left, so wait for the next message.");
	else lines.push(`Free steps: ${free.join("; ")}.`, `${room} more step session${room === 1 ? "" : "s"} may run now: start the free steps no other step waits on with start_sessions.`);
	return lines.join("\n");
}
