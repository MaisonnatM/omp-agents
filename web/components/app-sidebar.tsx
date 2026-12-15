import { memo, type ReactNode } from "react";
import type { View } from "../../src/shared/sessions";
import { SidebarContent } from "@/components/ui/sidebar";
import type { Page, SettingsRoute, SidebarTab } from "../routing";
import type { NavRow } from "../sidebar-tabs";
import type { SessionLists } from "../use-session-lists";
import { AppMark } from "./app-mark";
import { useDashboardActions, useDashboardStatus } from "./dashboard-context";
import { Roster } from "./roster";
import { SidebarActions, SidebarNav } from "./sidebar-nav";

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
	unreadNotices: number;
	/** How many items the Inbox lists, for its row's count. */
	inboxCount: number;
	/** The sessions routine runs started, which the roster lists in their own section. */
	routineSessionIds: ReadonlySet<string>;
	onSearch: () => void;
}

/**
 * The left sidebar, as ChatGPT's: the app's row, New conversation and Search, the roster, and at its foot the other pages and Settings.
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
	unreadNotices,
	inboxCount,
	routineSessionIds,
	onSearch,
}: AppSidebarProps) {
	const { connected } = useDashboardStatus();
	const { openNewSession } = useDashboardActions();
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<div className="flex h-(--window-header-height) shrink-0 items-center justify-end pr-2 select-none [-webkit-app-region:drag] *:[-webkit-app-region:no-drag]">
				<h1 className="sr-only">omp sessions</h1>
				{/* The sidebar's toggle rides over this corner, from `DashboardSidebar`, so it can glide to the strip a hidden sidebar leaves. */}
				<span aria-hidden className="size-7 shrink-0" />
			</div>
			<div className="mx-2 flex h-8 shrink-0 items-center gap-1.5 pl-2">
				<AppMark className="size-4 shrink-0" />
				<span aria-hidden className="text-[15px] font-medium tracking-tight">omp</span>
			</div>
			{!connected && <p className="mx-3 mb-1 rounded-md bg-destructive/10 px-3 py-1.5 text-xs text-destructive-foreground">Lost the dashboard server. Retrying…</p>}
			<SidebarActions onNewConversation={() => openNewSession()} onSearch={onSearch} />
			<SidebarContent>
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
				/>
			</SidebarContent>
			<SidebarNav
				tabs={tabs}
				current={row}
				counts={{ inbox: { count: inboxCount, says: count => (count === 1 ? "1 needs you" : `${count} need you`) } }}
				list={list}
				onTab={onTab}
				settingsRoute={settings}
				unreadNotices={unreadNotices}
			/>
		</div>
	);
});
