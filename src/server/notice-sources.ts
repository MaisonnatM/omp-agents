/** What the bell's checks read, from omp, the dashboard's checkout, GitHub, Slack, and the dashboard's own parts. */
import { batteryWhileWorking } from "../calm";
import { integrationFetch, integrationSignedIn } from "../integrations";
import { agentModelUpdates, modelUpdates, upgradeModel } from "../settings";
import { lossesOfUpdate } from "../omp/patches";
import { installedOmp, latestOmp, updateOmp } from "../omp/release";
import { readCreditRuns } from "../omp/stats";
import { displayPath } from "../paths";
import { loadPullRequests } from "../pull-requests";
import { erroredRuns } from "../routine-health";
import type { KeepRebased } from "./keep-rebased";
import { agentOn } from "../shared/moves";
import type { RosterHost } from "../shared/sessions";
import { waitingOnYou } from "../slack-messages";
import type { PullRequestList } from "../shared/github";
import type { InterruptedSessions } from "./interrupted";
import { doneProjectsOf, type NoticeSources } from "./notices";
import { pullRequestSightings, SLACK_SCOPE, slackSightings, type TriggerWatch } from "./routine-triggers";
import { sessionRunTurn } from "./routine-turns";
import type { RoutinesFile } from "./routines-file";
import type { SelfUpdate } from "./self-update";
import type { SessionFiles } from "./session-files";
import type { UsagePoll } from "./usage-poll";
import type { PrivateDeleting, SetAsideChange } from "../shared/notices";
import type { Project } from "../shared/projects";
import type { SyncProblem } from "../shared/settings-sync";

/** The dashboard's parts the bell's checks read. */
export interface NoticeSourcesDeps {
	selfUpdate: SelfUpdate;
	knownWorkspaces(): string[];
	hosts(): RosterHost[];
	triggerWatch: TriggerWatch;
	/** Hands the pull request watches the list the activity check read. */
	learnPullRequests(list: PullRequestList): void;
	/** **Keep rebased**, which rebases after each list the activity check reads and names the rebases it stopped. */
	keepRebased: KeepRebased;
	pushRoster(): void;
	usage(): UsagePoll;
	files: SessionFiles;
	interrupted: InterruptedSessions;
	routines: RoutinesFile;
	/** The private sessions the idle session stop deletes within five minutes, as the process watch last found them. */
	privateDeletes(): PrivateDeleting[];
	/** The agents' changes the modules' inboxes set aside since the server started. */
	setAsides(): SetAsideChange[];
	/** Every project, archived ones too. */
	projects(): readonly Project[];
	/** Why settings sync waits on the user, or `null`. */
	syncProblem(): SyncProblem | null;
}

export function noticeSources(deps: NoticeSourcesDeps): NoticeSources {
	const { selfUpdate, triggerWatch, files, interrupted, routines } = deps;
	return {
		latestOmp,
		installedOmp,
		lossesOfUpdate,
		updateOmp,
		modelUpdates,
		upgradeModel,
		agentModelUpdates,
		dashboardNews: () => selfUpdate.news(),
		updateDashboard: () => selfUpdate.update(),
		pullRequests: async () => {
			const list = await loadPullRequests(deps.knownWorkspaces(), false);
			const agent = agentOn(deps.hosts());
			triggerWatch.learn(pullRequestSightings(list, agent));
			deps.learnPullRequests(list);
			deps.keepRebased.read(list);
			// A row shows its watched pull requests' checks, which this list may have changed.
			deps.pushRoster();
			return { list, agent };
		},
		slack: async () => {
			// Signed out, Slack answers nothing, so its next answer, once signed in, is a baseline rather than news.
			if (!(await integrationSignedIn("slack"))) {
				triggerWatch.forgetScope(SLACK_SCOPE);
				return [];
			}
			const found = await waitingOnYou(integrationFetch("slack"), Date.now());
			triggerWatch.learn(slackSightings(found));
			return found;
		},
		plans: async () => {
			const usage = deps.usage().report;
			if (usage === null) throw new Error("omp usage has not run yet");
			if (usage.error !== null) throw new Error(usage.error);
			return usage.plans;
		},
		creditRuns: () => readCreditRuns(Date.now()),
		stoppedSessions: () =>
			interrupted.midTurn().map(sessionId => {
				const saved = files.savedOf(sessionId);
				return { sessionId, title: saved?.title ?? null, cwdDisplay: saved ? displayPath(saved.cwd) : null };
			}),
		erroredRuns: async () => {
			const working = new Set(deps.hosts().flatMap(host => (host.status === "idle" ? [] : [host.sessionId])));
			return erroredRuns(routines.value, Date.now(), (sessionId, at) => sessionRunTurn(files.pathOf(sessionId), at, working.has(sessionId)));
		},
		rebaseStops: () => deps.keepRebased.stops,
		privateDeletes: deps.privateDeletes,
		setAsides: deps.setAsides,
		doneProjects: () => doneProjectsOf(deps.projects()),
		battery: () => batteryWhileWorking(deps.hosts()),
		syncProblem: deps.syncProblem,
		now: Date.now,
	};
}
