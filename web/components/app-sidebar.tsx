import { IconMagnifyingGlass } from "central-icons";
import { memo, type ReactNode, useLayoutEffect } from "react";
import type { Project } from "../../src/shared/projects";
import type { View } from "../../src/shared/sessions";
import { Button } from "@/components/ui/button";
import { SidebarContent } from "@/components/ui/sidebar";
import { QUICK_TOOLTIP_DELAY, Tooltip } from "@/components/ui/tooltip";
import { useRegionHeight } from "@/hooks/use-region-height";
import { activityControl } from "../activity";
import type { DashboardState } from "../dashboard-state";
import type { Page, SettingsRoute, SidebarTab } from "../routing";
import { shortcutLabels } from "../shortcuts";
import type { NavRow } from "../sidebar-tabs";
import type { SessionLists } from "../use-session-lists";
import type { WorkspaceScope } from "../use-workspace-scope";
import { AppMark } from "./app-mark";
import { useDashboardStatus } from "./dashboard-context";
import { Roster } from "./roster";
import { SidebarNav } from "./sidebar-nav";
import { SidebarSearchLine } from "./sidebar-search-line";
import { SidebarUsage } from "./sidebar-usage";

const NO_VIEWS: View[] = [];

interface AppSidebarProps {
	scope: WorkspaceScope;
	sessions: SessionLists;
	/** The open projects of the selected workspace. */
	projects: readonly Project[];
	page: Page | null;
	/** The panes on screen. */
	panes: View[];
	/** The page icon the page on screen selects. */
	row: NavRow | null;
	onTab: (tab: SidebarTab | "sessions") => void;
	/** The shown tabs, in the user's order. */
	tabs: readonly SidebarTab[];
	/** The open page's own list, shown above the page icons while the sidebar floats, as on a phone; otherwise the page holds it. */
	list: ReactNode;
	settings: SettingsRoute;
	unreadNotices: number;
	/** How many items the Inbox lists, for its icon's dot. */
	inboxCount: number;
	usage: DashboardState["usage"];
	onPickWorkspace: (cwd: string | null) => void;
	onSearch: () => void;
}

/**
 * The left sidebar: the app's row with the command menu, the search line, the roster, and at its foot the page icons and the plan quota.
 * The nodes it hands down are memoized, so a roster message that changes nothing the sidebar shows leaves it alone.
 */
export const AppSidebar = memo(function AppSidebar({
	scope: { workspaces, visible },
	sessions: { sections, machines, query, setQuery },
	projects,
	page,
	panes,
	row,
	onTab,
	tabs,
	list,
	settings,
	unreadNotices,
	inboxCount,
	usage,
	onPickWorkspace,
	onSearch,
}: AppSidebarProps) {
	const { connected } = useDashboardStatus();
	const [footRef, footHeight] = useRegionHeight();
	// The toasts sit outside the sidebar's tree, and on a phone show above its foot.
	useLayoutEffect(() => {
		document.documentElement.style.setProperty("--sidebar-foot-height", `${footHeight ?? 0}px`);
	}, [footHeight]);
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
			<SidebarSearchLine workspaces={workspaces} hosts={visible.hosts} machines={machines} onPick={onPickWorkspace} query={query} onQuery={setQuery} />
			<SidebarContent>
				<Roster sections={sections} projects={projects} machines={machines} query={query} open={page ? NO_VIEWS : panes} projectOpen={page?.kind === "projects" ? page : null} />
			</SidebarContent>
			<div ref={footRef} className="shrink-0">
				<SidebarNav tabs={tabs} current={row} inboxCount={inboxCount} list={list} onTab={onTab} settingsRoute={settings} unreadNotices={unreadNotices} />
				<SidebarUsage usage={usage} />
			</div>
		</div>
	);
});
