import { memo, type ReactNode } from "react";
import type { Notice } from "../../src/shared/notices";
import type { View } from "../../src/shared/sessions";
import type { Workspace } from "../../src/shared/workspaces";
import { SidebarContent } from "@/components/ui/sidebar";
import type { Page, SettingsRoute, SidebarTab } from "../routing";
import type { NavRow } from "../sidebar-tabs";
import type { SessionLists } from "../use-session-lists";
import { AppMark } from "./app-mark";
import { useDashboardActions, useDashboardStatus } from "./dashboard-context";
import { Roster } from "./roster";
import { NotificationsBell, SidebarActions, SidebarNav, SidebarSearch } from "./sidebar-nav";

const NO_VIEWS: View[] = [];

interface AppSidebarProps {
	sessions: SessionLists;
	page: Page | null;
	/** The panes on screen. */
	panes: View[];
	/** The row of the page list the page on screen selects. */
	row: NavRow | null;
	onTab: (tab: SidebarTab | "sessions") => void;
	/** The shown tabs, in the user's order. */
	tabs: readonly SidebarTab[];
	/** The open page's own list, shown beneath its row while the sidebar floats, as on a phone; otherwise the page holds it. */
	list: ReactNode;
	settings: SettingsRoute;
	/** The notices the bell lists, and how many of them are unread. */
	notices: Notice[];
	unreadNotices: number;
	/** Whether the bell's popover is open; G then N opens it too. */
	noticesOpen: boolean;
	onNoticesOpen: (open: boolean) => void;
	/** How many items the Inbox lists, for its row's count. */
	inboxCount: number;
	/** The sessions routine runs started, which the roster lists only while they wait on your review. */
	routineSessionIds: ReadonlySet<string>;
	onSearch: () => void;
	/** The workspaces the roster's filter offers, the one it shows, `null` for all, and its setter. */
	workspaces: Workspace[];
	workspace: string | null;
	onWorkspace: (cwd: string | null) => void;
}

/**
 * The left sidebar, as ChatGPT's: the app's row with Search and the notification bell, New conversation, the Board, and Routines, the roster, and at its foot the other pages, Machines while a machine is paired, and Settings.
 * The nodes it hands down are memoized, so a roster message that changes nothing the sidebar shows leaves it alone.
 */
export const AppSidebar = memo(function AppSidebar({
	sessions: { lists, projects, pinned, live, machines, query, setQuery, togglePin },
	page,
	panes,
	row,
	onTab,
	tabs,
	list,
	settings,
	notices,
	unreadNotices,
	noticesOpen,
	onNoticesOpen,
	inboxCount,
	routineSessionIds,
	onSearch,
	workspaces,
	workspace,
	onWorkspace,
}: AppSidebarProps) {
	const { connected } = useDashboardStatus();
	const { openNewSession } = useDashboardActions();
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<div className="flex h-(--window-header-height) shrink-0 items-center justify-end pr-2 select-none [-webkit-app-region:drag] *:[-webkit-app-region:no-drag]">
				<h1 className="sr-only">omp conversations</h1>
				{/* The sidebar's toggle rides over this corner, from `DashboardSidebar`, so it can glide to the strip a hidden sidebar leaves. */}
				<span aria-hidden className="size-7 shrink-0" />
			</div>
			<div className="mx-2 flex h-8 shrink-0 items-center gap-1.5 pr-2 pl-2">
				<AppMark className="size-4 shrink-0" />
				<span aria-hidden className="text-[15px] font-medium tracking-tight">omp</span>
				<SidebarSearch onSearch={onSearch} />
				<NotificationsBell notices={notices} unread={unreadNotices} open={noticesOpen} onOpenChange={onNoticesOpen} />
			</div>
			{!connected && <p className="mx-3 mb-1 rounded-md bg-destructive/10 px-3 py-1.5 text-xs text-destructive-foreground">Lost the dashboard server. Retrying…</p>}
			<SidebarActions
				onNewConversation={() => openNewSession()}
				tabs={tabs}
				current={row}
				counts={{ inbox: { count: inboxCount, says: count => (count === 1 ? "1 needs you" : `${count} need you`) } }}
				onTab={onTab}
			/>
			{/* The overlay scrollbar draws over the list, so a native one never takes width from the rows when the list grows or the pointer enters. */}
			<SidebarContent viewportClassName="[scrollbar-width:none] [scrollbar-gutter:stable]">
				<Roster
					lists={lists}
					projects={projects}
					pinnedIds={pinned}
					live={live}
					machines={machines}
					query={query}
					onQuery={setQuery}
					onTogglePin={togglePin}
					open={page ? NO_VIEWS : panes}
					projectOpen={page?.kind === "projects" ? page.open : null}
					routineSessionIds={routineSessionIds}
					workspaces={workspaces}
					workspace={workspace}
					onWorkspace={onWorkspace}
				/>
			</SidebarContent>
			<SidebarNav
				tabs={tabs}
				current={row}
				list={list}
				onTab={onTab}
				settingsRoute={settings}
				machines={machines.length > 0}
				machinesOpen={page?.kind === "settings" && page.section === "machines"}
			/>
		</div>
	);
});
