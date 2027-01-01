/**
 * The work that runs without a page: the routine and scheduled-send runners, the continues, the merge queue and the
 * cleanup after a merge, the omp package's update, and the modules' file inboxes, each acting only on the server that holds the owner lock.
 */
import { randomUUID } from "node:crypto";
import { fullyAwake } from "../full-wake";
import type { LiveSession } from "../live-session";
import { isStoredModuleId, type ModuleChanges, type ModuleFiles, moduleInboxes, type StoredModuleId } from "../modules";
import { directoryOf } from "../paths";
import { runShell } from "../proc";
import { GITHUB_MERGES, readPullRequestStates } from "../pull-request-merge";
import { repoOf } from "../pull-requests";
import { worktreeAt } from "../git";
import { COMMAND_TIMEOUT_MS, MAX_COMMAND_OUTPUT } from "../routines";
import { newSessionRequest, type RosterHost, type StartRequest, type StartResult } from "../shared/sessions";
import type { SourceControl } from "../source-control";
import type { Worktrees } from "../worktrees";
import { AutoContinue, occupiedBy } from "./auto-continue";
import type { Broadcasts } from "./broadcasts";
import type { JsonInboxDir } from "./json-inbox";
import type { ListRegistry } from "./list-registry";
import type { LiveSessions } from "./live-sessions";
import { MergeCleanup } from "./merge-cleanup";
import { MergeQueue } from "./merge-queue";
import { ompPackage } from "./omp-package";
import { RoutineRunner } from "./routine-runner";
import { sessionRunTurn } from "./routine-turns";
import type { RoutinesFile } from "./routines-file";
import type { ScheduledFile } from "./scheduled-file";
import { ScheduledRunner } from "./scheduled-runner";
import type { UsagePoll } from "./usage-poll";
import { calmAndPluggedIn } from "../calm";
import { builtInRoutinesFile, mergedNewerHeadsFile, mergesFile } from "../paths";
import { addBuiltInRoutines, type BuiltInRoutineStore, builtInRoutinesFor } from "./built-in-routines";
import { tickMergedSteps } from "./merged-steps";
import type { TriggerWatch } from "./routine-triggers";

/** The dashboard's parts the unattended work reads and acts through. */
export interface UnattendedWorkDeps {
	sessions: LiveSessions;
	hosts(): RosterHost[];
	/** The Workspaces the page lists, hidden ones left out. */
	workspaces(): string[];
	modules: ModuleFiles;
	/** Applies a module change and writes it now; a refused change throws. */
	applyModuleNow<I extends StoredModuleId>(id: I, change: ModuleChanges[I]): boolean;
	lists: ListRegistry;
	broadcasts: Broadcasts;
	routines: RoutinesFile;
	scheduled: ScheduledFile;
	/** What the bell's checks saw last, which tells the routines' triggers what is new. */
	triggerWatch: TriggerWatch;
	/** The file of session `sessionId`, `null` when none is known. */
	pathOf(sessionId: string): string | null;
	sourceControl: SourceControl;
	worktrees: Worktrees;
	usage: UsagePoll;
	start(request: StartRequest): Promise<StartResult>;
	/** The live session that continues `sessionId`, else that session resumed; rejects when it does not resume. */
	reach(sessionId: string): Promise<LiveSession>;
	/** Ends a live session as **End session** does. */
	endLive(session: LiveSession): Promise<void>;
	/** Whether this server holds the owner lock. */
	owner(): boolean;
	/** Aborts as the dashboard stops, which stops every routine command still running. */
	stopping: AbortSignal;
	/** Why unattended work waits now, such as memory pressure; `null` when it may start. */
	holdsUnattended(): string | null;
	/** Hears of an agent's change to module `module` that its inbox set aside as `path`, with why; `value` is the change, `undefined` when the file did not parse. */
	onSetAside(module: StoredModuleId, path: string, why: string, value: unknown): void;
}

/** The unattended work's parts, which the dashboard starts, ticks, and stops. */
export interface UnattendedWork {
	runner: RoutineRunner;
	scheduledRunner: ScheduledRunner;
	autoContinue: AutoContinue;
	mergeCleanup: MergeCleanup;
	mergeQueue: MergeQueue;
	/** The inboxes the owner applies, each a tool's changes to one of the dashboard's files. */
	inboxes: JsonInboxDir<unknown>[];
	/** The steps of taking over routines and the file inboxes from the server that ran them. */
	takeOver(): void;
	/** Adds the built-in routines not added before, a new Workspace's included, then runs the sends and routines due, beside the omp package's update; only the server that runs routines calls it. */
	tick(): Promise<void>;
}

