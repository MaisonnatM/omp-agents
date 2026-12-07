/** Starting a dashboard session: a new one, a fork or a thread of a transcript, or a past session resumed. All of them spawn omp the same way. */
import { statSync } from "node:fs";
import { rm } from "node:fs/promises";
import { withPinnedSkill } from "../commands";
import { recordedCwd } from "../dashboard-process";
import { DashboardSession, type DashboardUpdate } from "../dashboard-session";
import { checkoutDir, runCheckoutHook } from "../git";
import { errorText } from "../json";
import { endedTurn, type LiveSession, skipRefused } from "../live-session";
import { type AdmittedLaunch, keptSessions, type RpcLaunch } from "../omp/rpc";
import { continuationOf, writeThreadFile } from "../omp/sessions";
import { directoryOf, displayPath } from "../paths";
import { formatOf } from "../session-formats";
import type { PullRequest } from "../shared/github";
import { type NewSessionRequest, type PromptImage, type SessionFacts, type StartFailure, type StartRequest, type StartResult, type TaskOwner, type View } from "../shared/sessions";
import type { ThreadLink } from "../shared/threads";
import { pullRequestTask, taskConflict, taskIdentity } from "../task-claims";
import { portFromEnv } from "./address";
import type { LiveSessions } from "./live-sessions";
import type { PrivateSessions } from "./private-sessions";
import { UntrustedProjectError } from "./project-trust-file";

/** How a start joins the server: what omp launches with, and what links the session once it is in the registry, before its first prompt. */
export interface SessionJoin {
	rpc: RpcLaunch;
	attach(session: { instanceId: string; sessionId: string; cwd: string }): void;
}

/** One join that does what each of `joins` does: omp launches with all their arguments and tools, and each links the session. */
export function joinAll(joins: readonly SessionJoin[]): SessionJoin {
	return {
		rpc: { args: joins.flatMap(join => join.rpc.args), tools: joins.flatMap(join => join.rpc.tools) },
		attach: session => {
			for (const join of joins) join.attach(session);
		},
	};
}

interface Started {
	session: DashboardSession;
	/** The text of the prompt a fork branched at. */
	prompt: string | null;
	/** A new session's first message, sent once the session is in the registry. */
	first?: { text: string; images: PromptImage[] };
	/** The reply a thread started on, linked to the thread once it is in the registry. */
	thread?: Omit<ThreadLink, "sessionId">;
	discard?: () => Promise<void>;
}

type Outcome = { started: Started; join: SessionJoin } | StartFailure;

type Spawn = (instanceId: string, emit: (update: DashboardUpdate) => void, rpc: AdmittedLaunch) => Promise<Started>;

export interface StartEnv {
	sessions: LiveSessions;
	/** The file a view reads, or `null` while it is not known. */
	pathFor(view: View): string | null;
	/** The file of past session `sessionId`, or `null` while it is not listed. */
	savedFile(sessionId: string): string | null;
	/** Saved explicit task links; a failed lookup must throw rather than launch unclaimed. */
	factsFor(sessionId: string): SessionFacts;
	/** Called once a started session is in the registry. */
	onStarted(): void;
	/** Links a thread that just started to the reply it started on. */
	onThread(link: ThreadLink): void;
	/** The workspace directory `cwd` counts in, asking git when it was not asked about yet. */
	workspaceOf(cwd: string): Promise<string>;
	/** Joins session `sessionId`, which a new session started for project `projectId`, to that project; throws when the project refuses it. */
	joinProject(projectId: string, sessionId: string): void;
	/** Marks steps `stepIds` of project `projectId` as worked on by session `sessionId`, which just joined it; throws when the project refuses it. */
	claimSteps(projectId: string, stepIds: string[], sessionId: string): void;
	/** How a start, or the resume of an attached session, joins the server as session `instanceId`. */
	joinFor(request: StartRequest, instanceId: string): SessionJoin;
	/**
	 * Adds back the worktree that ending the first of `sessionIds` with one removed, before that session resumes in it;
	 * throws when it cannot, such as when its repository is gone.
	 */
	restoreWorktree(sessionIds: readonly string[]): Promise<void>;
	/** Lets omp spawn in `cwd`, or throws {@link UntrustedProjectError} while its project's agent code is not trusted as it is now. */
	admit(cwd: string): Promise<void>;
	privateSessions: Pick<PrivateSessions, "launch" | "holds">;
	/** The session that watches pull request `pr`, `null` when none does. */
	watcherOf(pr: PullRequest): string | null;
}

