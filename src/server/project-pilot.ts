/**
 * A project's **Pilot**: {@link startPilot}, behind `POST /api/projects/pilot`, starts a new Pilot session in the project,
 * or {@link makePilot} makes a session already in it the Pilot, and {@link ProjectPilots} wakes that session, resuming it
 * when it ended, whenever a step of its project turns done or a step session ends with its step left undone, so it starts
 * the next free steps; the project has no Pilot once its Pilot ends itself, while one you end or the dashboard puts to
 * sleep stays its Pilot. A step session whose steps are all done, that sits idle with its work landed and nothing left
 * uncommitted, the dashboard ends itself rather than telling the Pilot to.
 */
import { git } from "../git";
import { errorText } from "../json";
import type { ModuleCore } from "../modules";
import { DEFAULT_PILOT_SESSIONS, freeSteps, heldSteps, openProjects, type PilotStart, type Project, type ProjectChange, type ProjectList, type ProjectStep, pilotRoom, planProgress, stepNumbers, stepSessionsRunning } from "../shared/projects";
import { type EndCause, endSleeps, newSessionRequest, type RosterHost, stopOf } from "../shared/sessions";
import { DASHBOARD_PROMPT_PREFIX } from "../shared/transcript";

export interface ProjectPilotsDeps {
	/** The project list as saved now. */
	projects(): ProjectList;
	/** The running sessions' ids. */
	running(): ReadonlySet<string>;
	/** The instance that runs session `sessionId` now, `null` when none does; a resume gives the session a new one. */
	instanceOf(sessionId: string): string | null;
	/** Applies a project change and writes it now; `false` when the list refuses it or it does not reach the disk. */
	apply(change: ProjectChange): boolean;
	/** Applies the changes sessions left in the inboxes that the server has not applied yet, so a session's tick before it ended counts. Never rejects. */
	settle(): Promise<void>;
	/** Sends `text` to session `sessionId` as a follow-up, resuming it when it ended. */
	prompt(sessionId: string, text: string): Promise<void>;
	/** Running session `sessionId`'s roster row, `null` when this server does not run it. */
	host(sessionId: string): StepHost | null;
	/** What git says of the checkout `host` works in. */
	checkout(host: StepHost): Promise<CheckoutState>;
	/** Ends running session `sessionId` with its project's Pilot the cause, as **End session** does; `false` when it does not run here. */
	end(sessionId: string): Promise<boolean>;
	/** Whether this server acts: only the one that owns the unattended work wakes Pilots. */
	active(): boolean;
	now(): number;
}

/** What {@link ProjectPilots} reads of a step session's roster row to tell whether its work is over. */
export type StepHost = Pick<RosterHost, "sessionId" | "cwd" | "worktree" | "branch" | "land" | "requests" | "status" | "turnWaits" | "agents" | "scheduledCheck">;

/** A step session's checkout: whether it holds uncommitted changes, and whether its branch is merged on its default branch. */
export interface CheckoutState {
	dirty: boolean;
	merged: boolean;
}

/** {@link CheckoutState} of the checkout `host` works in, from git; dirty when git cannot answer, so nothing ends on a guess. */
export async function readCheckout(host: StepHost): Promise<CheckoutState> {
	const dir = host.worktree ?? host.cwd;
	let dirty: boolean;
	try {
		dirty = (await git(dir, "status", "--porcelain=v1", "--untracked-files=all")).trim() !== "";
	} catch {
		return { dirty: true, merged: false };
	}
	const target = host.branch?.defaultBranch;
	if (!target || host.branch?.name === target) return { dirty, merged: false };
	let merged = false;
	for (const ref of [target, `origin/${target}`]) {
		try {
			await git(dir, "merge-base", "--is-ancestor", "HEAD", ref);
			merged = true;
			break;
		} catch {}
	}
	return { dirty, merged };
}

