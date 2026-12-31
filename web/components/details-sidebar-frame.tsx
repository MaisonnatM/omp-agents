/** The right sidebar's shell for a focused view: the directory its file references resolve against, a row of the tabs open in it with + to open more, and the open tab's panel. */
import * as TabsPrimitive from "@ui-sdk/react/tabs";
import type { IconComponent } from "@/lib/icon-context";
import { IconMagnifyingGlass, IconPlusSmall } from "central-icons";
import { type ReactNode, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ControlId } from "../../src/shared/activity";
import type { ModuleControlId } from "../modules";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuRadioGroup, MenuRadioItem, MenuShortcut } from "@/components/ui/menu";
import { SidebarContent, SidebarHeader } from "@/components/ui/sidebar";
import { QUICK_TOOLTIP_DELAY, Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { activityControl } from "../activity";
import { closeDetailsTab, decodeDetailsTabs, encodeDetailsTabs, showDetailsTab } from "../details-tabs";
import { type ShortcutHandlers, type ShortcutId, shortcutLabels, useShortcuts } from "../shortcuts";
import { useStoredState } from "../stored-state";
import { ClosableTab, useTabRowEdges } from "./closable-tab";
import { CountPill } from "./count-pill";
import { FileBaseContext } from "./file-link";
import { SidebarOpen } from "./sidebar-panel";

/** Keeps each tab's content off the header's hairline at rest, and scrolls away with it. */
const PANEL_VIEWPORT = "pt-2";

/** The tab on screen in the row, which a change scrolls into view and a keyboard close focuses. */
const ACTIVE_TAB = '[role="tab"][data-selected]';

export interface DetailsTab<T extends string> {
	value: T;
	icon: IconComponent;
	name: string;
	/** The Activity control opening or picking the tab records. */
	control: ControlId | ModuleControlId;
	/** The keys that open or show it while the sidebar shows, listed in the + menu and its chip's tooltip, as Capy's ⇧⌘L opens its Browser; the command menu lists its command then too. */
	shortcut?: ShortcutId;
	/** Shown as a pill after its name, which screen readers hear with it; zero shows none. */
	count: number;
	/** A small mark after its name and in its + menu row for a state that needs a look, such as a pull request's failing checks; it names the state for screen readers itself. */
	mark?: ReactNode;
	/** The content scrolls itself inside the panel's full height, as a pull request's details do below their header and tabs. */
	scrollsItself?: boolean;
	/** Once first shown, the content stays mounted, hidden behind another tab while open, so a page loaded in it survives the switch. */
	keepMounted?: boolean;
	content: ReactNode;
}

interface DetailsSidebarFrameProps<T extends string> {
	/** The heading and tab list's accessible name. */
	label: string;
	/** The localStorage key keeping the open tabs across views. */
	storageKey: string;
	/** The first tab, always open and never closed, shown when no other is. */
	defaultTab: T;
	/** The focused view's directory, which relative file references in every tab resolve against. */
	cwd: string | null;
	/** Every tab the view can show, in the + menu's order. */
	tabs: readonly DetailsTab<T>[];
	/** What the + menu lists after the tabs for the search `query`, such as a session's subagents and terminals, each section after a separator; `null` when nothing matches. */
	menuSections?: (query: string) => ReactNode;
}

/** Whether any of `texts` holds `query`, ignoring case; an empty query matches everything. */
export function menuMatches(query: string, ...texts: (string | null | undefined)[]): boolean {
	const needle = query.trim().toLowerCase();
	return needle === "" || texts.some(text => text?.toLowerCase().includes(needle));
}

/** A tab with nothing to show yet. */
export function DetailsEmpty({ icon: Icon, title, description }: { icon: IconComponent; title: string; description: string }) {
	return (
		<Empty className="py-10">
			<EmptyHeader>
				<EmptyMedia variant="icon">
					<Icon aria-hidden="true" />
				</EmptyMedia>
				<EmptyTitle>{title}</EmptyTitle>
				<EmptyDescription className="text-xs/relaxed">{description}</EmptyDescription>
			</EmptyHeader>
		</Empty>
	);
}

interface DetailsTabChipProps {
	tab: DetailsTab<string>;
	active: boolean;
	/** `null` for the first tab, which stays open; `byKey` when Delete or Backspace on the focused tab closes it. */
	onClose: ((byKey: boolean) => void) | null;
}

/** One open tab, as Capy's side panel draws it: its icon, name, and count, and the {@link ClosableTab} ×; Delete or Backspace on it closes it too. */
function DetailsTabChip({ tab, active, onClose }: DetailsTabChipProps) {
	const Icon = tab.icon;
	return (
		<ClosableTab
			name={tab.name}
			active={active}
			onClose={onClose && (() => onClose(false))}
			closeControl="details.tab.close"
			activePadding="pr-7"
			className={cn("min-w-0 shrink-0", active && "bg-active text-foreground")}
		>
			{body => (
				<Tooltip content={tab.name} shortcut={tab.shortcut && shortcutLabels(tab.shortcut)} side="bottom" delayDuration={QUICK_TOOLTIP_DELAY}>
					<TabsPrimitive.TabsTab
						value={tab.value}
						{...activityControl(tab.control)}
						aria-label={tab.count > 0 ? `${tab.name} (${tab.count})` : undefined}
						className={body}
						onKeyDown={event => {
							if (onClose === null || (event.key !== "Delete" && event.key !== "Backspace")) return;
							event.preventDefault();
							onClose(true);
						}}
					>
						<Icon aria-hidden="true" className="size-3.5 shrink-0" />
						<span className="truncate">{tab.name}</span>
						{tab.mark}
						{tab.count > 0 && <CountPill count={tab.count} />}
					</TabsPrimitive.TabsTab>
				</Tooltip>
			)}
		</ClosableTab>
	);
}

/** The + menu: a search field, then every tab the view can show, the one on screen checked; picking one opens it, or shows it when already open. Its key opens it while the sidebar shows. */
function OpenTabMenu<T extends string>({ tabs, active, onPick, sections }: { tabs: readonly DetailsTab<T>[]; active: string; onPick: (value: unknown) => void; sections?: (query: string) => ReactNode }) {
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const search = useRef<HTMLInputElement>(null);
	const sidebarOpen = useContext(SidebarOpen);
	const matching = tabs.filter(each => menuMatches(query, each.name));
	const rest = sections?.(query) ?? null;
	const toggle = (next: boolean): void => {
		setOpen(next);
		if (!next) setQuery("");
	};
	useShortcuts(sidebarOpen ? { detailsAddTab: () => toggle(!open) } : {});
	useEffect(() => {
		if (!open) return;
		// The popup takes focus as it opens, so the field takes it on the next frame.
		const frame = requestAnimationFrame(() => search.current?.focus());
		return () => cancelAnimationFrame(frame);
	}, [open]);
	return (
		<DropdownMenu open={open} onOpenChange={toggle}>
			<Tooltip content="Open a tab" shortcut={shortcutLabels("detailsAddTab")} side="bottom" delayDuration={QUICK_TOOLTIP_DELAY} forceOpen={open ? false : undefined}>
				<DropdownMenuTrigger
					{...activityControl("details.tab.add")}
					render={<Button variant="ghost" size="icon-compact" className="shrink-0 text-muted-foreground" aria-label="Open a tab" />}
				>
					<IconPlusSmall />
				</DropdownMenuTrigger>
			</Tooltip>
			<DropdownMenuContent align="start" className="min-w-52">
				<label className="-mx-1 -mt-1 mb-1 flex items-center gap-2 border-b border-border px-3 py-2 text-muted-foreground">
					<IconMagnifyingGlass aria-hidden="true" className="size-3.5 shrink-0" />
					<input
						ref={search}
						type="text"
						aria-label="Search tabs"
						placeholder="Search"
						value={query}
						onChange={event => setQuery(event.target.value)}
						onKeyDown={event => {
							// The menu's own keys move between rows; every other key types, rather than jumping to a row by its letter.
							if (event.key === "Enter" && matching[0]) {
								event.preventDefault();
								onPick(matching[0].value);
								toggle(false);
								return;
							}
							if (!["ArrowDown", "ArrowUp", "Escape", "Tab"].includes(event.key)) event.stopPropagation();
						}}
						className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
					/>
				</label>
				<MenuRadioGroup value={active} onValueChange={onPick}>
					{matching.map(each => {
						const Icon = each.icon;
						return (
							<MenuRadioItem key={each.value} value={each.value} closeOnSelect {...activityControl(each.control)}>
								<Icon aria-hidden="true" />
								<span className="flex flex-1 items-center gap-1.5">
									{each.name}
									{each.mark}
								</span>
								{(each.count > 0 || each.shortcut) && (
									<MenuShortcut className="flex items-center gap-2 tabular-nums">
										{each.count > 0 && <span>{each.count}</span>}
										{each.shortcut && <span>{shortcutLabels(each.shortcut).join(" ")}</span>}
									</MenuShortcut>
								)}
							</MenuRadioItem>
						);
					})}
				</MenuRadioGroup>
				{rest}
				{matching.length === 0 && rest === null && <p className="px-2 py-1.5 text-sm text-muted-foreground">No matches</p>}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

export function DetailsSidebarFrame<T extends string>({ label, storageKey, defaultTab, cwd, tabs, menuSections }: DetailsSidebarFrameProps<T>) {
	const [stored, setStored] = useStoredState(storageKey, decodeDetailsTabs, encodeDetailsTabs);
	// Resolved each render: a stored tab that shows only once its items arrive, such as Pull requests, comes back then.
	const first = tabs.find(each => each.value === defaultTab);
	const shown = [...(first ? [first] : []), ...stored.open.flatMap(value => (value !== defaultTab && tabs.find(each => each.value === value)) || [])];
	const shownValues = shown.map(each => each.value);
	const active = (shown.find(each => each.value === stored.active) ?? shown[0])?.value ?? defaultTab;
	const [mounted, setMounted] = useState<ReadonlySet<string>>(() => new Set([active]));
	if (!mounted.has(active)) setMounted(new Set(mounted).add(active));
	const fileBase = useMemo(() => (cwd === null ? null : { dir: cwd, session: null }), [cwd]);
	const sidebarOpen = useContext(SidebarOpen);
	const list = useRef<HTMLDivElement>(null);
	/** Set by a keyboard close, so the tab that then shows takes the focus the closed one had. */
	const refocus = useRef(false);
	const edges = useTabRowEdges(list, shownValues.join(" "));
	useEffect(() => {
		const tab = list.current?.querySelector<HTMLElement>(ACTIVE_TAB);
		tab?.scrollIntoView({ block: "nearest", inline: "nearest" });
		if (!refocus.current) return;
		refocus.current = false;
		tab?.focus();
	}, [active, shown.length]);

	const show = (value: T): void => setStored(current => showDetailsTab(current, value, defaultTab));
	const pick = (value: unknown): void => {
		const picked = tabs.find(each => each.value === value);
		if (picked) show(picked.value);
	};
	const close = (value: T, byKey: boolean): void => {
		refocus.current = byKey;
		setStored(current => closeDetailsTab(current, value, shownValues));
	};
	const handlers: ShortcutHandlers = {};
	for (const each of tabs) {
		if (each.shortcut) handlers[each.shortcut] = () => show(each.value);
	}
	// A closed sidebar stays mounted, so it registers none: its keys pass on to the page, such as the browser's ⇧⌘G, and the command menu leaves its commands out.
	useShortcuts(sidebarOpen ? handlers : {});

	return (
		<FileBaseContext.Provider value={fileBase}>
			<TabsPrimitive.Tabs value={active} onValueChange={pick} className="flex min-h-0 flex-1 flex-col">
				{/* Content-box, so the hairline sits under the full header height, level with the page header's beside it. */}
				<SidebarHeader className="box-content h-(--page-header-height) flex-row items-center gap-1 border-b border-border px-2 py-0">
					<h2 className="sr-only">{label}</h2>
					<TabsPrimitive.TabsList ref={list} aria-label={label} onScroll={edges.onScroll} style={edges.style} className="flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] pointer-coarse:self-stretch">
						{shown.map(each => (
							<DetailsTabChip key={each.value} tab={each} active={each.value === active} onClose={each.value === defaultTab ? null : byKey => close(each.value, byKey)} />
						))}
					</TabsPrimitive.TabsList>
					<OpenTabMenu tabs={tabs} active={active} onPick={pick} sections={menuSections} />
				</SidebarHeader>
				{shown.map(each => {
					// Once shown, a kept panel stays mounted, hidden while another tab shows.
					const panel = { value: each.value, keepMounted: each.keepMounted && mounted.has(each.value) };
					return each.scrollsItself ? (
						<TabsPrimitive.TabsPanel key={each.value} {...panel} className="flex min-h-0 flex-1 flex-col outline-none">
							{each.content}
						</TabsPrimitive.TabsPanel>
					) : (
						<TabsPrimitive.TabsPanel key={each.value} {...panel} className="outline-none" render={<SidebarContent viewportClassName={PANEL_VIEWPORT}>{each.content}</SidebarContent>} />
					);
				})}
			</TabsPrimitive.Tabs>
		</FileBaseContext.Provider>
	);
}