/** How a new session's first prompt goes out: `send` sends it now, and a hold may call it later instead, or never once the server stops. */
export type FirstPrompt = (session: LiveSession, text: string, send: () => void) => void;

/** Starts `request`'s session, handing a new one's first prompt to `deliverFirst`, else sending it at once. */
export type Starter = (request: StartRequest, deliverFirst?: FirstPrompt) => Promise<StartResult>;

/** A {@link Starter} that also names the sessions that own a new start, and hands one the start as a follow-up. */
export type OwnedStarter = Starter & { ownersOf(request: StartRequest): Promise<string[]>; followUp(session: LiveSession, request: NewSessionRequest): Promise<StartResult> };

/** Runs `start` requests; one ready session per success, none on failure. */
export function createStarter(env: StartEnv): OwnedStarter {
	const { sessions } = env;
	/** Past sessions being resumed, so a second click starts no second omp on the same file. */
	const resuming = new Set<string>();

	/** Spawns `request`'s session through `spawn`, with the join of the instance id it gets and the admission of its directory. */
	async function launch(request: StartRequest, failure: string, spawn: Spawn, allocated = sessions.allocate()): Promise<Outcome> {
		const { instanceId, emit } = allocated;
		const join = env.joinFor(request, instanceId);
		try {
			// A routine's run is work no one watches, so it yields the cores to the sessions you work in.
			const background = request.kind === "new" && request.taskId?.startsWith("routine:") === true;
			return { started: await spawn(instanceId, emit, { ...join.rpc, admit: env.admit, background }), join };
		} catch (err) {
			if (err instanceof UntrustedProjectError) return { error: err.message, trust: err.ask };
			return { error: `${failure}: ${errorText(err)}` };
		}
	}

	/**
	 * Owns a launch's task claim: reserves `identity` in `cwd`'s repository before `body` can check out or spawn, hands the
	 * claim to the session `body` started, and releases it whenever `body` started none.
	 */
	async function claimed(identity: string | null, cwd: string, body: (allocated: ReturnType<LiveSessions["allocate"]>) => Promise<Outcome>): Promise<Outcome> {
		const allocated = sessions.allocate();
		if (!identity) return body(allocated);
		try {
			const claim = await sessions.reserveTask(identity, allocated.instanceId, cwd, env.factsFor);
			if (claim) return { error: taskConflict(claim), owner: ownerOf(claim) };
		} catch (error) {
			return { error: `Cannot claim the task: ${errorText(error)}` };
		}
		const outcome = await body(allocated).catch((error: unknown) => {
			sessions.releaseTask(allocated.instanceId);
			throw error;
		});
		if (!("started" in outcome)) {
			sessions.releaseTask(allocated.instanceId);
			return outcome;
		}
		const { session, discard } = outcome.started;
		try {
			sessions.bindTask(session);
			return outcome;
		} catch (error) {
			// Never leave a writer running when its durable ownership could not be established.
			await session.end();
			sessions.releaseTask(allocated.instanceId);
			await discard?.();
			return { error: `Cannot register the session's task ownership: ${errorText(error)}` };
		}
	}

	/** The session that holds `claim`, named when this dashboard runs it. */
	function ownerOf(claim: { instanceId: string; cwd: string; port: number }): TaskOwner {
		const cwdDisplay = displayPath(claim.cwd);
		if (claim.port !== portFromEnv()) return { here: false, port: claim.port, cwdDisplay };
		return { here: true, instanceId: claim.instanceId, sessionName: sessions.started(claim.instanceId)?.sessionName ?? null, cwdDisplay };
	}

	/** Prepares a new, forked, or resumed session, which {@link launch} spawns. */
	async function spawnFor(request: StartRequest): Promise<Outcome> {
		switch (request.kind) {
			case "new": {
				const dir = await directoryOf(request.cwd);
				if (!dir) return { error: `${request.cwd.trim()} is not a directory.` };
				// omp writes a fresh session's file only with its first reply, so a first `!` command would show nowhere.
				if (request.prompt.startsWith("!")) return { error: "Start the session with a prompt. A ! command runs once omp has replied." };
				const { branch, model, thinking, skill, images } = request;
				return claimed(taskIdentity(request), dir, async allocated => {
					let cwd = dir;
					// Set by the checkout, which TypeScript does not see narrow it.
					let added = null as string | null;
					if (branch) {
						try {
							cwd = await checkoutDir(dir, branch, at => {
								added = at;
							});
						} catch (err) {
							return { error: `Cannot check out ${branch.name}: ${errorText(err)}` };
						}
					}
					let text: string;
					try {
						text = await withPinnedSkill(cwd, skill, request.prompt);
					} catch (err) {
						return { error: `Cannot read the skills in ${cwd}: ${errorText(err)}` };
					}
					return launch(request, "Cannot start omp", async (id, emit, rpc) => {
						const { rpc: launched, discard } = request.private ? await env.privateSessions.launch(id, cwd, rpc) : { rpc, discard: undefined };
						try {
							const session = await DashboardSession.start(id, cwd, model, thinking, launched, emit, request.private);
							if (added) void setUpCheckout(added, emit);
							return { session, prompt: null, first: { text, images }, discard };
						} catch (error) {
							await discard?.();
							throw error;
						}
					}, allocated);
				});
			}
			case "fork": {
				const source = env.pathFor(request.view);
				if (!source) return { error: "Cannot fork: this session's file is not known yet." };
				if (formatOf(source).source !== "omp") return { error: "Cannot fork: this session is read-only. Only omp sessions fork here." };
				if (env.privateSessions.holds(source)) return { error: "Cannot fork: a private session is deleted when it ends, so nothing copies it." };
				return launch(request, "Cannot fork", async (id, emit, rpc) => DashboardSession.fork(id, source, request.entryId, rpc, emit));
			}
			case "thread": {
				const source = env.pathFor(request.view);
				if (!source) return { error: "Cannot start a thread: this session's file is not known yet." };
				if (formatOf(source).source !== "omp") return { error: "Cannot start a thread: this session is read-only. Only omp sessions have threads here." };
				if (env.privateSessions.holds(source)) return { error: "Cannot start a thread: a private session is deleted when it ends, so nothing copies it." };
				return launch(request, "Cannot start a thread", async (id, emit, rpc) => {
					const thread = await writeThreadFile(source, request.entryId);
					try {
						return { session: await DashboardSession.resume(id, thread.path, rpc, emit), prompt: null, thread: { parentSessionId: thread.parentSessionId, anchorEntryId: request.entryId } };
					} catch (error) {
						// A copy no thread opened would list as a fork of its session.
						await rm(thread.path, { force: true });
						throw error;
					}
				});
			}
			case "resume": {
				const { sessionId } = request;
				if (sessions.sessionIds().has(sessionId) || resuming.has(sessionId)) return { error: "This session is already running." };
				const asked = env.savedFile(sessionId);
				if (!asked) return { error: "Cannot resume: this session's file is not known." };
				if (formatOf(asked).source !== "omp") return { error: "Cannot resume: this session is read-only. Only omp sessions resume here." };
				resuming.add(sessionId);
				// The id of the copy this resume opens, held while it starts, as `sessionId` is.
				let held: string | null = null;
				try {
					let identity: string | null;
					let path: string;
					let cwd: string;
					try {
						// Where omp went on in a new file, resume opens that copy, as `omp --resume` does; omp's `switch_session` opens only the file it is given.
						const copy = await continuationOf(asked);
						if (copy) {
							if (sessions.sessionIds().has(copy.id) || resuming.has(copy.id)) return { error: "This session is already running." };
							held = copy.id;
							resuming.add(held);
						}
						path = copy?.path ?? asked;
						const pr = env.factsFor(sessionId).pullRequests[0];
						identity = sessions.savedTask(sessionId) ?? (pr ? pullRequestTask(pr) : null);
						// Ending the session removed the worktree it worked in, which its own directory or its agent's commands name.
						await env.restoreWorktree(held === null ? [sessionId] : [held, sessionId]);
						cwd = await recordedCwd(path);
					} catch (error) {
						return { error: `Cannot resume: ${errorText(error)}` };
					}
					return await claimed(identity, cwd, allocated => launch(request, "Cannot resume", async (id, emit, rpc) => ({ session: await DashboardSession.resume(id, path, rpc, emit), prompt: null }), allocated));
				} finally {
					resuming.delete(sessionId);
					if (held !== null) resuming.delete(held);
				}
			}
		}
	}

	/** Sends `request`'s prompt to `session` as a follow-up, through its pinned skill, answered as a start of that session. */
	async function followUp(session: LiveSession, request: NewSessionRequest): Promise<StartResult> {
		let text: string;
		try {
			text = await withPinnedSkill(session.cwd, request.skill, request.prompt);
		} catch (err) {
			return { ok: false, error: `Cannot read the skills in ${session.cwd}: ${errorText(err)}` };
		}
		try {
			await session.prompt(null, text, request.images, "followUp");
		} catch (err) {
			return { ok: false, error: `Cannot send to the session that owns the task: ${errorText(err)}` };
		}
		return { ok: true, instanceId: session.instanceId, workspace: await env.workspaceOf(session.cwd), prompt: null };
	}

	/**
	 * The sessions here that own `request`'s pull request, first to try first: the one running on it, else the one that
	 * watches it, then the ended sessions that kept its task, newest file first. Empty when the request does not reach its owner.
	 */
	async function ownersOf(request: StartRequest): Promise<string[]> {
		if (request.kind !== "new" || !request.reachOwner) return [];
		const identity = taskIdentity(request);
		const pr = request.subject?.pr;
		const dir = await directoryOf(request.cwd);
		if (!identity || !pr || !dir) return [];
		const running = await sessions.taskOwner(identity, dir, env.factsFor);
		if (running) return [running.sessionId];
		const kept = sessions
			.savedOwners(identity)
			.flatMap(sessionId => {
				const path = env.savedFile(sessionId);
				return path === null ? [] : [{ sessionId, writtenAt: statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? 0 }];
			})
			.sort((a, b) => b.writtenAt - a.writtenAt)
			.map(({ sessionId }) => sessionId);
		const watcher = env.watcherOf(pr);
		return [...new Set(watcher === null ? kept : [watcher, ...kept])];
	}

	const start: Starter = async (request, deliverFirst) => {
		const outcome = await spawnFor(request);
		if ("error" in outcome) return { ok: false, ...outcome };
		const { session, prompt, first } = outcome.started;
		// A session whose omp exited since it spawned would stay in the roster with no one to remove it.
		if (!sessions.add(session, request.kind === "new" ? request.subject : null)) {
			sessions.releaseTask(session.instanceId);
			const cleanup = await Promise.resolve(outcome.started.discard?.()).then(() => "", error => `; ${errorText(error)}`);
			return { ok: false, error: `omp exited as the session started.${cleanup}` };
		}
		// The project joins first, so the session's first turn already gets the project's brief, with the steps it claims.
		if (request.kind === "new" && request.projectId) {
			// A project deleted since the page asked refuses the join, and the session starts in none.
			try {
				env.joinProject(request.projectId, session.sessionId);
				try {
					if (request.stepIds.length > 0) env.claimSteps(request.projectId, request.stepIds, session.sessionId);
				} catch (error) {
					console.error(`omp-agents: session ${session.sessionId} claims no step: ${errorText(error)}`);
				}
			} catch (error) {
				console.error(`omp-agents: session ${session.sessionId} joins no project: ${errorText(error)}`);
			}
		}
		outcome.join.attach(session);
		if (outcome.started.thread) env.onThread({ sessionId: session.sessionId, ...outcome.started.thread });
		// The new session's first message goes in once it is in the registry, where its events find their view.
		if (first) {
			const send = (): void => void session.prompt(null, first.text, first.images, "steer").catch(skipRefused);
			if (deliverFirst) deliverFirst(session, first.text, send);
			else send();
		}
		// Asked before the roster lists the session, so that its first row already counts in its workspace.
		const workspace = await env.workspaceOf(session.cwd);
		env.onStarted();
		return { ok: true, instanceId: session.instanceId, workspace, prompt };
	};
	return Object.assign(start, { ownersOf, followUp });
}

