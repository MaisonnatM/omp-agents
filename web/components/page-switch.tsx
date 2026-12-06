import { memo } from "react";
import { newSessionRequest } from "../../src/shared/sessions";
import { NEW_DRAFT_KEY } from "../composer-drafts";
import type { DashboardState } from "../dashboard-state";
import { isModulePage } from "../modules";
import { useModulesOff } from "../modules-off";
import type { SplitAxis } from "../pane-navigation";
import type { Layout, Page } from "../routing";
import { hashForNewSession } from "../routing";
import type { StartOf } from "../starts";
import type { WorkspaceScope } from "../use-workspace-scope";
import type { Inbox } from "../use-inbox";
import { useDashboardActions } from "./dashboard-context";
import { EmptyHome } from "./empty-home";
import { ModuleOffPage } from "./module-off-page";
import { ModulePageView } from "./module-views";
import { InboxPage } from "./inbox/page";
import { BoardPage } from "./board/page";
import { PipelinePage } from "./pipeline/page";
import { PullRequestsPage } from "./pull-requests/pull-requests-page";
import { NewSession } from "./new-session";
import { NotificationsPage } from "./notices";
import { RoutinesPage } from "./routines/routines-page";
import { PaneGrid } from "./pane-grid";
import { SettingsPage } from "./settings/settings-page";
import { ScheduledSession } from "./scheduled-session";
import { useScheduleSend } from "./scheduled";

/** The page state's fields the pages read, each the same object until it changes, so a socket update to any other field skips the page. */
type PageState = Pick<
	DashboardState,
	"hosts" | "remoteHosts" | "past" | "lastHosts" | "layout" | "splits" | "models" | "modules" | "routines" | "held" | "workspaceList" | "trustedProjects" | "newSessionCompletions" | "connected" | "rosterError" | "notices"
>;

interface PageSwitchProps extends PageState {
	/** The page covering the panes; `null` while the panes show. */
	page: Page | null;
	/** The new session under way or failed, if there is one. */
	newStart: StartOf<"new"> | null;
	scope: WorkspaceScope;
	/** The Inbox the app computes once, which the sidebar's count shares. */
	inbox: Inbox;
	/** Where a new session starts when nothing picks a directory. */
	defaultWorkspace: string;
	maximized: boolean;
	/** The right sidebar shows the focused session's details. */
	hasDetails: boolean;
	rightOpen: boolean;
	show: (layout: Layout) => void;
	close: (index: number) => void;
	resize: (axis: SplitAxis, ratio: number) => void;
	toggleSidebar: (side: "right") => void;
}

/** The main area: the page the URL names, or the panes. */
export const PageSwitch = memo(function PageSwitch({
	page,
	hosts,
	remoteHosts,
	past,
	lastHosts,
	layout,
	splits,
	models,
	modules,
	routines,
	held,
	workspaceList,
	trustedProjects,
	newSessionCompletions,
	connected,
	rosterError,
	notices,
	newStart,
	scope,
	inbox,
	defaultWorkspace,
	maximized,
	hasDetails,
	rightOpen,
	show,
	close,
	resize,
	toggleSidebar,
}: PageSwitchProps) {
	const { send, start, dismissStart } = useDashboardActions();
	const scheduleSend = useScheduleSend();
	const [modulesOff] = useModulesOff();
	const { visible, workspaces, workspace, pickWorkspace } = scope;
	const shown = page;
	if (shown && isModulePage(shown)) {
		if (modulesOff.has(shown.kind)) return <ModuleOffPage page={shown} />;
		return <ModulePageView page={shown} states={modules} disabled={!connected} core={{ sessions: { hosts, past }, workspaces }} />;
	}
	switch (shown?.kind) {
		case "new": {
			const cwd = shown.cwd ?? defaultWorkspace;
			return (
				<NewSession
					cwd={cwd}
					workspaces={workspaces}
					launch={newStart}
					connected={connected}
					completions={newSessionCompletions}
					onComplete={(reqId, text, cursor) => send({ t: "complete", reqId, scope: { kind: "new", cwd }, text, cursor })}
					onPickCwd={next => {
						// A failed start's error is about the directory left behind.
						dismissStart("new");
						location.hash = hashForNewSession({ cwd: next, projectId: shown.projectId, stepIds: shown.stepIds });
					}}
					onStart={(op, on) => start({ kind: "new", cwd: on?.cwd ?? cwd, machine: on?.machine ?? null, ...op, projectId: shown.projectId, stepIds: shown.stepIds })}
					onSchedule={(op, when) => scheduleSend({ kind: "start", request: newSessionRequest(cwd, op.prompt, { ...op, projectId: shown.projectId, stepIds: shown.stepIds }) }, when)}
					projectId={shown.projectId}
					onDropProject={() => {
						location.hash = hashForNewSession({ cwd: shown.cwd });
					}}
					draftKey={NEW_DRAFT_KEY}
				/>
			);
		}
		case "scheduled":
			return <ScheduledSession id={shown.id} workspaces={workspaces} connected={connected} completions={newSessionCompletions} />;
		case "settings":
			return <SettingsPage section={shown.section} cwd={workspace} workspaces={workspaces} onPickWorkspace={pickWorkspace} workspaceList={workspaceList} trustedProjects={trustedProjects} />;
		case "inbox":
			return <InboxPage inbox={inbox} hosts={visible.hosts} lastHosts={lastHosts} models={models} workspaces={workspaces} />;
		case "board":
			return <BoardPage hosts={hosts} connected={connected} rosterError={rosterError} />;
		case "pipeline":
			return <PipelinePage hosts={hosts} connected={connected} rosterError={rosterError} />;
		case "pull-requests":
			return <PullRequestsPage hosts={visible.hosts} past={visible.past} route={shown} />;
		case "routines":
			return <RoutinesPage filter={shown.workspace} newIn={shown.workspace ?? workspace ?? defaultWorkspace} workspaces={workspaces} route={shown.routine} routines={routines} held={held} connected={connected} />;
		case "notifications":
			return <NotificationsPage notices={notices} />;
		// Get started is a dialog over the home, which `GetStarted` in `web/app.tsx` draws.
		case "get-started":
		case undefined:
			if (layout.panes.length > 0) {
				return (
					<PaneGrid
						layout={layout}
						hosts={hosts}
						remoteHosts={remoteHosts}
						past={past}
						lastHosts={lastHosts}
						models={models}
						workspaces={workspaces}
						maximized={maximized}
						hasDetails={hasDetails}
						rightOpen={rightOpen}
						show={show}
						close={close}
						ratios={splits.ratios}
						resize={resize}
						toggleSidebar={toggleSidebar}
					/>
				);
			}
			return <EmptyHome live={hosts.length > 0} rosterError={rosterError} />;
		default: {
			const never: never = shown;
			return never;
		}
	}
});
