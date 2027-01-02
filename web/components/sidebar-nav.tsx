/** The left sidebar's pages, as a row of icons at its foot: the Inbox first, Notifications, each other shown core tab, Modules, whose popover lists the modules' tabs, and Settings; while the sidebar floats, the page on screen holds its own list above them. */
import { IconBlocks } from "central-icons";
import { type ComponentProps, type ReactNode, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { QUICK_TOOLTIP_DELAY, Tooltip } from "@/components/ui/tooltip";
import type { IconComponent } from "@/lib/icon-context";
import { cn } from "@/lib/utils";
import { isWebModuleId } from "../modules";
import { PAGE_ICON } from "../page-icons";
import { hashForNotifications, hashForPage, type SettingsRoute, type SidebarTab } from "../routing";
import { shortcutLabels } from "../shortcuts";
import { type NavRow, TAB_ROWS } from "../sidebar-tabs";

interface SidebarNavProps {
	/** The shown tabs, in the user's order. */
	tabs: readonly SidebarTab[];
	/** The icon of the page on screen; the panes are the Sessions page; `null` for a page with no icon. */
	current: NavRow | null;
	/** How many items the Inbox lists. */
	inboxCount: number;
	/** The current page's own list, shown above the icons; `null` for none, as when the page holds its list itself. */
	list: ReactNode;
	onTab: (tab: SidebarTab) => void;
	/** The settings section and workspace the Settings icon opens. */
	settingsRoute: SettingsRoute;
	/** How many notices are unread. */
	unreadNotices: number;
}

const iconClass = (active: boolean): string =>
	cn(
		"relative flex size-8 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-foreground/[0.04] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:size-11",
		active && "bg-foreground/[0.07] text-foreground",
	);

interface PageIconProps {
	label: string;
	icon: IconComponent;
	shortcut: readonly string[] | undefined;
	active: boolean;
	/** What waits on the page, such as `3 unread`, which draws a dot; `null` for nothing. */
	waits?: string | null;
	onClick?: () => void;
	href?: string;
}

/** One page's icon, a link when it has an address, with a dot while something on the page waits. */
function PageIcon({ label, icon: Icon, shortcut, active, waits = null, onClick, href }: PageIconProps) {
	const says = waits === null ? label : `${label}, ${waits}`;
	const shared = { "aria-label": says, "aria-current": active ? ("page" as const) : undefined, className: iconClass(active) };
	const content = (
		<>
			<Icon aria-hidden className="size-4" />
			{waits !== null && <span aria-hidden className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-info pointer-coarse:top-2.5 pointer-coarse:right-2.5" />}
		</>
	);
	return (
		<Tooltip content={says} shortcut={shortcut} side="top" delayDuration={QUICK_TOOLTIP_DELAY}>
			{href === undefined ? (
				<button type="button" onClick={onClick} {...shared}>
					{content}
				</button>
			) : (
				<a href={href} {...shared}>
					{content}
				</a>
			)}
		</Tooltip>
	);
}

export function SidebarNav({ tabs, current, inboxCount, list, onTab, settingsRoute, unreadNotices }: SidebarNavProps) {
	const tabIcon = (tab: SidebarTab) => (
		<PageIcon
			key={tab}
			label={TAB_ROWS[tab].label}
			icon={TAB_ROWS[tab].icon}
			shortcut={shortcutLabels(tab)}
			active={current === tab}
			waits={tab === "inbox" && inboxCount > 0 ? (inboxCount === 1 ? "1 needs you" : `${inboxCount} need you`) : null}
			onClick={() => onTab(tab)}
		/>
	);
	const moduleTabs = tabs.filter(isWebModuleId);
	return (
		<div className="shrink-0">
			{list !== null && (
				<ScrollArea className="border-t border-border" viewportClassName="scroll-fade max-h-[30svh] px-2 py-1">
					{list}
				</ScrollArea>
			)}
			<nav aria-label="Pages" className="flex flex-wrap items-center justify-between px-2 py-1">
				{tabs.includes("inbox") && tabIcon("inbox")}
				<PageIcon
					label="Notifications"
					icon={PAGE_ICON.notifications}
					shortcut={shortcutLabels("notifications")}
					active={current === "notifications"}
					waits={unreadNotices > 0 ? `${unreadNotices} unread` : null}
					href={hashForNotifications()}
				/>
				{tabs.filter(tab => tab !== "inbox" && !isWebModuleId(tab)).map(tabIcon)}
				{moduleTabs.length > 0 && <ModulesIcon tabs={moduleTabs} current={current} onTab={onTab} />}
				<PageIcon label="Settings" icon={PAGE_ICON.settings} shortcut={shortcutLabels("settings")} active={current === "settings"} href={hashForPage({ kind: "settings", ...settingsRoute })} />
			</nav>
		</div>
	);
}

/** The Modules icon: hovering or clicking it opens a popover listing the modules' tabs, and it shows as current while a module's page is open. */
function ModulesIcon({ tabs, current, onTab }: { tabs: readonly SidebarTab[]; current: NavRow | null; onTab: (tab: SidebarTab) => void }) {
	const [open, setOpen] = useState(false);
	const active = tabs.find(tab => tab === current);
	const trigger: ComponentProps<"button"> = { type: "button", "aria-label": active ? `Modules, ${TAB_ROWS[active].label} open` : "Modules", className: iconClass(active !== undefined) };
	return (
		<Popover open={open} onOpenChange={setOpen} openOnHover delay={0} closeDelay={120}>
			<PopoverTrigger render={<button {...trigger} />}>
				<IconBlocks aria-hidden className="size-4" />
			</PopoverTrigger>
			<PopoverContent side="top" align="start" aria-label="Modules" className="w-48 p-1 pointer-coarse:w-64">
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
	);
}