/** A session attached to but not listed yet, which holds back what it reports until it is. */
interface Attached {
	session: DashboardSession;
	/** Passes on what the session reported while it attached, then lets each report through as it comes. */
	publish(): void;
}

/** Attaches to session `instanceId`, private when `isPrivate`; `null` when it cannot, which leaves its omp running for the next server. */
async function attach(sessions: LiveSessions, joinFor: StartEnv["joinFor"], instanceId: string, isPrivate: boolean): Promise<Attached | null> {
	const { emit } = sessions.allocate(instanceId);
	const held: DashboardUpdate[] = [];
	let report = (update: DashboardUpdate): void => void held.push(update);
	try {
		const session = await DashboardSession.reattach(instanceId, sessionId => joinFor({ kind: "resume", sessionId }, instanceId).rpc.tools, update => report(update), isPrivate);
		return {
			session,
			publish: () => {
				report = emit;
				for (const update of held.splice(0)) emit(update);
			},
		};
	} catch (err) {
		console.error(`omp-agents: cannot attach to session ${instanceId}: ${errorText(err)}`);
		return null;
	}
}

/**
 * Attaches to every session a previous server started whose omp still runs, and hands `recover` the session ids of
 * those that survived; it answers those whose turn ran when the last server stopped. Only then does it list each again,
 * under the instance id it had, with the turn it left unread, or the one it ended while no server listened, and pass
 * on what it reported, so no report reaches the server before it knows which sessions survived. One it reaches but
 * cannot attach to runs on unlisted, and the next server tries again. `isPrivate` tells the private ones.
 */
