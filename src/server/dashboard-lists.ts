/** The dashboard's whole lists, each with the message every page gets and, for the ones a page edits, its store's reducer. */
import { workspaceFor } from "../paths";
import { listedRoutines } from "../routines";
import type { MergeQueue } from "./merge-queue";
import type { ListEntries } from "./list-registry";
import type { LiveSessions } from "./live-sessions";
import type { Notices } from "./notices";
import type { PinsFile } from "./pins-file";
import type { PreferencesFile } from "./preferences-file";
import type { ProgramStatuses } from "./program-statuses";
import type { ProjectTrustFile } from "./project-trust-file";
import type { RepairsFile } from "./repairs-file";
import type { ReviewDrafts } from "./review-drafts";
import type { RoutinesFile } from "./routines-file";
import type { ScheduledFile } from "./scheduled-file";
import type { Threads } from "./threads";
import type { WorkspacesFile } from "./workspaces-file";

/** The stores behind the lists. */
export interface DashboardListStores {
	routines: RoutinesFile;
	scheduled: ScheduledFile;
	workspaces: WorkspacesFile;
	projectTrust: ProjectTrustFile;
	pins: PinsFile;
	repairs: RepairsFile;
	preferences: PreferencesFile;
	notices: Notices;
	sessions: Pick<LiveSessions, "jobs">;
	reviewDrafts: ReviewDrafts;
	threads: Threads;
	programStatuses: ProgramStatuses;
	/** Why the routines' queued runs wait, on the server that runs routines; `null` on any other, whose pages never hear why. */
	held(): string | null;
	/** The merge queue, for its merges and the pull requests it merged at a newer head. */
	mergeQueue(): Pick<MergeQueue, "list" | "newerHeads">;
}

export function dashboardLists(stores: DashboardListStores): ListEntries {
	const { routines, scheduled, workspaces, projectTrust, pins, repairs, preferences, notices, sessions, reviewDrafts, threads, programStatuses } = stores;
	return {
		routines: {
			// A run's output stays out: the Routines page reads it over HTTP.
			msg: () => ({ t: "routines", routines: listedRoutines(routines.value), held: stores.held() }),
			apply: change => routines.apply(change, Date.now()),
		},
		scheduled: { msg: () => ({ t: "scheduled", sends: scheduled.value }), apply: change => scheduled.apply(change, Date.now()) },
		workspaces: {
			msg: () => {
				const [added, hidden, order] = [workspaces.value.added, workspaces.value.hidden, workspaces.value.order].map(cwds => cwds.map(workspaceFor));
				return { t: "workspaces", list: { added, hidden, order } };
			},
			apply: change => workspaces.apply(change),
		},
		"project-trust": { msg: () => ({ t: "project-trust", projects: projectTrust.projects() }), apply: change => projectTrust.apply(change) },
		pins: { msg: () => ({ t: "pins", sessionIds: pins.value }), apply: change => pins.apply(change) },
		repairs: { msg: () => ({ t: "repairs", sessionIds: repairs.value }) },
		preferences: { msg: () => ({ t: "preferences", values: preferences.value }), apply: change => preferences.apply(change) },
		notices: { msg: () => ({ t: "notices", list: notices.list }) },
		merges: {
			msg: () => {
				const { list, newerHeads } = stores.mergeQueue();
				return { t: "merges", list: [...list], newerHeads: [...newerHeads] };
			},
		},
		jobs: { msg: () => ({ t: "jobs", jobs: sessions.jobs() }) },
		"review-drafts": { msg: () => ({ t: "review-drafts", list: reviewDrafts.list }), apply: edit => reviewDrafts.edit(edit) },
		threads: { msg: () => ({ t: "threads", list: [...threads.list] }) },
		"program-statuses": { msg: () => ({ t: "program-statuses", list: programStatuses.list }) },
	};
}
