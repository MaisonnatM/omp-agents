/** The React contexts that hand the dashboard's stable actions and changing status to the sidebar, panes, and pages. */
import { createContext, useContext } from "react";
import type { NewerHeadMerge, QueuedMerge } from "../../src/shared/merge-queue";
import type { Notice } from "../../src/shared/notices";
import type { Project } from "../../src/shared/projects";
import type { ShownThread } from "../threads";
import type { ReviewDraft } from "../../src/shared/review-drafts";
import type { FileTarget } from "../file-paths";
import type { MentionLists } from "../mentions";
import type { WindowScope } from "../sessions";
import type { StartOf } from "../starts";
import type { Dashboard } from "../use-dashboard";
import type { SessionLists } from "../use-session-lists";

/**
 * What the sidebar, the panes, and the pages ask of the dashboard. Every function is stable for the page's lifetime, so
 * a component that reads only these, such as a session row, renders for none of the dashboard's changes.
 */
export interface DashboardActions {
	send: Dashboard["send"];
	request: Dashboard["request"];
	open: Dashboard["open"];
	focus: Dashboard["focus"];
	start: Dashboard["start"];
	dismissStart: Dashboard["dismissStart"];
	openNewSession: Dashboard["openNewSession"];
	closeNewSession: Dashboard["closeNewSession"];
	changeModule: Dashboard["changeModule"];
	/**
	 * End running session `instanceId`, then move its panes along once the server ended it; a failure shows as a toast.
	 * Resolves `true` once the server ended it, `false` when it was already ending or could not end.
	 */
	end: (instanceId: string) => Promise<boolean>;
	/** Open the text, image, or video file `target` names in the file dialog. */
	openFile: (target: FileTarget) => void;
	/** Open the session's goal editor, shared by its header and the focused-session palette command. */
	editGoal: (instanceId: string, focus: "objective" | "budget") => void;
	/** What opens `cwd`'s Models settings by picking it in the sidebar, or `null` when the sidebar cannot pick it, as for `/tmp` or a hidden workspace. */
	workspaceSettings: (cwd: string) => (() => void) | null;
}

export const DashboardActionsContext = createContext<DashboardActions | null>(null);

export function useDashboardActions(): DashboardActions {
	const value = useContext(DashboardActionsContext);
	if (!value) throw new Error("useDashboardActions must be used within the App's DashboardActionsContext.Provider");
	return value;
}

/** What changes while the page runs: the socket's state, the sessions it is starting or ending, and the pull request entry it polls. */
export interface DashboardStatus {
	connected: boolean;
	/** The last start of each kind, under way or failed. */
	starts: {
		fork: StartOf<"fork"> | null;
		thread: StartOf<"thread"> | null;
		resume: StartOf<"resume"> | null;
		quick: StartOf<"quick"> | null;
		pullRequestNew: StartOf<"pull-request-new"> | null;
		resumeAll: StartOf<"resume-all"> | null;
	};
	/** The live sessions the page asked the server to end, by instance id, with the session each ran, until it answers. */
	ending: ReadonlyMap<string, string | null>;
	/**
	 * The scope whose pull request entry `App` polls, as `pullRequestsScope` builds it from {@link DashboardStatus.scope}. A component that wants the pull
	 * requests reads that entry, never another scope's: the unscoped entry asks GitHub about every repository.
	 */
	pullRequestsScope: string;
	/** What this window shows: the sidebar's workspace. */
	scope: WindowScope;
	/** The threads started here, which a transcript shows under the replies they started on. */
	threads: readonly ShownThread[];
	/** The merges the server waits to make until GitHub allows them, which a pull request's row, its details, and a session's stack show. */
	merges: readonly QueuedMerge[];
	/** The latest pull requests the server merged at a head pushed after the merge was queued, which their merged rows tell. */
	newerHeads: readonly NewerHeadMerge[];
	/** The review drafts the server keeps, which a pull request's row and its details show. */
	reviewDrafts: readonly ReviewDraft[];
}

export const DashboardStatusContext = createContext<DashboardStatus | null>(null);

export function useDashboardStatus(): DashboardStatus {
	const value = useContext(DashboardStatusContext);
	if (!value) throw new Error("useDashboardStatus must be used within the App's DashboardStatusContext.Provider");
	return value;
}

/**
 * The page's lists that the composer's `@` menu offers, provided once by `App` apart from {@link DashboardActions}, so a
 * roster change renders only the composers again and not every reader of the dashboard's actions.
 */
export const MentionListsContext = createContext<MentionLists | null>(null);

export function useMentionLists(): MentionLists {
	const value = useContext(MentionListsContext);
	if (!value) throw new Error("useMentionLists must be used within the App's MentionListsContext.Provider");
	return value;
}

/** The open projects, oldest first, which a session row's menu offers to move the session to; none while Projects is off or the list has not arrived. */
export const OpenProjectsContext = createContext<readonly Project[]>([]);

/** The notice that this computer runs on its battery while a session works, which each of its running sessions shows above its transcript; `null` while there is none. */
export const BatteryNoticeContext = createContext<Notice | null>(null);

/** The selected Workspace's session lists, as the sidebar lists them; `null` outside the App. */
export const SessionListsContext = createContext<SessionLists | null>(null);
