import { memo } from "react";
import type { DashboardState } from "../dashboard-state";
import { isModulePage } from "../modules";
import { useModulesOff } from "../modules-off";
import type { SplitAxis } from "../pane-navigation";
import type { Layout, Page } from "../routing";
import type { WorkspaceScope } from "../use-workspace-scope";
import type { RosterHost } from "../../src/shared/sessions";
import type { Inbox } from "../use-inbox";
import { HomeFooter } from "./home-footer";
import { NewConversationHome } from "./new-session";
import type { NewSessionTarget } from "../use-dashboard";
import type { FailedStart } from "../starts";
import { ModuleOffPage } from "./module-off-page";
import { ModulePageView } from "./module-views";
import { InboxPage } from "./inbox/page";
import { BoardPage } from "./board/page";
import { PullRequestsPage } from "./pull-requests/pull-requests-page";
import { NotificationsPage } from "./notices";
import { RoutinesPage } from "./routines/routines-page";
import { PaneGrid } from "./pane-grid";
import { SettingsPage } from "./settings/settings-page";
import { ScheduledSession } from "./scheduled-session";

/** The page state's fields the pages read, each the same object until it changes, so a socket update to any other field skips the page. */
type PageState = Pick<
	DashboardState,
	"hosts" | "remoteHosts" | "past" | "lastHosts" | "layout" | "splits" | "models" | "modules" | "routines" | "scheduled" | "held" | "workspaceList" | "trustedProjects" | "newSessionCompletions" | "connected" | "rosterError" | "notices"
>;

interface PageSwitchProps extends PageState {
	/** The page covering the panes; `null` while the panes show. */
	page: Page | null;
	scope: WorkspaceScope;
	/** The Inbox the app computes once, which the sidebar's count shares. */
	inbox: Inbox;
	/** Where a new session starts when nothing picks a directory. */
	defaultWorkspace: string;
	/** Where the home's New conversation draft starts. */
	newSession: NewSessionTarget;
	/** The draft's failed start, whose reason it shows; `null` for none. */
	newSessionFailed: FailedStart<"new"> | null;
	maximized: boolean;
	/** The right sidebar shows the focused session's details. */
	hasDetails: boolean;
	rightOpen: boolean;
	/** Tells the app which session the Inbox reader has open, so the right sidebar shows its details. */
	onInboxSession: (host: RosterHost | null) => void;
	/** Receives the element under the Inbox header where the right sidebar goes. */
	inboxDetailsSlot: (element: HTMLElement | null) => void;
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
	scheduled,
	held,
	workspaceList,
	trustedProjects,
	newSessionCompletions,
	connected,
	rosterError,
	notices,
	scope,
	inbox,
	defaultWorkspace,
	newSession,
	newSessionFailed,
	maximized,
	hasDetails,
	rightOpen,
	onInboxSession,
	inboxDetailsSlot,
	show,
	close,
	resize,
	toggleSidebar,
}: PageSwitchProps) {
	const [modulesOff] = useModulesOff();
	const { visible, workspaces, workspace, pickWorkspace } = scope;
	const shown = page;
	if (shown && isModulePage(shown)) {
		if (modulesOff.has(shown.kind)) return <ModuleOffPage page={shown} />;
		return <ModulePageView page={shown} states={modules} disabled={!connected} core={{ sessions: { hosts, past }, workspaces, routines, scheduled }} />;
	}
	switch (shown?.kind) {
		case "scheduled":
			return <ScheduledSession id={shown.id} workspaces={workspaces} connected={connected} completions={newSessionCompletions} />;
		case "settings":
			return <SettingsPage section={shown.section} cwd={workspace} workspaces={workspaces} onPickWorkspace={pickWorkspace} workspaceList={workspaceList} trustedProjects={trustedProjects} />;
		case "inbox":
			return <InboxPage inbox={inbox} hosts={visible.hosts} lastHosts={lastHosts} models={models} workspaces={workspaces} rightOpen={rightOpen} onSession={onInboxSession} toggleRight={() => toggleSidebar("right")} detailsSlot={inboxDetailsSlot} />;
		case "board":
			return <BoardPage hosts={hosts} connected={connected} rosterError={rosterError} />;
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
			return (
				<NewConversationHome
					key={newSession.opened}
					target={newSession}
					defaultWorkspace={defaultWorkspace}
					workspaces={workspaces}
					failed={newSessionFailed}
					connected={connected}
					completions={newSessionCompletions}
					footer={<HomeFooter rosterError={rosterError} />}
				/>
			);
		default: {
			const never: never = shown;
			return never;
		}
	}
});
