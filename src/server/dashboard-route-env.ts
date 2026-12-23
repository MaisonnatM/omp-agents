/** The HTTP API's {@link RouteEnv} over the dashboard's parts, handing each route group only its part. */
import type { ForeignUsage } from "../foreign/usage";
import type { Integrations } from "../integrations";
import { startOwnedService } from "../omp/daemons";
import { checkOutPullRequest } from "../pull-request-checkout";
import { rebasePullRequest } from "../pull-request-rebase";
import type { ServedBuild } from "../served-build";
import type { SettingsSync } from "../settings-sync";
import type { ModuleChanges, ModuleFiles, StoredModuleId } from "../modules";
import type { StartRequest, StartResult } from "../shared/sessions";
import type { SourceControl } from "../source-control";
import type { Terminals } from "../terminals";
import type { Worktrees } from "../worktrees";
import type { OwnerLock } from "../../templates/omp/agent/extensions/github/owner-lock";
import type { ActivityStore } from "./activity-store";
import type { Broadcasts } from "./broadcasts";
import { startDevServer } from "./dev-server";
import type { Guards } from "./http";
import type { IsolationSweep } from "./isolation-sweep";
import { heavyDir } from "./heavy-focus";
import { readHeavyQueue } from "./heavy-queue";
import type { ListRegistry } from "./list-registry";
import type { LiveSessions } from "./live-sessions";
import type { MergeQueue } from "./merge-queue";
import type { KeepRebased } from "./keep-rebased";
import type { Machines } from "./machines";
import type { PhoneAccessRoutesEnv } from "./phone-access-routes";
import type { SshAccessRoutesEnv } from "./ssh-access-routes";
import type { ProcessSettingsFile } from "./process-settings-file";
import type { ReviewDrafts } from "./review-drafts";
import type { RouteEnv } from "./routes";
import type { RoutineRoutesEnv } from "./routine-routes";
import type { ProgramStatuses } from "./program-statuses";
import type { SelfUpdate } from "./self-update";
import type { SessionFiles } from "./session-files";
import type { ResourceHistory } from "./resource-history";
import type { WaitingWork } from "../shared/resources";
import { SessionPlaygrounds } from "./session-playground";
import type { SessionProcessWatch } from "./session-processes";
import type { WorkspacesFile } from "./workspaces-file";
import type { Views } from "./views";

/** How the routes reach sessions: start one, or send one a follow-up, resuming it when it ended. */
export interface RouteReach {
	start(request: StartRequest): Promise<StartResult>;
	prompt(sessionId: string, text: string): Promise<void>;
}

/** The dashboard's parts the HTTP API reads and acts through. */
export interface DashboardRouteParts {
	files: SessionFiles;
	sessions: LiveSessions;
	broadcasts: Broadcasts;
	lists: ListRegistry;
	/** Every stored module's state, which module routes read. */
	modules: ModuleFiles;
	/** Applies a module change and writes it now; `false`, logged, when the state refuses it or it does not reach the disk. */
	saveModule<I extends StoredModuleId>(id: I, change: ModuleChanges[I]): boolean;
	workspaces: WorkspacesFile;
	foreignUsage: ForeignUsage;
	sourceControl: SourceControl;
	ownerLock: OwnerLock;
	integrations: Integrations;
	worktrees: Worktrees;
	terminals: Terminals;
	isolationSweep: IsolationSweep;
	mergeQueue: MergeQueue;
	/** **Keep rebased**, whose switch `/api/keep-rebased` reads and changes. */
	keepRebased: KeepRebased;
	reviewDrafts: ReviewDrafts;
	reach: RouteReach;
	selfUpdate: SelfUpdate;
	settingsSync: SettingsSync;
	activity: ActivityStore;
	processWatch: SessionProcessWatch;
	processSettings: ProcessSettingsFile;
	resourceHistory: ResourceHistory;
	/** The routine runs and scheduled sends that wait to start, oldest first, which Resources lists while unattended work waits. */
	waiting(): WaitingWork[];
	/** The workspaces sessions count in: live ones first, then saved ones newest first. */
	knownWorkspaces(): string[];
	/** What a routine's webhook reads and starts. */
	routineHooks: RoutineRoutesEnv;
	/** The statuses programs outside the dashboard's terminals report, and the token they report with. */
	programStatuses: ProgramStatuses;
	programStatusToken: string;
	/** The known workspaces and the ones Settings added, without the hidden ones. */
	workspaceCwds(): string[];
	/** The views the sockets watch, whose trajectories hold the whole text of the steps they cut. */
	views: Views;
}