/** Whether step session `host`, whose steps are all done, may end without the Pilot: its turn ended with no subagent running, its last `land` landed or its branch is merged, and its checkout holds nothing uncommitted. */
export const workOver = (host: StepHost, checkout: CheckoutState): boolean =>
	stopOf(host)?.kind === "turn-ended" && (host.land?.stage === "landed" || checkout.merged) && !checkout.dirty;

/** What a project's Pilot looked like when {@link ProjectPilots.changed} last read it. */
interface Seen {
	done: ReadonlySet<string>;
	paused: boolean | null;
}

/** A wake queued for a project's Pilot: the steps that turned done, the steps an ended session left undone, the steps of a session the dashboard stopped while idle, and whether the user resumed it. */
interface Wake {
	done: string[];
	freed: string[];
	held: string[];
	resumed: boolean;
}

/** An end {@link ProjectPilots.ended} heard of: the instance it stops, `null` when none ran, whether it only stopped it while idle, and the project whose Pilot made it. */
interface Ending {
	instanceId: string | null;
	sleeps: boolean;
	byPilotOf: string | undefined;
}

/** The first message a Pilot session of `project` gets, new or made Pilot, which runs at most `maxSessions` step sessions at once. */
export function pilotKickoff(project: Project, maxSessions: number): string {
	return [
		`You are the Pilot session of project "${project.name}" (id ${project.id}): drive its plan to done on your own.`,
		"1. Ask the user every question you need once, up front, in one ask call. Their answers approve the project's direction, so you and every step session add tests and run reviews without asking again.",
		"2. Write or refine the plan with project_update: one step per piece of work that lands on its own, each with a description of what it covers and when it is done, and the repository it works in.",
		`3. Start one session per step no other step waits on with start_sessions, each with projectId ${project.id}, the step's id in stepIds, its own branch, and the repository the step names as cwd. It starts them without asking the user; keep at most ${maxSessions} step sessions running, and start the rest as running ones finish.`,
		"4. Step sessions ask you when they are blocked, through a message naming their session id: answer each with resume_session, and ask the user only what you cannot settle. When the user's answer is for one step session, ask with ask_for_session, naming that session: the dashboard sends it the answer word for word and gives you the same answer, so never retype it; use ask for everything else.",
		"5. You may add, split, or remove steps as the work shows the need; log every such change with project_update.",
		"6. The dashboard wakes you with a message whenever a step is done, or a step session ends before its step is: check the plan's progress then, end with end_sessions each step session whose work landed but that still sits idle, or that is stuck, and start the next free steps right away. When a step session ended before its step was ticked, first run `gh pr list --head <its branch> --state all`: if its PR merged, tick the step yourself and log it; if the PR is open with auto-merge on, watch it with watch_pull_request; only otherwise start a fresh session for the step. When you answer a step session, never tell it to stop or wait: once its work can land, tell it to land, tick its step, log, and call end_session.",
		"7. Work that goes out as a pull request, a step session's or your own, ships through /ship: read skill://ship and run its stages with ship_stage, which open the draft pull request, run its reviews and ready gate, and put it live. Never tell a step session, or yourself, to open, mark ready, or merge a pull request outside it.",
		"8. Once every step is done, log a summary of the project with project_update, then call end_session.",
	].join("\n");
}

/** What starting a Pilot reads of the core: {@link ModuleCore} with its module state narrowed to the projects. */
export interface PilotCore extends Pick<ModuleCore, "startSession" | "workspaceOf" | "promptSession"> {
	value(id: "projects"): ProjectList;
	apply(id: "projects", change: ProjectChange): boolean;
}

const NO_PROJECT: PilotStart = { ok: false, error: "No open project has that id." };

/**
 * Makes session `sessionId` project `projectId`'s Pilot with cap `maxSessions`, turns on the project's done notice, so the
 * bell says when the Pilot finished the plan, and logs `text`; `false`, changing nothing, when the list refuses the Pilot.
 */
