/** The left sidebar's page lists: New conversation, the Board, and Routines at its top, Search and the notification bell beside the app's name, and at its foot the More group, which holds the Inbox, each other shown core tab, and the Modules row, with Settings under it; while the sidebar floats, the page on screen holds its own list above them. */
import { IconBell, IconBlocks, IconChevronRightSmall, IconDotGrid1x3Horizontal, IconEditBig, IconMagnifyingGlass } from "central-icons";
import { type ReactNode, useState } from "react";
import type { Notice } from "../../src/shared/notices";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SidebarGroup, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarMenuNested } from "@/components/ui/sidebar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tooltip } from "@/components/ui/tooltip";
import { activityControl } from "../activity";
import { isWebModuleId } from "../modules";
import { PAGE_ICON } from "../page-icons";
import { hashForPage, type SettingsRoute, type SidebarTab } from "../routing";
import { shortcutLabels } from "../shortcuts";
import { useStoredState } from "../stored-state";
import { type NavRow, TAB_ROWS } from "../sidebar-tabs";
import { cn } from "@/lib/utils";
import { CountPill } from "./count-pill";
import { NotificationsPanel } from "./notices";

/** Whether the More group shows its rows; it starts folded. */
const MORE_OPEN_KEY = "omp-agents.sidebar-more-open";

/** The tabs whose rows sit at the sidebar's top, under New conversation, rather than in More. */
const TOP_TABS = ["board", "routines"] as const satisfies readonly SidebarTab[];
const isTopTab = (tab: NavRow | null): boolean => TOP_TABS.some(top => top === tab);

/** A row's count and how its accessible name says it. */
export interface NavCount {
	count: number;
	says: (count: number) => string;
}

/** A tab's row, with its count after its label when it has one. */
function TabRow({ tab, current, counted, onTab }: { tab: SidebarTab; current: NavRow | null; counted: NavCount | undefined; onTab: (tab: SidebarTab) => void }) {
	const { label, icon } = TAB_ROWS[tab];
	const badge = counted && counted.count > 0 ? counted : undefined;
	return (
		<SidebarMenuItem>
			<Tooltip content={label} shortcut={shortcutLabels(tab)} side="right">
				<SidebarMenuButton size="short" icon={icon} isActive={current === tab} aria-label={badge ? `${label}, ${badge.says(badge.count)}` : undefined} onClick={() => onTab(tab)}>
					{label}
				</SidebarMenuButton>
			</Tooltip>
			{badge && (
				<SidebarMenuBadge aria-hidden>
					<CountPill count={badge.count} />
				</SidebarMenuBadge>
			)}
		</SidebarMenuItem>
	);
}

interface SidebarActionsProps {
	onNewConversation: () => void;
	/** The shown tabs, in the user's order; the Board and Routines show here when among them. */
	tabs: readonly SidebarTab[];
	/** The row of the page on screen. */
	current: NavRow | null;
	onTab: (tab: SidebarTab) => void;
}

/** Search beside the app's name, as Claude's: it opens the command menu. */
export function SidebarSearch({ onSearch }: { onSearch: () => void }) {
	return (
		<Tooltip content="Search" shortcut={shortcutLabels("switcher")}>
			<Button {...activityControl("sidebar.command-menu")} variant="ghost" size="icon-compact" aria-label="Search" className="ml-auto text-muted-foreground hover:text-foreground" onClick={onSearch}>
				<IconMagnifyingGlass />
			</Button>
		</Tooltip>
	);
}

/** The sidebar's top rows, as ChatGPT's and Claude's: New conversation, then the Board and Routines. */
export function SidebarActions({ onNewConversation, tabs, current, onTab }: SidebarActionsProps) {
	return (
		<SidebarGroup className="shrink-0 py-1">
			<SidebarMenu className="gap-px">
				<SidebarMenuItem>
					<Tooltip content="New conversation" shortcut={shortcutLabels("newSession")} side="right">
						<SidebarMenuButton size="short" icon={IconEditBig} onClick={onNewConversation}>
							New conversation
						</SidebarMenuButton>
					</Tooltip>
				</SidebarMenuItem>
				{TOP_TABS.filter(tab => tabs.includes(tab)).map(tab => (
					<TabRow key={tab} tab={tab} current={current} counted={undefined} onTab={onTab} />
				))}
			</SidebarMenu>
		</SidebarGroup>
	);
}

interface SidebarNavProps {
	/** The shown tabs, in the user's order. */
	tabs: readonly SidebarTab[];
	/** The row of the page on screen; `null` for the conversations or a page with no row. */
	current: NavRow | null;
	/** The count after a row's label, for the rows that have one. */
	counts: Partial<Record<SidebarTab, NavCount>>;
	/** The current page's own list, shown above the More group; `null` for none, as when the page holds its list itself. */
	list: ReactNode;
	onTab: (tab: SidebarTab) => void;
	/** The settings section and workspace the Settings row opens. */
	settingsRoute: SettingsRoute;
}

