/**
 * The dashboard behind the server: the registries and stores, the live sessions and the views on them, and the loops and
 * inboxes that keep them current. It builds its parts in dependency order, each handed the parts above it.
 * Two edges point down, closing the only cycles: a live session's update reaches the views, the broadcasts, and the
 * loops through its live-update handler, and a notice change reaches the broadcasts that read the notices.
 * No constructor calls either; nothing follows the registry, watches a directory, or publishes before {@link Dashboard.start}.
 */
import type { Server } from "bun";
import { ForeignUsage } from "../foreign/usage";
import { flushJsonFiles } from "../fs";
import { mergedPullRequests } from "../pull-requests";
import { createIntegrations, type Integrations } from "../integrations";
import { errorText, isNonEmpty, isObject } from "../json";
import type { LiveSession } from "../live-session";
import { startDictation } from "../omp/dictation";
import { agentDir } from "../omp/config";
import { ompSandboxes } from "../omp/isolation";
import { keptSessions } from "../omp/rpc";
import { renameSessionFile } from "../omp/sessions";
import { listPrice, stopStats } from "../omp/stats";
import { activityDb, displayPath, endedWorktreesFile, foldCheckpointsDb, HOME, interruptedFile, machineFile, noticesFile, oldWorkspacesFile, preferencesFile, repairsFile, privateSessionsDir, processesFile, projectTrustFile, resourcesDir, reviewDraftsFile, routinesFile, scheduledFile, sessionEndInboxDir, sessionEndsFile, serverLockFile, settingsSyncFile, settingsSyncRepo, sourceControlFile, threadsFile, watchedSessionsFile, workspacesFile } from "../paths";
import { type ModuleChanges, moduleJoins, openModules, type StoredModuleId } from "../modules";
import { listReviewComments, listReviews, postReview, readReviewTarget, viewerLogin } from "../pull-request-review";
import { worktreeAt } from "../git";
import type { ServedBuild } from "../served-build";
import { SourceControl } from "../source-control";
import { SettingsSync, syncStores, thisMachine } from "../settings-sync";
import { watchedKinds } from "../routines";
import { SESSION_FORMATS } from "../session-formats";
import { EMPTY_QUEUE, type EndCause, endSleeps, type ScheduledCheck, type StartRequest, type View } from "../shared/sessions";
import { nextSendTo } from "../shared/scheduled";
import { inAppData } from "../shared/workspaces";
import { Terminals } from "../terminals";
import { Worktrees } from "../worktrees";
import { WorktreeOccupants } from "./worktree-occupants";
import { Broadcasts } from "./broadcasts";
import { EndInbox } from "./end-inbox";
import type { Guards } from "./http";
import { InterruptedSessions } from "./interrupted";
import { WatchedSessions } from "./watched-sessions";
import { IsolationSweep } from "./isolation-sweep";
import { dashboardLists } from "./dashboard-lists";
import { ListRegistry } from "./list-registry";
import { LiveSessions, type SessionUpdate } from "./live-sessions";
import { RegistryFollow } from "./registry-follow";
import { focusFile, HeavyFocus } from "./heavy-focus";
import { liveUpdateHandler } from "./live-update";
import { Loops, repeat } from "./loops";
import type { MergeCleanup } from "./merge-cleanup";
import { MERGE_QUEUE_TICK_MS, type MergeQueue } from "./merge-queue";
import { ACTIVITY_KINDS, DASHBOARD_KINDS, HEALTH_KINDS, MAX_SET_ASIDES, Notices, PRIVATE_KINDS, PROJECT_DONE_KINDS, PROVIDER_KINDS, REBASE_KINDS, SET_ASIDE_KINDS, STOPPED_KINDS, UPDATE_KINDS } from "./notices";
import type { PrivateDeleting, SetAsideChange } from "../shared/notices";
import { noticeSources } from "./notice-sources";
import { OwnerLock } from "../../templates/omp/agent/extensions/github/owner-lock";
import { ProgramStatuses } from "./program-statuses";
import { RepairsFile } from "./repairs-file";
import { Threads } from "./threads";
import { PrivateSessions } from "./private-sessions";
import { PreferencesFile } from "./preferences-file";
import { ProcessSettingsFile } from "./process-settings-file";
import { ResourceHistory } from "./resource-history";
import type { SessionProcessWatch } from "./session-processes";
import { sessionProcessWatch } from "./session-process-watch";
import { ReviewDrafts } from "./review-drafts";
import { ReviewDraftsFile } from "./review-drafts-file";
import type { RoutineRunner } from "./routine-runner";
import { routineHooks } from "./routine-routes";
import { TriggerWatch } from "./routine-triggers";
import { RoutinesFile } from "./routines-file";
import { ScheduledFile } from "./scheduled-file";
import type { AutoContinue } from "./auto-continue";
import type { ScheduledRunner } from "./scheduled-runner";
import type { Routes } from "./route-kit";
import type { Machines } from "./machines";
import { MachineRelay } from "./machine-relay";
import type { PhoneAccessRoutesEnv } from "./phone-access-routes";
import type { SshAccessRoutesEnv } from "./ssh-access-routes";
import { createRoutes } from "./routes";
import { dashboardRouteEnv, type RouteReach } from "./dashboard-route-env";
import type { SelfUpdate } from "./self-update";
import { EndedWorktrees, endSession, restoreEndedWorktree } from "./session-end";
import { SessionEnds } from "./session-ends";
import { ProjectTrustFile } from "./project-trust-file";
import { SessionFollowUps } from "./session-follow-ups";
import { SessionRoutines } from "./session-routines";
import { sessionReach } from "./session-reach";
import { ProjectPilots, readCheckout } from "./project-pilot";
import { PilotAsks } from "./pilot-asks";
import { PilotEnds } from "./pilot-ends";
import { PilotClaims } from "./pilot-claims";
import { PullRequestFollowers } from "./pull-request-followers";
import { SessionMoves } from "./session-moves";
import { SessionResumes } from "./session-resumes";
import { SessionStarts } from "./session-starts";
import { SessionWaits } from "./session-waits";
import { SessionFiles } from "./session-files";
import { RequestLedger } from "./request-ledger";
import { ACTIVITY_KEPT_DAYS, ActivityStore } from "./activity-store";
import { DAY_MS } from "../shared/days";
import { Dictation } from "./dictation";
import { createClientHandler } from "./socket";
import { createStarter, joinAll, reattachAll, type SessionJoin } from "./start";
import type { JsonInboxDir } from "./json-inbox";
import { unattendedWork } from "./unattended-work";
import { UsagePoll } from "./usage-poll";
import { type Socket, Views } from "./views";
import { parseClientMsg } from "./wire";
import { adoptOldWorkspaces, WorkspacesFile } from "./workspaces-file";