function setPilot(core: Pick<PilotCore, "apply">, projectId: string, sessionId: string, maxSessions: number, now: number, text: string): boolean {
	if (!core.apply("projects", { op: "set-pilot", projectId, pilot: { sessionId, paused: false, maxSessions } })) return false;
	core.apply("projects", { op: "set-notify-when-done", projectId, on: true });
	core.apply("projects", { op: "log", projectId, at: new Date(now).toISOString(), text });
	return true;
}

/**
 * Starts a new Pilot session for project `projectId`, joined to it, and makes it the project's Pilot keeping the cap the
 * project had ({@link setPilot}); a Pilot before it runs on until it ends.
 */
export async function startPilot(core: PilotCore, projectId: string, now: number): Promise<PilotStart> {
	const project = openProjects(core.value("projects")).find(each => each.id === projectId);
	if (!project) return NO_PROJECT;
	const cwd = project.workspace ?? project.sessionIds.toReversed().map(id => core.workspaceOf(id)).find(each => each !== null);
	if (!cwd) return { ok: false, error: "Set the project's Workspace first, so the Pilot knows where to start." };
	const maxSessions = project.pilot?.maxSessions ?? DEFAULT_PILOT_SESSIONS;
	const started = await core.startSession(newSessionRequest(cwd, pilotKickoff(project, maxSessions), { projectId }));
	if (!started.ok) return started;
	const { sessionId } = started;
	if (!setPilot(core, projectId, sessionId, maxSessions, now, `Started the Pilot, session ${sessionId}.`))
		return { ok: false, error: `The Pilot session ${sessionId} started but could not become the project's Pilot.` };
	return { ok: true, sessionId };
}

/**
 * Makes session `sessionId`, already in project `projectId`, the project's Pilot as {@link startPilot} makes a new one,
 * then sends it the Pilot's kickoff, resuming it when it ended; when it cannot be told, the project's Pilot goes back to
 * the one before, and the project logs why. A Pilot before it runs on until it ends.
 */