/** The sidebar's foot: the More group, which folds and, folded, counts what its Inbox row counts, then Settings. */
export function SidebarNav({ tabs, current, counts, list, onTab, settingsRoute }: SidebarNavProps) {
	const [moreOpen, setMoreOpen] = useStoredState(MORE_OPEN_KEY, raw => raw === "true");
	const tabRow = (tab: SidebarTab) => <TabRow key={tab} tab={tab} current={current} counted={counts[tab]} onTab={onTab} />;
	const moduleTabs = tabs.filter(isWebModuleId);
	const coreTabs = tabs.filter(tab => tab !== "inbox" && !isTopTab(tab) && !isWebModuleId(tab));
	const waiting = tabs.includes("inbox") ? (counts.inbox?.count ?? 0) : 0;
	const inMore = current !== null && current !== "settings" && !isTopTab(current) && tabs.some(tab => tab === current);
	return (
		<nav aria-label="Pages" className="shrink-0 border-t border-sidebar-border/60">
			{list !== null && (
				<SidebarMenuNested>
					<ScrollArea className="mx-2 mt-1" viewportClassName="scroll-fade max-h-[30svh]">
						{list}
					</ScrollArea>
				</SidebarMenuNested>
			)}
			<SidebarGroup className="py-1">
				<SidebarMenu className="gap-px">
					{/* The rows open above More, so the toggle stays under the pointer and a second click folds them again. */}
					{moreOpen && (
						<>
							{tabs.includes("inbox") && tabRow("inbox")}
							{coreTabs.map(tabRow)}
							{moduleTabs.length > 0 && <ModulesRow tabs={moduleTabs} current={current} onTab={onTab} />}
						</>
					)}
					<SidebarMenuItem>
						<SidebarMenuButton
							size="short"
							icon={IconDotGrid1x3Horizontal}
							isActive={inMore && !moreOpen}
							aria-expanded={moreOpen}
							aria-label={!moreOpen && waiting > 0 ? `More, ${waiting} waiting` : undefined}
							onClick={() => setMoreOpen(!moreOpen)}
						>
							More
							{(moreOpen || waiting === 0) && <IconChevronRightSmall aria-hidden className={cn("ml-auto size-4 text-muted-foreground transition-transform", moreOpen && "-rotate-90")} />}
						</SidebarMenuButton>
						{!moreOpen && waiting > 0 && (
							<SidebarMenuBadge aria-hidden>
								<CountPill count={waiting} />
							</SidebarMenuBadge>
						)}
					</SidebarMenuItem>
				</SidebarMenu>
			</SidebarGroup>
			<SidebarGroup className="pt-0 pb-2">
				<SidebarMenu>
					<SettingsRow route={settingsRoute} active={current === "settings"} />
				</SidebarMenu>
			</SidebarGroup>
		</nav>
	);
}

/** The Modules row: hovering or clicking it opens a popover listing the modules' tabs, and it shows as current while a module's page is open. */
function ModulesRow({ tabs, current, onTab }: { tabs: readonly SidebarTab[]; current: NavRow | null; onTab: (tab: SidebarTab) => void }) {
	const [open, setOpen] = useState(false);
	const active = tabs.find(tab => tab === current);
	return (
		<SidebarMenuItem>
			<Popover open={open} onOpenChange={setOpen} openOnHover delay={300} closeDelay={200}>
				<PopoverTrigger render={<SidebarMenuButton size="short" icon={IconBlocks} isActive={active !== undefined} aria-label={active ? `Modules, ${TAB_ROWS[active].label} open` : undefined} />}>
					Modules
				</PopoverTrigger>
				<PopoverContent side="right" align="end" aria-label="Modules" className="w-48 p-1">
					<SidebarMenu className="gap-px">
						{tabs.map(tab => (
							<SidebarMenuItem key={tab}>
								<SidebarMenuButton
									size="short"
									icon={TAB_ROWS[tab].icon}
									isActive={current === tab}
									onClick={() => {
										setOpen(false);
										onTab(tab);
									}}
								>
									{TAB_ROWS[tab].label}
								</SidebarMenuButton>
							</SidebarMenuItem>
						))}
					</SidebarMenu>
				</PopoverContent>
			</Popover>
		</SidebarMenuItem>
	);
}

interface NotificationsBellProps {
	notices: Notice[];
	unread: number;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

/** The notification bell beside the app's name: its count of unread notices, and hovering or clicking it opens the notices in a popover. */
export function NotificationsBell({ notices, unread, open, onOpenChange }: NotificationsBellProps) {
	return (
		<Popover open={open} onOpenChange={onOpenChange} openOnHover delay={300} closeDelay={200}>
			<PopoverTrigger
				render={
					<Button
						{...activityControl("notices.open")}
						variant="ghost"
						size="icon-compact"
						aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
						className="relative text-muted-foreground hover:text-foreground data-popup-open:text-foreground"
					/>
				}
			>
				<IconBell />
				{/* Placed from the icon's box, which the button's content wraps: the badge's right edge meets the button's, its top the button's, so it covers only the bell's top-right corner and a longer count grows toward the bell rather than past the sidebar. */}
				{unread > 0 && <CountPill count={unread} className="absolute -top-[7px] -right-[7px] h-3 min-w-3 bg-foreground px-[3px] text-[9px] leading-3 text-background ring-2 ring-sidebar" />}
			</PopoverTrigger>
			<PopoverContent side="right" align="start" sideOffset={20} aria-label="Notifications" className="w-auto p-0">
				<NotificationsPanel notices={notices} />
			</PopoverContent>
		</Popover>
	);
}

/** The Settings row, opening `route`'s section. */
export function SettingsRow({ route, active }: { route: SettingsRoute; active: boolean }) {
	return (
		<SidebarMenuItem>
			<Tooltip content="Settings" shortcut={shortcutLabels("settings")} side="right">
				<SidebarMenuButton size="short" asChild icon={PAGE_ICON.settings} isActive={active}>
					<a href={hashForPage({ kind: "settings", ...route })}>Settings</a>
				</SidebarMenuButton>
			</Tooltip>
		</SidebarMenuItem>
	);
}
