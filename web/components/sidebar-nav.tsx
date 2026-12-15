/** The left sidebar's page lists: New conversation, the Inbox, the Board, and Routines at its top, Search and the notification bell beside the app's name, and at its foot the More group, which holds each other shown tab, the modules' included, and Machines while a machine is paired, with Settings under it; while the sidebar floats, the page on screen holds its own list above them. */
import { IconBell, IconChevronRightSmall, IconDevices, IconDotGrid1x3Horizontal, IconEditBig, IconMagnifyingGlass } from "central-icons";
import type { ReactNode } from "react";
import type { Notice } from "../../src/shared/notices";
import { isPhonePage } from "../api";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SidebarGroup, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarMenuNested } from "@/components/ui/sidebar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tooltip } from "@/components/ui/tooltip";
import { activityControl } from "../activity";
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
const TOP_TABS = ["inbox", "board", "routines"] as const satisfies readonly SidebarTab[];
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
				// right-1 puts the pill's edge, not the badge box's padding, at the rows' 8px inset, where the bell and the Workspace names end.
				<SidebarMenuBadge aria-hidden className="right-1">
					<CountPill count={badge.count} />
				</SidebarMenuBadge>
			)}
		</SidebarMenuItem>
	);
}

interface SidebarActionsProps {
	onNewConversation: () => void;
	/** The shown tabs, in the user's order; the Inbox, the Board, and Routines show here when among them. */
	tabs: readonly SidebarTab[];
	/** The row of the page on screen. */
	current: NavRow | null;
	/** The count after a row's label, for the rows that have one, such as the Inbox's. */
	counts: Partial<Record<SidebarTab, NavCount>>;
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

/** The sidebar's top rows, as ChatGPT's and Claude's: New conversation, then the Inbox with its count, the Board, and Routines. */
export function SidebarActions({ onNewConversation, tabs, current, counts, onTab }: SidebarActionsProps) {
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
					<TabRow key={tab} tab={tab} current={current} counted={counts[tab]} onTab={onTab} />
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
	/** The current page's own list, shown above the More group; `null` for none, as when the page holds its list itself. */
	list: ReactNode;
	onTab: (tab: SidebarTab) => void;
	/** The settings section and workspace the Settings row opens. */
	settingsRoute: SettingsRoute;
	/** A paired machine runs sessions, so More holds the Machines row, which opens Settings › Machines, where they list. */
	machines: boolean;
	/** Settings › Machines is on screen, which selects the Machines row rather than Settings. */
	machinesOpen: boolean;
}

/** The sidebar's foot: the More group, which folds, holding each shown tab the top leaves out, a module's as any other, and Machines, then Settings. */
export function SidebarNav({ tabs, current, list, onTab, settingsRoute, machines, machinesOpen }: SidebarNavProps) {
	const [moreOpen, setMoreOpen] = useStoredState(MORE_OPEN_KEY, raw => raw === "true");
	const moreTabs = tabs.filter(tab => !isTopTab(tab));
	// A paired phone leaves Settings › Machines out, so it gets no row either.
	const showMachines = machines && !isPhonePage();
	const inMore = (current !== null && current !== "settings" && !isTopTab(current) && tabs.some(tab => tab === current)) || (showMachines && machinesOpen);
	// The border token, not --sidebar-border, which the theme keeps transparent: the line parts the list from More's rows.
	return (
		<nav aria-label="Pages" className="shrink-0 border-t border-border">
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
					{moreOpen && moreTabs.map(tab => <TabRow key={tab} tab={tab} current={current} counted={undefined} onTab={onTab} />)}
					{moreOpen && showMachines && (
						<SidebarMenuItem>
							<SidebarMenuButton size="short" asChild icon={IconDevices} isActive={machinesOpen}>
								<a href={hashForPage({ kind: "settings", section: "machines" })}>Machines</a>
							</SidebarMenuButton>
						</SidebarMenuItem>
					)}
					<SidebarMenuItem>
						<SidebarMenuButton size="short" icon={IconDotGrid1x3Horizontal} isActive={inMore && !moreOpen} aria-expanded={moreOpen} onClick={() => setMoreOpen(!moreOpen)}>
							More
							<IconChevronRightSmall aria-hidden className={cn("ml-auto size-4 text-muted-foreground transition-transform", moreOpen && "-rotate-90")} />
						</SidebarMenuButton>
					</SidebarMenuItem>
				</SidebarMenu>
			</SidebarGroup>
			<SidebarGroup className="pt-0 pb-2">
				<SidebarMenu>
					<SettingsRow route={settingsRoute} active={current === "settings" && !(showMachines && machinesOpen)} />
				</SidebarMenu>
			</SidebarGroup>
		</nav>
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