/** The HTTP API's env over `parts`, admitted by `guards`; `build` is what the server serves. */
export function dashboardRouteEnv(parts: DashboardRouteParts, guards: Guards, build: ServedBuild, phoneAccess: PhoneAccessRoutesEnv, machines: Machines, ssh: SshAccessRoutesEnv): RouteEnv {
	const { files, sessions, broadcasts, lists, sourceControl, mergeQueue, reviewDrafts, selfUpdate, processWatch, processSettings, resourceHistory } = parts;
	const playgrounds = new SessionPlaygrounds({ fileOf: sessionId => sessions.fileOf(sessionId, files.pathOf), start: startOwnedService });
	return {
		guards,
		modules: {
			workspaces: () => parts.workspaceCwds(),
			async startSession(request) {
				const result = await parts.reach.start(request);
				if (!result.ok) return { ok: false, error: result.error };
				const sessionId = sessions.started(result.instanceId)?.sessionId;
				return sessionId ? { ok: true, sessionId } : { ok: false, error: "The session exited as it started." };
			},
			workspaceOf(sessionId) {
				const saved = files.savedOf(sessionId);
				return saved ? files.facts.placement.cwdOf(saved.cwd) : (sessions.bySessionId(sessionId)?.cwd ?? null);
			},
			promptSession: (sessionId, text) => parts.reach.prompt(sessionId, text),
			value: id => parts.modules[id].value,
			apply: (id, change) => parts.saveModule(id, change),
		},
		sessions: {
			knownWorkspaces: () => parts.knownWorkspaces(),
			addedCwds: () => parts.workspaces.value.added,
			changeWorkspaces: change => void lists.apply("workspaces", change),
			changeProjectTrust: change => void lists.apply("project-trust", change),
			summaryOf(sessionId) {
				const saved = files.savedOf(sessionId);
				return saved && { file: saved.path, title: saved.title, workspace: files.facts.placement.cwdOf(saved.cwd) };
			},
			foreignUsage: () => parts.foreignUsage.read(),
			placeOf(sessionId) {
				const file = files.pathOf(sessionId);
				const saved = files.savedOf(sessionId);
				if (!file || !saved) return null;
				return { file, dir: files.factsOf(sessionId).worktree ?? sessions.bySessionId(sessionId)?.cwd ?? saved.cwd, changedPaths: () => files.facts.changedPathsOf(file) };
			},
			learnHeads(repo, pullRequests) {
				if (files.facts.learnHeads(repo, pullRequests)) broadcasts.pushAll();
			},
			searchConversations: query => files.searchConversations(query),
			sourceControl: () => sourceControl.answer(parts.workspaceCwds()),
			changeSourceControl: change => {
				if (sourceControl.apply(change) && change.op !== "clean-up" && parts.ownerLock.held) void sourceControl.pull(parts.workspaceCwds());
			},
		},
		integrations: parts.integrations,
		files: { worktrees: parts.worktrees, terminals: parts.terminals, fileDirsOf: files.fileDirsOf },
		artifacts: { sessionFileOf: id => sessions.fileOf(id, files.pathOf) },
		trajectories: { stepText: (view, key) => parts.views.stepText(view, key) },
		storage: parts.isolationSweep,
		pullRequests: {
			changeMergeQueue: async change => {
				const merged = await mergeQueue.apply(change);
				return { merges: [...mergeQueue.list], merged };
			},
			previewReviewDraft: pr => reviewDrafts.preview(pr),
			postReviewDraft: (pr, submit) => reviewDrafts.post(pr, submit),
			checkOutPullRequest: checkout => checkOutPullRequest(checkout, parts.reach.start),
			rebasePullRequest,
			keepRebased: () => parts.keepRebased.answer,
			changeKeepRebased: change => {
				parts.keepRebased.apply(change);
				return parts.keepRebased.answer;
			},
		},
		dashboard: { build, status: () => selfUpdate.status(), update: () => selfUpdate.update(), changelog: () => selfUpdate.changelog() },
		sync: parts.settingsSync,
		activity: parts.activity,
		processes: {
			list: () => processWatch.list(),
			stop: ({ instanceId, id }) => processWatch.stop(instanceId, id),
			resources: async () => {
				const view = await processWatch.view();
				return { ...view, waiting: view.holds === null ? [] : parts.waiting(), heavy: readHeavyQueue(heavyDir()) };
			},
			history: hours => resourceHistory.read(hours),
			startServer: async instanceId => {
				const session = sessions.get(instanceId);
				if (!session) throw new Error("That session no longer runs.");
				return startDevServer(session.sessionId, files.factsOf(session.sessionId).worktree ?? session.cwd, startOwnedService);
			},
			playground: (sessionId, listed) => playgrounds.read(sessionId, listed),
			startPlayground: ({ sessionId, url }) => playgrounds.start(sessionId, url),
			settings: () => {
				processSettings.reload();
				return processSettings.value;
			},
			changeSettings: settings => {
				processSettings.apply(settings);
				return processSettings.value;
			},
		},
		phoneAccess,
		machines,
		ssh,
		routines: parts.routineHooks,
		programStatus: { token: parts.programStatusToken, report: update => parts.programStatuses.apply(update) },
	};
}