/** What the dashboard publishes through once the server listens. */
type Publisher = Pick<Server<unknown>, "publish" | "subscriberCount">;

/** Everything the server serves, built once at startup; {@link Dashboard.start} sets it going and {@link Dashboard.stop} stops it. */
export class Dashboard {
	readonly #files = new SessionFiles(SESSION_FORMATS, foldCheckpointsDb);
	readonly #foreignUsage = new ForeignUsage(SESSION_FORMATS, listPrice);
	readonly #interrupted = new InterruptedSessions(interruptedFile, () => void this.#notices.check(STOPPED_KINDS));
	readonly #endedWorktrees = new EndedWorktrees(endedWorktreesFile);
	readonly #sessionEnds = new SessionEnds(sessionEndsFile);
	readonly #watched = new WatchedSessions(watchedSessionsFile);
	readonly #modules = openModules();
	readonly #routines = new RoutinesFile(routinesFile);
	readonly #scheduled = new ScheduledFile(scheduledFile);
	readonly #workspaces: WorkspacesFile;
	readonly #repairs = new RepairsFile(repairsFile);
	readonly #threads = new Threads(threadsFile, sessionId => this.#files.savedOf(sessionId), () => this.#broadcasts.pushList("threads"));
	readonly #programStatuses = new ProgramStatuses(() => this.#broadcasts.pushList("program-statuses"));
	readonly #privateSessions = new PrivateSessions({ root: privateSessionsDir });
	readonly #processSettings = new ProcessSettingsFile(processesFile);
	readonly #resourceHistory = new ResourceHistory(resourcesDir);
	readonly #preferences = new PreferencesFile(preferencesFile);
	readonly #reviewDrafts = new ReviewDrafts({
		file: new ReviewDraftsFile(reviewDraftsFile),
		github: { target: readReviewTarget, reviews: listReviews, reviewComments: listReviewComments, viewer: viewerLogin, post: postReview },
		now: Date.now,
		onChange: () => this.#broadcasts.pushList("review-drafts"),
	});
	readonly #projectTrust = new ProjectTrustFile(projectTrustFile);
	readonly #admit = (dir: string): Promise<void> => this.#projectTrust.admit(dir);
	readonly #onLiveUpdate: (instanceId: string, update: SessionUpdate) => void;
	readonly #takeOver: () => void;
	readonly #moves = new SessionMoves({ session: instanceId => this.#sessions.started(instanceId), admit: this.#admit });
	readonly #starts = new SessionStarts({ session: instanceId => this.#sessions.started(instanceId), start: request => this.#reach.start(request), projects: () => this.#modules.projects.value, running: () => this.#sessions.sessionIds() });
	readonly #pilotAsks = new PilotAsks({
		session: instanceId => this.#sessions.started(instanceId),
		projects: () => this.#modules.projects.value,
		titleOf: sessionId => {
			const live = this.#sessions.bySessionId(sessionId);
			return (live ? live.row().sessionName : this.#files.savedOf(sessionId)?.title) ?? null;
		},
		prompt: (sessionId, text) => this.#reach.prompt(sessionId, text),
	});
	readonly #pilotEnds = new PilotEnds({
		sessionIdOf: instanceId => this.#sessions.started(instanceId)?.sessionId,
		projects: () => this.#modules.projects.value,
		running: () => this.#sessions.sessionIds(),
		titleOf: sessionId => this.#sessions.bySessionId(sessionId)?.row().sessionName ?? null,
		forkOf: this.#files.forkOf,
		prompts: sessionId => this.#sessions.prompts(sessionId, this.#files.pathOf),
		end: (sessionId, projectId) => (projectId === null ? this.#endById(sessionId, "user", false) : this.#pilots.endStep(sessionId, projectId)),
		apply: change => this.#saveModule("projects", change),
		now: Date.now,
	});
	readonly #waits = new SessionWaits({ hosts: () => this.#sessions.rows(this.#files.factsOf), reply: sessionId => this.#sessions.lastReply(sessionId, this.#files.pathOf), forkOf: this.#files.forkOf });
	readonly #followUps = new SessionFollowUps({ hosts: () => this.#sessions.rows(this.#files.factsOf), schedule: change => this.#lists.apply("scheduled", change), now: Date.now });
	readonly #pilotClaims = new PilotClaims({ sessionIdOf: instanceId => this.#sessions.started(instanceId)?.sessionId, running: () => this.#sessions.sessionIds(), core: { value: () => this.#modules.projects.value, apply: (_id, change) => this.#saveModule("projects", change), promptSession: (sessionId, text) => this.#reach.prompt(sessionId, text) } });
	readonly #routineTools = new SessionRoutines({
		hosts: () => this.#sessions.rows(this.#files.factsOf),
		workspaceOf: cwd => this.#files.facts.placement.workspaceOf(cwd, worktreeAt),
		routines: () => this.#routines.value,
		apply: change => this.#lists.apply("routines", change),
		now: Date.now,
	});
	/** The sessions' pull request watches and **Keep rebased**, which act on the activity check's pull request list. */
	readonly #prFollowers: PullRequestFollowers;
	/** The projects' **Pilot**: wakes it whenever a step of its project is done or a step session ends undone, and clears it once you or it end its session. */
	readonly #pilots: ProjectPilots;
	/** The resume tool's reach to past sessions; the constructor builds it once it can reach a session. */
	readonly #resumes: SessionResumes;
	readonly #sourceControl = new SourceControl(sourceControlFile);
	readonly #settingsSync: SettingsSync;
	readonly #integrations: Integrations = createIntegrations();
	/** The terminal panel's shells, which the server's `/ws/terminal` upgrades open and attach to. */
	readonly terminals = new Terminals();
	/** Aborts as the dashboard stops, which stops every routine command still running. */
	readonly #stopping = new AbortController();
	/** Which of the servers beside each other, such as a smoke run on another port, runs routines and the file inboxes. */
	readonly #ownerLock: OwnerLock;
	/** Whether this server may take the owner lock; a server an omp session started, such as a smoke run, never does. */
	readonly #unattended: boolean;
	readonly #sessions: LiveSessions;
	readonly #views: Views;
	readonly #notices: Notices;
	readonly #broadcasts: Broadcasts;
	readonly #lists: ListRegistry;
	/** The inboxes the owner applies, each a tool's changes to one of the dashboard's files. */
	readonly #inboxes: readonly JsonInboxDir<unknown>[];
	readonly #worktrees: Worktrees;
	/** omp's isolation sandboxes whose omp exited, removed once a day by the owner. */
	readonly #isolationSweep: IsolationSweep;
	/** What each live session runs besides omp and the omps no server lists, which it stops on request, when idle, under memory pressure, and once the session left; it also ends sessions left idle for hours. */
	readonly #processWatch: SessionProcessWatch;
	/** The private sessions the idle session stop deletes within five minutes, as the process watch last found them. */
	#privateDeletes: PrivateDeleting[] = [];
	/** The agents' changes the modules' inboxes set aside since the server started, the newest {@link MAX_SET_ASIDES}, which the bell lists. */
	#setAsides: SetAsideChange[] = [];
	readonly #reach: RouteReach;
	readonly #reattached = Promise.withResolvers<void>();
	readonly #endInbox: EndInbox;
	readonly #runner: RoutineRunner;
	/** What the bell's checks saw last, which tells the routines' triggers what is new. */
	readonly #triggerWatch = new TriggerWatch();
	readonly #scheduledRunner: ScheduledRunner;
	readonly #autoContinue: AutoContinue;
	readonly #mergeQueue: MergeQueue;
	readonly #mergeCleanup: MergeCleanup;
	/** Stops the merge queue's loop, which {@link start} starts. */
	#stopMergeQueue = (): void => {};
	readonly #loops: Loops;
	readonly #requests: RequestLedger;
	readonly #dictation = new Dictation(startDictation);
	readonly #activity = new ActivityStore(activityDb);
	readonly #selfUpdate: SelfUpdate;
	/** The server, from {@link start} on; until then there is no socket to publish to. */
	#publisher: Publisher | null = null;
	/** The registry listing the live sessions follow, and why it last failed. */
	readonly #registry: RegistryFollow;
	/** The other computers Settings › Machines paired with, whose rows the roster merges after this computer's own. */
	readonly #machines: Machines;
	readonly #relay: MachineRelay;
	/** Whether the activity was checked since the last activity tick found no listener. */
	#activityFresh = false;
	readonly #usage: UsagePoll;

	/**
	 * `selfUpdate` is **Update dashboard**, which pulls the checkout the server runs from and restarts the server.
	 * `unattended` is false for a server an omp session started, which then never runs routines or the file inboxes; `machines` must call {@link rosterChanged} when a machine changes.
	 */
	constructor(port: number, selfUpdate: SelfUpdate, machines: Machines, unattended = true) {
		this.#selfUpdate = selfUpdate;
		this.#machines = machines;
		this.#relay = new MachineRelay(machines, (topic, msg) => void this.#publisher?.publish(topic, JSON.stringify(msg)));
		this.#unattended = unattended;
		// An older version kept the workspace list in `projects.json`, so it moves first.
		adoptOldWorkspaces(oldWorkspacesFile, workspacesFile);
		const workspaces = (this.#workspaces = new WorkspacesFile(workspacesFile));
		// A sync, which runs only once the server listens, tells the pages that show a list it rewrote.
		const stores = syncStores(
			{ sourceControl: this.#sourceControl, preferences: this.#preferences, processes: this.#processSettings, workspaces, routines: this.#routines, machine: thisMachine(machineFile), projects: this.#modules.projects },
			HOME,
			list => this.#broadcasts.pushList(list),
		);
		this.#settingsSync = new SettingsSync(settingsSyncFile, settingsSyncRepo, { omp: agentDir, home: HOME, stores });
		const files = this.#files;
		const modules = this.#modules;
		const routines = this.#routines;
		const scheduled = this.#scheduled;
		const interrupted = this.#interrupted;
		const ownerLock = (this.#ownerLock = new OwnerLock(serverLockFile, port));
		const promptSession = async (sessionId: string, text: string) => (await reach(sessionId)).prompt(null, text, [], "followUp");
		const holdsUnattended = (): string | null => { const admitted = this.#processWatch.admit("unattended"); return admitted.go ? null : admitted.reason; };
		const prFollowers = (this.#prFollowers = new PullRequestFollowers({
			hosts: () => sessions.rows(factsOf),
			prompt: promptSession,
			active: () => ownerLock.held,
			start: request => startSession(request), holdsUnattended, queued: pr => this.#mergeQueue.holds(pr),
			onRebaseChange: () => void this.#notices.check(REBASE_KINDS),
		}));
		const scheduledCheck = (sessionId: string): ScheduledCheck | null => {
			const at = nextSendTo(scheduled.value, sessionId);
			if (at !== null) return { kind: "send", at };
			const prs = prFollowers.watchedBy(sessionId);
			return prs.length > 0 ? { kind: "pull-request", prs } : null;
		};
		const sessions = (this.#sessions = new LiveSessions((instanceId, update) => this.#onLiveUpdate(instanceId, update), undefined, undefined, scheduledCheck));
		const { placement } = files.facts;
		const { factsOf } = files;
		const pathFor = (view: View): string | null => (view.kind === "past" ? files.pathOf(view.sessionId) : sessions.transcriptPath(view.instanceId, view.agentId, files.pathOf));
		const views = (this.#views = new Views(
			pathFor,
			(topic, msg) => void this.#publisher?.publish(topic, JSON.stringify(msg)),
			instanceId => sessions.started(instanceId)?.starting ?? null,
			new HeavyFocus(focusFile(port), instanceId => sessions.get(instanceId)?.sessionId),
		));
		const notices = (this.#notices = new Notices(
			noticesFile,
			noticeSources({
				selfUpdate,
				knownWorkspaces: () => this.knownWorkspaces(),
				hosts: () => sessions.rows(factsOf),
				triggerWatch: this.#triggerWatch,
				learnPullRequests: list => prFollowers.learn(list),
				keepRebased: prFollowers.keepRebased,
				pushRoster: () => this.#broadcasts.pushRoster(),
				usage: () => this.#usage,
				files,
				interrupted,
				routines,
				privateDeletes: () => this.#privateDeletes,
				setAsides: () => this.#setAsides,
				projects: () => modules.projects.value.projects,
			}),
			() => this.#broadcasts.pushList("notices"),
		));
		const lists = (this.#lists = new ListRegistry(
			dashboardLists({
				routines, scheduled, workspaces, notices, sessions, projectTrust: this.#projectTrust, repairs: this.#repairs, preferences: this.#preferences,
				reviewDrafts: this.#reviewDrafts, threads: this.#threads, programStatuses: this.#programStatuses, mergeQueue: () => this.#mergeQueue,
				held: () => (ownerLock.held ? this.#runner.held() : null),
			}),
			modules,
			kind => this.#broadcasts.pushList(kind),
		));
		const past = () => {
			const live = sessions.sessionIds();
			// Telling the ends which sessions run first forgets the cause of one that runs again.
			this.#sessionEnds.running(live);
			return files.past(id => live.has(id) || this.#watched.has(id), id => interrupted.has(id), id => this.#sessionEnds.of(id), id => this.#threads.has(id));
		};
		const broadcasts = (this.#broadcasts = new Broadcasts({
			roster: () => {
				const hosts = sessions.rows(factsOf);
				this.#watched.note(hosts.flatMap(host => (host.control.phase === "live" && host.control.readOnly ? [host.sessionId] : [])));
				return { hosts: [...hosts, ...this.#machines.hosts()], error: this.#registry.error };
			},
			past,
			lists,
			publish: (topic, json) => void this.#publisher?.publish(topic, json),
			subscriberCount: topic => this.#publisher?.subscriberCount(topic) ?? 0,
			onRosterPush: () => {
				views.sync();
				void placement.place(sessions.cwds(), worktreeAt).then(placed => {
					if (placed) broadcasts.pushAll();
				});
			},
			onRosterChange: () => void (this.#waits.check(), this.#resumes.check(), this.#pilots.check()),
			onListPush: kind => void (kind === "projects" && (this.#pilots.changed(), notices.check(PROJECT_DONE_KINDS))),
			saveRunning: () => interrupted.setRunning(sessions.startedHere()),
		}));
		this.#usage = new UsagePoll({ refresh: () => broadcasts.refreshUsage(), checkNotices: () => notices.check(PROVIDER_KINDS) });
		// Applies a module change and writes it now, so an inbox file is deleted, and a new session's first turn reads it, only once it is on disk; a refused change throws.
		const applyModuleNow = <I extends StoredModuleId>(id: I, change: ModuleChanges[I]): boolean => {
			lists.applyModule(id, change);
			return modules[id].flush();
		};
		const starter = createStarter({
			sessions,
			pathFor,
			savedFile: files.pathOf,
			factsFor: factsOf,
			onStarted: () => broadcasts.syncRoster(), onRepair: sessionId => void (this.#repairs.apply(sessionId) && broadcasts.pushList("repairs")),
			onThread: link => this.#threads.record(link),
			workspaceOf: cwd => placement.workspaceOf(cwd, worktreeAt),
			joinProject: (projectId, sessionId) => applyModuleNow("projects", { op: "join", projectId, sessionId }),
			claimSteps: (projectId, stepIds, sessionId) => applyModuleNow("projects", { op: "claim-steps", projectId, stepIds, sessionId }),
			joinFor: (request, instanceId) => this.#joinFor(request, instanceId),
			admit: this.#admit,
			restoreWorktree: sessionIds => this.#worktrees.checkout(() => restoreEndedWorktree(this.#endedWorktrees.of(sessionIds))),
			privateSessions: this.#privateSessions,
			watcherOf: pr => prFollowers.watches.watcherOf(pr),
		});
		const occupants = new WorktreeOccupants();
		const worktrees = (this.#worktrees = new Worktrees({
			knownCwds: () => this.knownWorkspaces(),
			activity: () => files.activity(),
			serverCwd: process.cwd(),
			mergedPullRequests,
			live: () => occupants.snapshot(sessions.rows(factsOf), (host, agentId) => sessions.transcriptPath(host.instanceId, agentId, files.pathOf)),
		}));
		this.#isolationSweep = new IsolationSweep({ ...ompSandboxes(), inUse: () => worktrees.inUse(), removeMerged: async () => void (await worktrees.removeMerged()), now: Date.now });
		this.#processWatch = sessionProcessWatch({
			sessions,
			hosts: () => sessions.rows(factsOf),
			pathOf: files.pathOf,
			owner: () => ownerLock.held,
			processSettings: this.#processSettings,
			privateSessions: this.#privateSessions,
			history: this.#resourceHistory,
			port,
			warn: warnings => {
				const changed = JSON.stringify(warnings) !== JSON.stringify(this.#privateDeletes);
				this.#privateDeletes = warnings;
				if (changed) void notices.check(PRIVATE_KINDS);
			},
			ended: (sessionId, cause, instanceId) => this.#ended(sessionId, cause, instanceId),
		});
		const { start: startSession, reach } = sessionReach({ starter, sessions, files, makeRoom: () => this.#processWatch.makeRoom(), worktrees });
		this.#reach = { start: startSession, prompt: promptSession };
		this.#pilots = new ProjectPilots({
			projects: () => modules.projects.value,
			running: () => sessions.sessionIds(),
			instanceOf: sessionId => sessions.bySessionId(sessionId)?.instanceId ?? null,
			apply: change => this.#saveModule("projects", change),
			settle: async () => void (await Promise.all(this.#inboxes.map(inbox => inbox.drain()))),
			prompt: promptSession,
			host: sessionId => sessions.rows(factsOf).find(host => host.sessionId === sessionId) ?? null,
			checkout: readCheckout,
			end: sessionId => this.#endById(sessionId, "pilot", false),
			active: () => ownerLock.held,
			now: Date.now,
		});
		this.#endInbox = new EndInbox(sessionEndInboxDir, {
			// Every server follows a terminal session, so only the owner acts on its request; a session started here is this server's alone.
			end: sessionId => this.#endById(sessionId, "self", ownerLock.held),
		});
		this.#registry = new RegistryFollow({ sessions, pathOf: files.pathOf, endInbox: this.#endInbox, broadcasts });
		const work = unattendedWork({
			sessions,
			hosts: () => sessions.rows(factsOf),
			workspaces: () => this.#workspaceCwds(),
			modules,
			applyModuleNow,
			lists,
			broadcasts,
			routines,
			scheduled,
			triggerWatch: this.#triggerWatch,
			pathOf: files.pathOf,
			sourceControl: this.#sourceControl,
			worktrees,
			usage: this.#usage,
			start: startSession,
			reach,
			endLive: session => this.#endLive(session, "merge"),
			owner: () => ownerLock.held,
			stopping: this.#stopping.signal, holdsUnattended,
			onSetAside: (module, path, why, value) => {
				const projectId = isObject(value) && isNonEmpty(value.projectId) ? value.projectId : null;
				this.#setAsides = [...this.#setAsides, { module, file: displayPath(path), why, projectId, at: Date.now() }].slice(-MAX_SET_ASIDES);
				void notices.check(SET_ASIDE_KINDS);
			},
		});
		const { runner, scheduledRunner, autoContinue } = work;
		this.#runner = runner;
		this.#scheduledRunner = scheduledRunner;
		this.#takeOver = work.takeOver;
		this.#autoContinue = autoContinue;
		this.#mergeCleanup = work.mergeCleanup;
		this.#mergeQueue = work.mergeQueue;
		this.#inboxes = work.inboxes;
		this.#resumes = new SessionResumes({ reach, past, queueOf: instanceId => sessions.get(instanceId)?.row().queue ?? EMPTY_QUEUE });
		// Private sessions' files poke the views that follow them, but no format lists them, so they never show as past sessions.
		this.#loops = new Loops([...SESSION_FORMATS, { root: privateSessionsDir, createRoot: true }], {
			onRegistryTick: async () => {
				if (broadcasts.listening()) await this.#registry.list();
				else this.#registry.missed();
			},
			onFileChange(path) {
				views.poke(path);
				return files.touch(path);
			},
			onListRefresh: async () => {
				if (await files.refresh()) this.#onFilesChanged();
			},
			onRescanTick: () => this.#rescanFiles(),
			onUsageTick: () => this.#usage.tick(broadcasts.listening()),
			onMinuteTick: async () => {
				// Every server shows the sends, and the one that owns the unattended work sends them and saves what it did.
				scheduled.reload();
				broadcasts.pushList("scheduled");
				await notices.check(STOPPED_KINDS);
				this.#fireTriggers();
				if (!this.#claimUnattendedWork()) return;
				// It reads every sandbox's checkout, which takes minutes, so the routines and sends after it do not wait for it.
				void this.#isolationSweep.tick();
				await work.tick();
				await this.#mergeCleanup.tick();
			},
			onNoticeTick: () => notices.check(UPDATE_KINDS),
			onActivityTick: async () => {
				// A switch or a stop another server saved; a change checks the Keep rebased notices.
				prFollowers.keepRebased.reload();
				// The routines' triggers, the pull request watches, and Keep rebased read these checks, so the server that runs them checks without a page too, but only what they watch.
				const reads = prFollowers.wanted();
				const watched = ownerLock.held ? [...watchedKinds(routines.value), ...(reads ? ["pull-request" as const] : [])] : [];
				const kinds = broadcasts.listening() ? ACTIVITY_KINDS : ACTIVITY_KINDS.filter(kind => watched.includes(kind));
				this.#activityFresh = kinds.length === ACTIVITY_KINDS.length;
				if (kinds.length > 0) await notices.check(kinds);
				this.#fireTriggers();
			},
			onPullTick: async () => {
				if (ownerLock.held) await this.#sourceControl.pull(this.#workspaceCwds());
			},
			onDashboardTick: () => notices.check(DASHBOARD_KINDS),
			// Only the owner stops idle processes and what a gone session left, so only it needs the sessions' idle clocks.
			onProcessTick: async () => {
				if (ownerLock.held) await this.#processWatch.tick();
			},
			onDailyTick: async () => {
				if (!ownerLock.held) return;
				this.#pruneActivity();
				await notices.check(HEALTH_KINDS);
			},
		});
		this.#requests = new RequestLedger(this.#relay.handler(createClientHandler({
			sessions,
			views,
			start: startSession,
			lists,
			end: async instanceId => {
				const session = sessions.get(instanceId);
				if (session) await this.#endLive(session, "user");
			},
			moveToPast: sessionId => {
				const cause = this.#sessionEnds.of(sessionId);
				if (interrupted.dismiss(sessionId)) broadcasts.pushPast();
				else if (cause !== null && endSleeps(cause)) this.#ended(sessionId, "user", null);
			},
			renamePast: async (sessionId, title) => {
				const saved = files.savedOf(sessionId);
				if (!saved) throw new Error("This session's file is gone.");
				if (saved.source !== "omp") throw new Error("Only omp sessions can be renamed here.");
				await renameSessionFile(saved.path, title, saved.cwd);
				files.touch(saved.path);
				if (await files.refresh()) this.#onFilesChanged();
			},
			markRead(instanceId) {
				if (sessions.markRead(instanceId)) broadcasts.rosterChanged();
			},
			clearProgramStatus: id => this.#programStatuses.apply({ id, status: null, app: null }),
			stoppedMidTurn: sessionId => interrupted.stoppedMidTurn(sessionId),
			cancelContinue: sessionId => autoContinue.cancel(sessionId),
			sendScheduledNow: id => scheduledRunner.sendNow(id),
			runRoutine: id => runner.runNow(id),
			changeNotices: (ids, op) => notices.apply(ids, op),
			dictation: this.#dictation,
			owner: () => ownerLock.held,
			activity: this.#activity,
			relay: this.#relay,
			})),
			(t, error) => console.error(`omp-agents: ${t} failed: ${errorText(error)}`),
		);
		this.#onLiveUpdate = liveUpdateHandler({
			sessions,
			views,
			moves: this.#moves,
			waits: this.#waits,
			broadcasts,
			reviewDrafts: this.#reviewDrafts,
			privateSessions: this.#privateSessions,
			interrupted,
			loops: this.#loops,
			autoContinue,
		});
	}

	/** Pushes the roster to every page, debounced, such as when a paired machine's rows change. */
	readonly rosterChanged = (): void => this.#broadcasts.rosterChanged();

	/** The HTTP API over this dashboard, admitted by `guards`; `build` is what the server serves, `programStatusToken` what a program outside its terminals reports its status with. */
	routes(guards: Guards, build: ServedBuild, phoneAccess: PhoneAccessRoutesEnv, ssh: SshAccessRoutesEnv, programStatusToken: string): Routes {
		return createRoutes(
			dashboardRouteEnv(
				{
					files: this.#files,
					sessions: this.#sessions,
					broadcasts: this.#broadcasts,
					lists: this.#lists,
					modules: this.#modules,
					saveModule: (id, change) => this.#saveModule(id, change),
					workspaces: this.#workspaces,
					foreignUsage: this.#foreignUsage,
					sourceControl: this.#sourceControl,
					ownerLock: this.#ownerLock,
					integrations: this.#integrations,
					worktrees: this.#worktrees,
					terminals: this.terminals,
					isolationSweep: this.#isolationSweep,
					mergeQueue: this.#mergeQueue,
					reviewDrafts: this.#reviewDrafts,
					reach: this.#reach,
					selfUpdate: this.#selfUpdate,
					settingsSync: this.#settingsSync,
					activity: this.#activity,
					processWatch: this.#processWatch,
					processSettings: this.#processSettings,
					resourceHistory: this.#resourceHistory,
					waiting: () => [...this.#runner.waiting(), ...this.#scheduledRunner.waiting()].toSorted((a, b) => a.since - b.since),
					knownWorkspaces: () => this.knownWorkspaces(),
					workspaceCwds: () => this.#workspaceCwds(),
					views: this.#views,
					keepRebased: this.#prFollowers.keepRebased,
					routineHooks: routineHooks(this.#routines, () => this.#ownerLock.held, this.#runner, sessionId => this.#sessions.lastReply(sessionId, this.#files.pathOf)),
					programStatuses: this.#programStatuses,
					programStatusToken,
				},
				guards,
				build,
				phoneAccess, this.#machines, ssh,
			),
		);
	}

	/** Settles once {@link start} attached to the sessions the last server left running and learned which survived. */
	get reattached(): Promise<void> {
		return this.#reattached.promise;
	}

	/**
	 * Starts following omp: attaches to the sessions the last server left running, watches the session files, lists the
	 * files, takes the owner lock when it is free, watches the inboxes, checks for the sessions that stopped mid-turn, lists
	 * the registry, and starts the loops; `publisher` is the server now listening.
	 */
	async start(publisher: Publisher): Promise<void> {
		this.#publisher = publisher;
		// Before the runners recover, so a session that survived counts as neither interrupted nor stopped with the server.
		await reattachAll(this.#sessions, (request, instanceId) => this.#joinFor(request, instanceId), instanceId => this.#privateSessions.has(instanceId), survived => this.#interrupted.recover(survived));
		// A private session whose omp exited while no server ran is deleted, as its exit would have; one this server could not attach to runs on.
		const kept = new Set(keptSessions());
		await this.#privateSessions.sweep(instanceId => kept.has(instanceId) || this.#sessions.get(instanceId) !== undefined);
		this.#reattached.resolve();
		this.#broadcasts.syncRoster();
		this.#loops.watch();
		// Before the owner lock, whose taking drains the inboxes.
		await this.#rescanFiles();
		if (!this.#unattended) console.log("omp-agents: an omp session started this server, so it never runs routines or the file inboxes.");
		else if (!this.#claimUnattendedWork()) {
			const owner = this.#ownerLock.holder();
			console.log(`omp-agents: the server on port ${owner?.port ?? "?"} (pid ${owner?.pid ?? "?"}) runs routines and the file inboxes; this one takes over when it exits.`);
		}
		for (const inbox of this.#inboxes) inbox.watch();
		this.#endInbox.watch();
		// Once the files are listed, so the notice names the sessions that stopped mid-turn with the last server.
		await this.#notices.check(STOPPED_KINDS);
		await this.#registry.list();
		if (this.#ownerLock.held) {
			this.#pruneActivity();
			// A restart starts the daily loop over, so the heartbeat runs now too; the runs it finds name its one notice, which a second look at them keeps.
			void this.#notices.check(HEALTH_KINDS);
		}
		void this.#notices.check(REBASE_KINDS);
		void this.#notices.check(PROJECT_DONE_KINDS);
		this.#loops.start();
		this.#stopMergeQueue = repeat("merge queue", () => this.#mergeQueue.tick(), MERGE_QUEUE_TICK_MS, 0);
	}

	/**
	 * Stops everything that runs on its own first, so no tick publishes while the rest shuts down; then lets go of the
	 * sessions started here, which run on for the next server, hangs up on the shells, writes what the stores have not,
	 * and stops the routine commands still running.
	 */
	async stop(): Promise<void> {
		this.#loops.stop();
		this.#stopMergeQueue();
		for (const inbox of this.#inboxes) inbox.stop();
		this.#endInbox.stop();
		await this.#files.facts.saveCheckpoints();
		await this.#sessions.dispose();
		this.terminals.dispose();
		stopStats();
		this.#activity.close();
		flushJsonFiles();
		// Last, right before exit, so a stopped command's result is not saved as one stopped at its time limit.
		this.#stopping.abort();
	}

	/** What must happen however the process exits, even on a crash: the stores' pending writes, and the owner lock released. */
	exited(): void {
		flushJsonFiles();
		this.#ownerLock.release();
		this.#views.close();
	}

	/** A dashboard socket opened. */
	open(ws: Socket): void {
		this.#requests.open(ws);
		this.#broadcasts.open(ws);
		this.#registry.opened();
		if (!this.#activityFresh) void this.#checkActivity();
		void this.#usage.opened();
	}

	/** A message on a dashboard socket; one that is not a client message is dropped. */
	message(ws: Socket, raw: string | Buffer): void {
		const frame = parseClientMsg(raw)?.ok;
		if (frame) void this.#requests.handle(ws, frame);
	}

	/** A dashboard socket closed: it watches no view any more, and its page's requests wait for its next socket. */
	close(ws: Socket): void {
		this.#views.watch(ws, [], [], []);
		this.#relay.watch(ws, { t: "watch", views: [], trajectories: [], media: [] });
		this.#requests.close(ws);
		this.#dictation.close(ws);
	}

	/** The workspaces sessions count in: live ones first, then saved ones newest first. */
	knownWorkspaces(): string[] {
		const { placement } = this.#files.facts;
		const ran = [...this.#sessions.cwds(), ...this.#files.cwds()].filter(cwd => cwd && !placement.gone(cwd)).map(placement.cwdOf);
		return [...new Set(ran.filter(cwd => !inAppData(cwd)))];
	}

	#workspaceCwds(): string[] {
		const { added, hidden } = this.#workspaces.value;
		return [...new Set([...this.knownWorkspaces(), ...added])].filter(cwd => !hidden.includes(cwd));
	}

	/** Deletes the activity rows older than {@link ACTIVITY_KEPT_DAYS}. */
	#pruneActivity(): void {
		this.#activity.prune(Date.now() - ACTIVITY_KEPT_DAYS * DAY_MS);
	}

	/** How `request` joins the server as session `instanceId`: as a Review session or plain; any loads what the modules the user left on join with, and can wait on another session, resume a past one, move itself, become its project's Pilot, schedule follow-ups to itself, and keep its Workspace's routines. */
	#joinFor(request: StartRequest, instanceId: string): SessionJoin {
		return joinAll([
			this.#reviewDrafts.join(request),
			this.#moves.join(instanceId),
			this.#waits.join(instanceId),
			this.#resumes.join(instanceId),
			this.#starts.join(instanceId),
			this.#pilotAsks.join(instanceId),
			this.#pilotEnds.join(instanceId),
			this.#pilotClaims.join(instanceId),
			this.#followUps.join(instanceId),
			this.#routineTools.join(instanceId),
			this.#prFollowers.watches.join(instanceId),
			...moduleJoins(this.#preferences.value),
		]);
	}

	/**
	 * Ends `session` as **End session** does, then removes the linked worktree it worked in: the one its bash calls last ran in, else its own directory's.
	 * The continue it waits on goes with it, and Past says `cause` ended it, which {@link #ended} acts on.
	 */
	async #endLive(session: LiveSession, cause: EndCause): Promise<void> {
		const { sessionId, instanceId } = session;
		const end = async () => (await session.end(), this.#ended(sessionId, cause, instanceId));
		await endSession(
			{ sessionId, workDir: this.#files.factsOf(sessionId).worktree ?? session.cwd, end },
			dir => this.#worktrees.removeCheckout(dir, `ended session ${sessionId}`),
			worktree => this.#endedWorktrees.record(sessionId, worktree),
		);
		this.#autoContinue.cancel(sessionId);
	}

	/** Ends running session `sessionId` for `cause` as {@link #endLive} does; `false` when it does not run, or only another server started it and `followed` is false. */
	async #endById(sessionId: string, cause: EndCause, followed: boolean): Promise<boolean> {
		const session = this.#sessions.bySessionId(sessionId);
		if (!session || (!this.#sessions.started(session.instanceId) && !followed)) return false;
		await this.#endLive(session, cause);
		return true;
	}

	/** Applies a module change and writes it now; `false`, logged, when the state refuses it or it does not reach the disk. */
	#saveModule<I extends StoredModuleId>(id: I, change: ModuleChanges[I]): boolean {
		try {
			this.#lists.applyModule(id, change);
			return this.#modules[id].flush();
		} catch (err) {
			console.error(`omp-agents: the ${id} module refused a change: ${errorText(err)}`);
			return false;
		}
	}

	/**
	 * Remembers that `cause` ended session `sessionId`, which ran as `instanceId`, `null` when it had stopped already, so Past shows it now, and tells the projects' Pilots, as
	 * {@link ProjectPilots.ended} says: once the changes it left in the inboxes are in, unless the end only stopped it while
	 * idle, the plan steps it left undone are free again.
	 */
	#ended(sessionId: string, cause: EndCause, instanceId: string | null): void {
		this.#sessionEnds.record(sessionId, cause);
		this.#broadcasts.pushPast();
		void this.#pilots.ended(sessionId, cause, instanceId);
	}

	/**
	 * Takes over routines and the file inboxes when no other server runs them, at start or on the minute
	 * tick after the server that ran them is gone, with the same steps either way; whether this server runs them. Losing
	 * them needs no step: every owner action checks the lock as it runs.
	 */
	#claimUnattendedWork(): boolean {
		const was = this.#ownerLock.held;
		if (!this.#unattended) return false;
		const owns = this.#ownerLock.acquire();
		if (owns && !was) {
			console.log("omp-agents: this server now runs routines and the file inboxes.");
			this.#takeOver();
		}
		return owns;
	}

	/** Starts the runs of the routines whose triggers the last check saw news for, on the server that runs routines; another server drops the news. */
	#fireTriggers(): void {
		const news = this.#triggerWatch.take();
		if (news.length > 0 && this.#ownerLock.held) void this.#runner.fire(news).catch((err: unknown) => console.error(`omp-agents: a triggered routine failed to start: ${errorText(err)}`));
	}

	/** Checks the pull requests and Slack for the bell and the routines' triggers. */
	async #checkActivity(): Promise<void> {
		this.#activityFresh = true;
		await this.#notices.check(ACTIVITY_KINDS);
		this.#fireTriggers();
	}

	/** The session list changed: views may now find their file, and the past list is out of date. */
	#onFilesChanged(): void {
		this.#views.sync();
		this.#broadcasts.pushPast();
		void this.#threads.refresh();
		// The first scan reads every transcript; the list shows before it finishes.
		void this.#files.refreshFacts().then(changed => {
			if (changed) this.#broadcasts.pushAll();
		});
	}

	/** List every session file again, for the changes the watcher did not report. */
	async #rescanFiles(): Promise<void> {
		if (await this.#files.scan()) this.#onFilesChanged();
	}
}
