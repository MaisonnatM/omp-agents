import { IconMagnifyingGlass } from "central-icons";
import { memo, type ReactNode } from "react";
import type { View } from "../../src/shared/sessions";
import { Button } from "@/components/ui/button";
import { SidebarContent } from "@/components/ui/sidebar";
import { QUICK_TOOLTIP_DELAY, Tooltip } from "@/components/ui/tooltip";
import { activityControl } from "../activity";
import { workspaceName } from "../../src/shared/workspaces";
import type { Page, SettingsRoute, SidebarTab } from "../routing";
import { shortcutLabels } from "../shortcuts";
import type { NavRow } from "../sidebar-tabs";
import type { SessionLists } from "../use-session-lists";
import type { WorkspaceScope } from "../use-workspace-scope";
import { AppMark } from "./app-mark";
import { useDashboardActions, useDashboardStatus } from "./dashboard-context";
import { Roster } from "./roster";
import { SidebarNav } from "./sidebar-nav";

const NO_VIEWS: View[] = [];

interface AppSidebarProps {
	scope: WorkspaceScope;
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
	onPickWorkspace: (cwd: string | null) => void;
	/** The sessions routine runs started, which the roster lists in their own section. */
	routineSessionIds: ReadonlySet<string>;
	onSearch: () => void;
}

/**
 * The left sidebar: the app's row with the command menu, the page list, and the roster.
 * The nodes it hands down are memoized, so a roster message that changes nothing the sidebar shows leaves it alone.
 */
export const AppSidebar = memo(function AppSidebar({
	scope: { workspaces, workspace, visible },
	sessions: { lists, projects, pinned, groups, machines, query, setQuery, togglePin },
	page,
	panes,
	row,
	onTab,
	tabs,
	list,
	settings,
	unreadNotices,
	inboxCount,
	onPickWorkspace,
	routineSessionIds,
	onSearch,
}: AppSidebarProps) {
	const { connected } = useDashboardStatus();
	const { openNewSession } = useDashboardActions();
	const selectedWorkspace = workspaces.find(({ cwd }) => cwd === workspace);
	const newSessionLabel = selectedWorkspace ? `New session in ${workspaceName(selectedWorkspace.cwdDisplay)}` : "New session";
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
				<Tooltip content="Command menu" shortcut={shortcutLabels("switcher")} side="bottom" delayDuration={QUICK_TOOLTIP_DELAY}>
					<Button {...activityControl("sidebar.command-menu")} variant="ghost" size="icon-compact" className="ml-auto shrink-0 text-muted-foreground" aria-label="Command menu" onClick={onSearch}>
						<IconMagnifyingGlass />
					</Button>
				</Tooltip>
			</div>
			{!connected && <p className="mx-3 mb-1 rounded-md bg-destructive/10 px-3 py-1.5 text-xs text-destructive-foreground">Lost the dashboard server. Retrying…</p>}
			<SidebarNav
				tabs={tabs}
				current={row}
				counts={{ inbox: { count: inboxCount, says: count => (count === 1 ? "1 needs you" : `${count} need you`) } }}
				list={list}
				newSessionLabel={newSessionLabel}
				onNewSession={() => openNewSession()}
				onTab={onTab}
				settingsRoute={settings}
				unreadNotices={unreadNotices}
			/>
			<SidebarContent>
				<Roster
					workspaces={workspaces}
					hosts={visible.hosts}
					lists={lists}
					projects={projects}
					pinnedIds={pinned}
					groups={groups}
					machines={machines}
					query={query}
					onQuery={setQuery}
					onTogglePin={togglePin}
					open={page ? NO_VIEWS : panes}
					projectOpen={page?.kind === "projects" ? page.open : null}
					onPickWorkspace={onPickWorkspace}
					routineSessionIds={routineSessionIds}
				/>
			</SidebarContent>
		</div>
	);
});