export async function reattachAll(
	sessions: LiveSessions,
	joinFor: StartEnv["joinFor"],
	isPrivate: (instanceId: string) => boolean,
	recover: (survived: ReadonlySet<string>) => ReadonlySet<string>,
): Promise<void> {
	const attached = (await Promise.all(keptSessions().map(instanceId => attach(sessions, joinFor, instanceId, isPrivate(instanceId))))).filter(
		(kept): kept is Attached => kept !== null && !kept.session.finished(),
	);
	const midTurn = recover(new Set(attached.map(({ session }) => session.sessionId)));
	sessions.restoreUnread(new Set(attached.map(({ session }) => session.instanceId)));
	for (const { session, publish } of attached) {
		sessions.bindTask(session);
		sessions.add(session, null);
		// Its turn ran when the last server stopped and ended while no server listened, so nobody heard its agent_end.
		const ended = midTurn.has(session.sessionId) && session.status === "idle" && session.sessionFile ? endedTurn(session.sessionFile) : null;
		if (ended) sessions.markUnread(session.instanceId, ended);
		joinFor({ kind: "resume", sessionId: session.sessionId }, session.instanceId).attach(session);
		publish();
	}
}

/**
 * Runs the checkout hook of the worktree at `dir`, which {@link checkoutDir} added with hooks off, while its session
 * already runs, telling the session's view as it starts and ends, since the agent may need what it installs.
 */
async function setUpCheckout(dir: string, emit: (update: DashboardUpdate) => void): Promise<void> {
	const note = (level: "info" | "warning", text: string) => emit({ kind: "note", agentId: null, level, text });
	const started = Date.now();
	try {
		const ran = await runCheckoutHook(dir, () => note("info", `Setting up ${displayPath(dir)}: its checkout hook runs in the background, so dependencies may still be installing.`));
		if (!ran) return;
		const seconds = Math.round((Date.now() - started) / 1000);
		if (ran.code === 0) note("info", `Setup of ${displayPath(dir)} finished in ${seconds} s.`);
		else note("warning", `Setup of ${displayPath(dir)} failed after ${seconds} s: ${(ran.stderr.trim() || ran.stdout.trim()).split("\n").slice(-5).join("\n") || `exit code ${ran.code}`}`);
	} catch (err) {
		note("warning", `Cannot set up ${displayPath(dir)}: ${errorText(err)}`);
	}
}