export function unattendedWork(deps: UnattendedWorkDeps): UnattendedWork {
	const { sessions, modules, applyModuleNow, lists, broadcasts, routines, scheduled, triggerWatch, worktrees, start: startSession, reach, owner: ownerHeld, stopping } = deps;
	/** Adds the built-in routines not added before, a new Workspace's included, and removes the retired ones; only the server that runs routines does. */
	const addBuiltIns = (): void => {
		const store: BuiltInRoutineStore = {
			routine: id => routines.value.find(routine => routine.id === id),
			save: routine => lists.apply("routines", { op: "save", routine }),
			remove: id => lists.apply("routines", { op: "remove", id }),
		};
		addBuiltInRoutines(builtInRoutinesFile, store, builtInRoutinesFor(deps.workspaces()));
	};
	const inboxes = moduleInboxes(modules, applyModuleNow, { active: ownerHeld, onSetAside: deps.onSetAside });
	const runner = new RoutineRunner({
		file: routines,
		now: Date.now,
		async exec(command, cwd, env) {
			const dir = await directoryOf(cwd);
			if (!dir) throw new Error(`${cwd.trim()} is not a directory.`);
			return runShell(command, dir, { timeoutMs: COMMAND_TIMEOUT_MS, maxOutput: MAX_COMMAND_OUTPUT, signal: stopping, env });
		},
		fullyAwake,
		onChange: () => broadcasts.pushList("routines"),
		async start(workspace, prompt, launch, taskId) {
			const result = await startSession(newSessionRequest(workspace, prompt, { ...launch, projectId: launch?.projectId ?? null, taskId }));
			// A session already holding `taskId`, such as one a restart cut off before its start was recorded, is the one to keep.
			const instanceId = result.ok ? result.instanceId : result.owner?.here ? result.owner.instanceId : null;
			if (instanceId === null) throw new Error(result.ok ? "" : result.error);
			const sessionId = sessions.get(instanceId)?.sessionId;
			if (!sessionId) throw new Error("The session exited as it started.");
			return sessionId;
		},
		turnOf: (sessionId, at) => {
			const status = sessions.bySessionId(sessionId)?.row().status;
			return sessionRunTurn(deps.pathOf(sessionId), at, status !== undefined && status !== "idle");
		},
		holdsUnattended: deps.holdsUnattended,
	});
	const scheduledRunner = new ScheduledRunner({
		file: scheduled,
		start: startSession,
		reach,
		now: Date.now,
		onChange: () => broadcasts.pushList("scheduled"),
		holdsUnattended: deps.holdsUnattended,
		isCalm: calmAndPluggedIn,
	});
	const autoContinue = new AutoContinue({
		file: scheduled,
		plans: async () => {
			const { plans, error } = await deps.usage.fresh();
			if (error !== null) throw new Error(error);
			return plans;
		},
		now: Date.now,
		answers: host => fetch(`https://${host}/`, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(5000) }).then(() => true, () => false),
		sendDue: async (id, at) => {
			if (ownerHeld()) await scheduledRunner.sendDue(id, at);
		},
		onChange: () => broadcasts.pushList("scheduled"),
	});
	// Only the server that holds the owner lock steps the queue and takes the minute tick's look, so only it ends sessions after a merge, and only the ones it started.
	const mergeCleanup = new MergeCleanup({
		sessions: () =>
			deps.hosts().flatMap(host =>
				sessions.started(host.instanceId) !== undefined && deps.sourceControl.cleanUp
					? [{ sessionId: host.sessionId, idle: host.status === "idle", occupied: occupiedBy(host.status, autoContinue.held(host.sessionId)), pullRequests: host.pullRequests, workDir: host.worktree ?? host.cwd, branch: host.branch?.linked ? host.branch.name : null }]
					: [],
			),
		states: readPullRequestStates,
		checkout: async dir => {
			const at = await worktreeAt(dir).catch(() => null);
			return at && { gitDir: at.common, repo: await repoOf(dir) };
		},
		end: async sessionId => {
			const session = sessions.bySessionId(sessionId);
			if (!session) throw new Error("It does not run.");
			await deps.endLive(session);
		},
		deleteBranch: (gitDir, branch, head) => worktrees.deleteMergedBranch(gitDir, branch, head),
	});
	const mergeQueue = new MergeQueue({
		path: mergesFile,
		newerHeadsPath: mergedNewerHeadsFile,
		github: GITHUB_MERGES,
		now: Date.now,
		newId: randomUUID,
		active: ownerHeld,
		sleep: Bun.sleep,
		onChange: () => broadcasts.pushList("merges"),
		onMerged: pr => {
			void mergeCleanup.merged(pr);
			// The step its session claimed, or one naming it, is done; ticking it is the merge's last part and fails alone.
			tickMergedSteps(modules.projects.value, deps.hosts(), pr, new Date().toISOString(), change => applyModuleNow("projects", change));
		},
	});
	const takeOver = (): void => {
		// What the server that ran them saved since this one started, which the modules' inboxes go on from.
		for (const id of Object.keys(modules))
			if (isStoredModuleId(id)) {
				modules[id].reload();
				broadcasts.pushList(id);
			}
		routines.reload();
		addBuiltIns();
		broadcasts.pushList("routines");
		runner.recover();
		scheduledRunner.recover();
		for (const inbox of inboxes) void inbox.drain();
		// It learned what the triggers see while another server ran routines, which that server fired.
		triggerWatch.forget();
	};
	const omp = ompPackage(deps.holdsUnattended, stopping);
	const tick = async (): Promise<void> => {
		// Installing and patching omp takes minutes, so the sends and routines do not wait for it.
		void omp.tick();
		addBuiltIns();
		await scheduledRunner.tick();
		await runner.tick();
	};
	return { runner, scheduledRunner, autoContinue, mergeCleanup, mergeQueue, inboxes, takeOver, tick };
}