export async function makePilot(core: Pick<PilotCore, "value" | "apply" | "promptSession">, projectId: string, sessionId: string, now: number): Promise<PilotStart> {
	const project = openProjects(core.value("projects")).find(each => each.id === projectId);
	if (!project) return NO_PROJECT;
	if (!project.sessionIds.includes(sessionId)) return { ok: false, error: "That session is not in the project." };
	if (project.pilot?.sessionId === sessionId) return { ok: false, error: "That session is the project's Pilot already." };
	const maxSessions = project.pilot?.maxSessions ?? DEFAULT_PILOT_SESSIONS;
	if (!setPilot(core, projectId, sessionId, maxSessions, now, `Made session ${sessionId} the Pilot.`))
		return { ok: false, error: `Session ${sessionId} could not become the project's Pilot.` };
	try {
		await core.promptSession(sessionId, pilotKickoff(project, maxSessions));
	} catch (err) {
		core.apply("projects", { op: "set-pilot", projectId, pilot: project.pilot ?? null });
		core.apply("projects", { op: "log", projectId, at: new Date(now).toISOString(), text: `Could not wake the Pilot, session ${sessionId}: ${errorText(err)}` });
		return { ok: false, error: `Session ${sessionId} could not be woken as the Pilot: ${errorText(err)}` };
	}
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
	/** When each step, as `projectId/stepId`, turned done, for the steps that did since this server started. */
	#doneAt = new Map<string, number>();
	/** The wakes the next microtask sends, by project id. */
	#pending = new Map<string, Wake>();
	/** Each session a Pilot is ending, to the project of that Pilot. */
	#endedByPilot = new Map<string, string>();
	/** The ends whose instance is still listed, by session id, which {@link check} settles once it left. */
	#leaving = new Map<string, Ending>();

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
			for (const id of now.done) if (was && !was.done.has(id)) this.#doneAt.set(`${project.id}/${id}`, this.#deps.now());
			if (!was || !act || !project.pilot || project.pilot.paused || project.archivedAt !== undefined) continue;
			const done = [...now.done].filter(id => !was.done.has(id) && !this.#woken.has(`${project.id}/${id}`));
			const resumed = was.paused === true;
			if (done.length === 0 && !resumed) continue;
			for (const id of done) this.#woken.add(`${project.id}/${id}`);
			this.#queue(project.id, { done, freed: [], held: [], resumed });
		}
	}

	/**
	 * Ends step session `sessionId` for the Pilot of project `projectId`, whose `end_sessions` answer, or the project log,
	 * already tells it, so that project gets no wake for it; `false` when it does not run here.
	 */
	async endStep(sessionId: string, projectId: string): Promise<boolean> {
		this.#endedByPilot.set(sessionId, projectId);
		const ended = await this.#deps.end(sessionId);
		if (!ended) this.#endedByPilot.delete(sessionId);
		return ended;
	}

	/**
	 * Session `sessionId`, which ran as `instanceId`, is ending for `cause`: applies the changes it left in the inboxes
	 * first, as `end_session` counts them, then, once that instance stopped, wakes the Pilot, unless paused, of an open
	 * project whose steps it leaves undone. An end you or the session make frees its steps, and one it makes itself leaves a
	 * project it is the Pilot of without one; an end that only stops it while idle ({@link endSleeps}) keeps it its project's
	 * Pilot and keeps its steps, and the next wake resumes it. An end a Pilot made wakes no one in its own project
	 * ({@link endStep}). A session resumed meanwhile, as another instance, keeps its steps and wakes no one.
	 */
	async ended(sessionId: string, cause: EndCause, instanceId: string | null = null): Promise<void> {
		const ending: Ending = { instanceId, sleeps: endSleeps(cause), byPilotOf: this.#endedByPilot.get(sessionId) };
		this.#endedByPilot.delete(sessionId);
		await this.#deps.settle();
		const at = new Date(this.#deps.now()).toISOString();
		for (const project of this.#deps.projects().projects) {
			// Only the Pilot ending itself leaves the project without one: you archiving it, or the dashboard putting it to sleep, only stops it, and the next wake resumes it; the Projects page stops a Pilot for good.
			if (cause === "self" && project.pilot?.sessionId === sessionId && this.#deps.apply({ op: "set-pilot", projectId: project.id, pilot: null })) this.#deps.apply({ op: "log", projectId: project.id, at, text: `The Pilot, session ${sessionId}, ended.` });
		}
		this.#leaving.set(sessionId, ending);
		this.check();
	}

	/** Settles each end whose instance stopped, then sends the wakes held for a Pilot that is free now; the server calls it whenever the roster may have changed. */
	check(): void {
		for (const [sessionId, ending] of this.#leaving) {
			const running = this.#deps.instanceOf(sessionId);
			if (running !== null && running === ending.instanceId) continue;
			this.#leaving.delete(sessionId);
			// Resumed while its end settled: it works on its steps again.
			if (running === null) this.#stopped(sessionId, ending);
		}
		if (this.#pending.size > 0) queueMicrotask(() => this.#flush());
	}

	/** Session `sessionId` stopped: wakes the Pilots of the steps it leaves undone, and frees those steps unless it only sleeps. */
	#stopped(sessionId: string, { sleeps, byPilotOf }: Ending): void {
		for (const project of this.#deps.projects().projects) {
			const { pilot } = project;
			if (!pilot || pilot.sessionId === sessionId) continue;
			const left = project.steps.flatMap(step => (!step.done && step.sessionId === sessionId ? [step.id] : []));
			if (project.id === byPilotOf || left.length === 0 || pilot.paused || project.archivedAt !== undefined || !this.#deps.active()) continue;
			this.#queue(project.id, { done: [], freed: sleeps ? [] : left, held: sleeps ? left : [], resumed: false });
		}
		if (!sleeps) this.#deps.apply({ op: "release-steps", sessionId });
	}

	/** Adds `wake` to project `projectId`'s queued one, and has the next microtask send every queued wake. */
	#queue(projectId: string, wake: Wake): void {
		const pending = this.#pending.get(projectId);
		if (pending) {
			pending.done.push(...wake.done);
			pending.freed.push(...wake.freed);
			pending.held.push(...wake.held);
			pending.resumed ||= wake.resumed;
		} else this.#pending.set(projectId, wake);
		queueMicrotask(() => this.#flush());
	}

	/** Sends each queued wake to its project's Pilot, but keeps one whose Pilot is at work or asks you something, so the Pilot reads what is true once it is free. */
	#flush(): void {
		for (const [projectId, wake] of this.#pending) {
			const pilot = this.#deps.projects().projects.find(each => each.id === projectId)?.pilot;
			const host = pilot ? this.#deps.host(pilot.sessionId) : null;
			if (host && (host.status !== "idle" || host.requests.length > 0)) continue;
			this.#pending.delete(projectId);
			void this.#wake(projectId, wake);
		}
	}

	/**
	 * Sends `wake` to project `projectId`'s Pilot, first ending each step session {@link #endOver} finds over, so the wake
	 * names only those the Pilot must look at. With no step session to check, it sends at once. A stop no longer true, as
	 * its step is done or a running session holds it, is left out, and a wake with nothing else is not sent.
	 */
	async #wake(projectId: string, wake: Wake): Promise<void> {
		let project = openProjects(this.#deps.projects()).find(each => each.id === projectId);
		if (!project?.pilot || project.pilot.paused) return;
		let running = this.#deps.running();
		const finished = finishedSessions(project, running);
		const ended = finished.length > 0 ? await this.#endOver(project, finished) : [];
		if (ended.length > 0) {
			project = openProjects(this.#deps.projects()).find(each => each.id === projectId);
			running = new Set([...this.#deps.running()].filter(id => !ended.includes(id)));
		}
		const pilot = project?.pilot;
		if (!project || !pilot || pilot.paused) return;
		const { name, steps } = project;
		const stillLeft = (id: string) => steps.some(step => step.id === id && !step.done && !(step.sessionId && running.has(step.sessionId)));
		const current: Wake = { ...wake, freed: wake.freed.filter(stillLeft), held: wake.held.filter(stillLeft) };
		if (current.done.length + current.freed.length + current.held.length === 0 && !current.resumed) return;
		const text = wakeText(project, current, running, this.#lingering(project, running));
		const failed = (err: unknown) => {
			console.error(`omp-agents: cannot wake the Pilot of ${name}: ${errorText(err)}`);
			this.#deps.apply({ op: "log", projectId, at: new Date(this.#deps.now()).toISOString(), text: `Could not wake the Pilot, session ${pilot.sessionId}: ${errorText(err)}` });
		};
		// A Pilot still resuming refuses the message; it goes again once, after the resume settles.
		this.#deps.prompt(pilot.sessionId, text).catch(() => setTimeout(() => this.#deps.prompt(pilot.sessionId, text).catch(failed), WAKE_RETRY_MS));
	}

	/** The finished step sessions of `project` the Pilot should look at: those whose last step turned done {@link LINGER_MS} ago or more, as one that just finished ends itself. */
	#lingering(project: Project, running: ReadonlySet<string>): string[] {
		const since = this.#deps.now() - LINGER_MS;
		return finishedSessions(project, running).filter(sessionId => project.steps.every(step => step.sessionId !== sessionId || (this.#doneAt.get(`${project.id}/${step.id}`) ?? 0) <= since));
	}

	/** Ends each of `project`'s step sessions among `finished` whose work is over ({@link workOver}), logging each on the project; the ids it ended. */
	async #endOver(project: Project, finished: readonly string[]): Promise<string[]> {
		const ended = await Promise.all(
			finished.map(async sessionId => {
				const host = this.#deps.host(sessionId);
				// The turn is read first, so a session at work costs no git call.
				if (!host || stopOf(host)?.kind !== "turn-ended" || !workOver(host, await this.#deps.checkout(host))) return false;
				try {
					if (!(await this.endStep(sessionId, project.id))) return false;
				} catch (err) {
					console.error(`omp-agents: cannot end step session ${sessionId} of ${project.name}: ${errorText(err)}`);
					return false;
				}
				this.#deps.apply({ op: "log", projectId: project.id, at: new Date(this.#deps.now()).toISOString(), text: `The dashboard ended step session ${sessionId}: every step it took is done and its work landed.` });
				return true;
			}),
		);
		return finished.filter((_, i) => ended[i]);
	}
}

/** How long a wake the Pilot refused waits before it goes again. */
export const WAKE_RETRY_MS = 5_000;

/** How long after its last step turned done a step session still running is named to the Pilot. */
export const LINGER_MS = 10 * 60_000;

const seenOf = (project: Project): Seen => ({ done: new Set(project.steps.flatMap(step => (step.done ? [step.id] : []))), paused: project.pilot?.paused ?? null });

/**
 * The message that wakes `project`'s Pilot: what woke it, the `lingering` step sessions, still running long after every
 * step they took was done, then the steps held by a session that is not running and the free steps left.
 */
function wakeText(project: Project, wake: Wake, running: ReadonlySet<string>, lingering: readonly string[]): string {
	const numbers = stepNumbers(project.steps);
	const name = (step: ProjectStep): string => `${numbers.get(step.id)} ${step.text} (id ${step.id})`;
	const named = (ids: readonly string[]): string => project.steps.flatMap(step => (ids.includes(step.id) ? [name(step)] : [])).join("; ");
	const lines = [`${DASHBOARD_PROMPT_PREFIX} Pilot of project "${project.name}" (id ${project.id}):`];
	if (wake.resumed) lines.push("The user resumed the Pilot.");
	if (wake.done.length > 0) lines.push(`Done: step ${named(wake.done)}.`);
	if (wake.freed.length > 0) lines.push(`Free again, as its session ended before it was done: step ${named(wake.freed)}.`);
	if (wake.held.length > 0) lines.push(`Its session stopped while idle, before it was done: step ${named(wake.held)}.`);
	const progress = planProgress(project.steps);
	if (progress.total > 0 && progress.done === progress.total) {
		lines.push("Every step is done: log a summary of the project with project_update, then call end_session.");
		return lines.join("\n");
	}
	if (lingering.length > 0)
		lines.push(`Still running though every step it took is done: session ${lingering.join(", ")}. Each ends itself once its work lands; end with end_sessions any that sits idle without ending, so it stops counting against the cap.`);
	const held = heldSteps(project, running);
	if (held.length > 0)
		lines.push(`Held by a session that is not running: ${held.map(step => `step ${name(step)} by session ${step.sessionId}`).join("; ")}. Resume each such session with resume_session when its step should go on; never start another session for its step.`);
	const free = freeSteps(project);
	const room = pilotRoom(project, running);
	if (free.length === 0) lines.push("No step is free, so wait for the next message.");
	else lines.push(`Free steps: ${free.map(name).join("; ")}.`, `${room} more step session${room === 1 ? "" : "s"} may run now: start the free steps no other step waits on with start_sessions.`);
	return lines.join("\n");
}

/** The step sessions `end_sessions` may end in `project` whose steps are all done, which the Pilot ends once they sit idle. */
function finishedSessions(project: Project, running: ReadonlySet<string>): string[] {
	return [...stepSessionsRunning(project, running)].filter(sessionId => {
		const steps = project.steps.filter(step => step.sessionId === sessionId);
		return steps.length > 0 && steps.every(step => step.done);
	});
}
