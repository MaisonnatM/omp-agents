/** The left sidebar's page list: the Inbox with its count first, Notifications with its unread count, each other shown core tab's page with its count, the Modules row whose popover lists the modules' tabs, and Settings; while the sidebar floats, the page on screen holds its own list beneath its row. */
import { IconBlocks } from "central-icons";
import { Fragment, type ReactNode, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SidebarGroup, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarMenuNested } from "@/components/ui/sidebar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tooltip } from "@/components/ui/tooltip";
import { isWebModuleId } from "../modules";
import { PAGE_ICON } from "../page-icons";
import { hashForNotifications, hashForPage, type SettingsRoute, type SidebarTab } from "../routing";
import { shortcutLabels } from "../shortcuts";
import { type NavRow, TAB_ROWS } from "../sidebar-tabs";
import { usePhoneWidth } from "../use-phone-width";
import { CountPill } from "./count-pill";

/** A row's count and how its accessible name says it. */
export interface NavCount {
	count: number;
	says: (count: number) => string;
}

interface SidebarNavProps {
	/** The shown tabs, in the user's order. */
	tabs: readonly SidebarTab[];
	/** The row of the page on screen; the panes are the Sessions page; `null` for a page with no row. */
	current: NavRow | null;
	/** The count after a row's label, for the rows that have one. */
	counts: Partial<Record<SidebarTab, NavCount>>;
	/** The current row's own list, shown beneath it, or after the last row for a tab the user hid; `null` for none, as when the page holds its list itself. */
	list: ReactNode;
	onTab: (tab: SidebarTab) => void;
	/** The settings section and workspace the Settings row opens. */
	settingsRoute: SettingsRoute;
	/** How many notices are unread, after the Notifications row's label. */
	unreadNotices: number;
}

export function SidebarNav({ tabs, current, counts, list, onTab, settingsRoute, unreadNotices }: SidebarNavProps) {
	const sub = list !== null && (
		<SidebarMenuNested>
			<ScrollArea className="ml-[15px] border-l border-border" viewportClassName="scroll-fade max-h-[30svh] pl-1">
				{list}
			</ScrollArea>
		</SidebarMenuNested>
	);
	const tabRow = (tab: SidebarTab) => {
		const { label, icon } = TAB_ROWS[tab];
		const counted = counts[tab];
		const badge = counted && counted.count > 0 ? counted : undefined;
		return (
			<Fragment key={tab}>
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
				{current === tab && sub}
			</Fragment>
		);
	};
	const moduleTabs = tabs.filter(isWebModuleId);
	const moduleOpen = current !== null && moduleTabs.some(tab => tab === current);
	return (
		<SidebarGroup className="shrink-0 py-1">
			<nav aria-label="Pages">
				<SidebarMenu className="gap-px">
					{tabs.includes("inbox") && tabRow("inbox")}
					<NotificationsRow unread={unreadNotices} active={current === "notifications"} />
					{tabs.filter(tab => tab !== "inbox" && !isWebModuleId(tab)).map(tabRow)}
					{moduleTabs.length > 0 && <ModulesRow tabs={moduleTabs} current={current} onTab={onTab} />}
					{moduleOpen && sub}
					<SettingsRow route={settingsRoute} active={current === "settings"} />
					{/* Settings' list, and the list of a page whose tab the user hid in Preferences, which has no row of its own. */}
					{current !== null && !tabs.some(tab => tab === current) && sub}
				</SidebarMenu>
			</nav>
		</SidebarGroup>
	);
}

/** The Modules row: hovering or clicking it opens a popover listing the modules' tabs, and it shows as current while a module's page is open. */
function ModulesRow({ tabs, current, onTab }: { tabs: readonly SidebarTab[]; current: NavRow | null; onTab: (tab: SidebarTab) => void }) {
	const [open, setOpen] = useState(false);
	const phone = usePhoneWidth();
	const active = tabs.find(tab => tab === current);
	return (
		<SidebarMenuItem>
			<Popover open={open} onOpenChange={setOpen} openOnHover delay={0} closeDelay={120}>
				<PopoverTrigger render={<SidebarMenuButton size="short" icon={IconBlocks} isActive={active !== undefined} aria-label={active ? `Modules, ${TAB_ROWS[active].label} open` : undefined} />}>
					Modules
				</PopoverTrigger>
				<PopoverContent side={phone ? "bottom" : "right"} align="start" aria-label="Modules" className="w-48 p-1 pointer-coarse:w-64">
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

/** The Notifications row, with its unread count after its label. */
export function NotificationsRow({ unread, active }: { unread: number; active: boolean }) {
	return (
		<SidebarMenuItem>
			<Tooltip content="Notifications" shortcut={shortcutLabels("notifications")} side="right">
				<SidebarMenuButton size="short" asChild icon={PAGE_ICON.notifications} isActive={active} aria-label={unread > 0 ? `Notifications, ${unread} unread` : undefined}>
					<a href={hashForNotifications()}>Notifications</a>
				</SidebarMenuButton>
			</Tooltip>
			{unread > 0 && (
				<SidebarMenuBadge aria-hidden>
					<CountPill count={unread} />
				</SidebarMenuBadge>
			)}
		</SidebarMenuItem>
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
