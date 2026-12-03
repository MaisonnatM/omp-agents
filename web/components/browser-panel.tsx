/**
 * `BrowserPanel`: a live session's running app in the desktop app's `<webview>`, shown in the right sidebar's Browser
 * tab, where the elements selected and the marks drawn on the page land in the session's composer as one chip and its
 * picture, and a whole page as an image.
 */
import { IconArrowLeft, IconArrowRight, IconArrowRotateClockwise, IconAspectRatio43, IconCamera1, IconCrossMedium, IconCursorClick, IconExpand, IconEyeOpen, IconImac, IconMinimize, IconPhone, IconPlay, IconRotate, IconServer, IconSparklesTwo, IconSquareArrowTopRight, IconStopCircle, IconTablet, IconWindowApp } from "central-icons";
import type { IconComponent } from "@/lib/icon-context";
import * as TabsPrimitive from "@ui-sdk/react/tabs";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { ControlId } from "../../src/shared/activity";
import type { LiveView } from "../../src/shared/sessions";
import { isScreenSize, PREVIEW_PARTITION, SCREEN_SIZES, type ScreenChoice, screenChoice, type ScreenSize, screenOf } from "../../src/shared/desktop-bridge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, MenuSeparator, DropdownMenuTrigger, MenuItem, MenuLinkItem, MenuRadioGroup, MenuRadioItem, MenuShortcut, MenuSubmenu, MenuSubmenuContent, MenuSubmenuTrigger } from "@/components/ui/menu";
import { QUICK_TOOLTIP_DELAY, Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { activityControl } from "../activity";
import { liveDraftKey } from "../composer-drafts";
import { expiringStrings } from "../expiring-strings";
import { browserCandidates, type DevServer, devServers, FIT_PANEL, fitZoom, initialAddress, SCREEN_LABELS, screenChoiceOf, screenName, storedScreen } from "../browser-model";
import { commandLabel } from "../labels";
import { latestReviewPages, onReviewRequest, type ReviewPage, samePages, takeReview } from "../review-pages";
import { itemsSelector, usePaneSelect } from "../pane-store";
import { sessionProcessesStore, writeProcessStop, writeStartServer } from "../reads";
import { shortcutLabels, useShortcuts } from "../shortcuts";
import { useAction } from "../use-action";
import { useWebview } from "../use-webview";
import { PickModes, Picking, usePicking } from "./browser-capture";
import { MoreActionsMenu } from "./more-actions-menu";
import { useDashboardActions } from "./dashboard-context";
import { toasts } from "./toaster";

/** What Start dev server sends the session when it cannot start the server itself: a long-lived server the session owns, so its port joins the Browser's candidates. */
const START_SERVER_PROMPT =
	"Start this project's dev server as a named long-lived service in the worktree you work in, on a free port, so the Browser can show it. If it talks to a local server of this project, such as its API, start that one from this worktree as a service too, on its own free port, and point the dev server at it rather than at the default port, which another checkout may serve. Reply with each address.";

/** The window can show a Browser: the desktop app, from the build that added it. */
export const BROWSER_AVAILABLE = typeof window !== "undefined" && window.ompDesktop?.preview === true;

/** The window's shell takes capture requests and picks in the app: the desktop app, from the build that added **Screenshot** and T3 Code's picking. */
const CAPTURE_AVAILABLE = typeof window !== "undefined" && typeof window.ompDesktop?.captureBrowser === "function";

/** The window's shell emulates a **Screen size** in the Browser: the desktop app, from the build that added it. */
const SCREEN_AVAILABLE = typeof window !== "undefined" && typeof window.ompDesktop?.screenBrowser === "function";

/** Each **Screen size**'s icon, which the toolbar button shows for the size picked. */
const SCREEN_ICONS: Record<ScreenSize, IconComponent> = { fit: IconAspectRatio43, mobile: IconPhone, tablet: IconTablet, desktop: IconImac };

/** The sparkles the page marks agent-made things with, as the notification bell's Updates do. */
const AI_SPARKLES = "text-chart-4";

/** The sparkles on an icon button's top right corner, for an action on what the agent made. */
function AiBadge() {
	return <IconSparklesTwo className={cn("pointer-events-none absolute -top-1.5 -right-1.5 size-2.5! icon-shapes:fill-current", AI_SPARKLES)} />;
}

/** A toolbar control of the Browser, named by its tooltip. */
function ToolbarButton({ label, control, disabled, shortcut, pressed, ai, onClick, children }: {
	label: string;
	control: ControlId;
	disabled: boolean;
	shortcut?: readonly string[];
	/** Set for a toggle: whether it is on. */
	pressed?: boolean;
	/** It acts on what the session's agent made, which a sparkles badge marks. */
	ai?: boolean;
	onClick: () => void;
	children: ReactNode;
}) {
	return (
		<Tooltip content={label} shortcut={shortcut} side="bottom" disabled={disabled}>
			<Button {...activityControl(control)} variant="ghost" size="icon-compact" aria-label={label} aria-pressed={pressed} active={pressed} disabled={disabled} onClick={onClick}>
				{children}
				{ai && <AiBadge />}
			</Button>
		</Tooltip>
	);
}

/**
 * Makes what `kept` covers inert: each element of the page beside it or an ancestor that lies under its box, leaving
 * alone what stays in view, such as the title bar, and what draws above it, such as toasts. Returns what undoes it.
 */
function inertAround(kept: HTMLElement): () => void {
	const box = kept.getBoundingClientRect();
	const covered = (element: HTMLElement): boolean => {
		const rect = element.getBoundingClientRect();
		const overlaps = rect.width > 0 && rect.height > 0 && rect.bottom > box.top && rect.top < box.bottom && rect.right > box.left && rect.left < box.right;
		return overlaps && getComputedStyle(element).position !== "fixed";
	};
	const made: HTMLElement[] = [];
	for (let node: HTMLElement = kept; node.parentElement; node = node.parentElement) {
		for (const sibling of node.parentElement.children) {
			if (sibling === node || !(sibling instanceof HTMLElement) || sibling.inert || !covered(sibling)) continue;
			sibling.inert = true;
			made.push(sibling);
		}
	}
	return () => {
		for (const element of made) element.inert = false;
	};
}

/** How long a session's Browser keeps what it last showed once unchanged: 30 days. */
const KEPT_FOR = 30 * 24 * 60 * 60 * 1000;

/** The address each session's Browser last loaded, by omp session id, dropped once unused for {@link KEPT_FOR}. */
const addresses = expiringStrings("omp-agents.preview-addresses", KEPT_FOR);

/** The **Screen size** each session's Browser shows, by omp session id, as {@link storedScreen} writes it, dropped once unchanged for {@link KEPT_FOR}. */
const screens = expiringStrings("omp-agents.browser-screens", KEPT_FOR);

/** The value of the Browser's tab for the session's own page; a review tab's value is its page's address. */
const APP_TAB = "app";

/** With no tab strip, the session's page is not a tab panel. */
const lonePanel = ({ role: _role, "aria-labelledby": _labelledBy, ...props }: Record<string, unknown>) => <div {...props} />;

const reviewPagesOf = itemsSelector((items): ReviewPage[] => latestReviewPages(items));

/**
 * Live session `view`'s Browser: its own page, plus one tab per page a reply listed for review once the toolbar's
 * **Review visuals**, for its latest reply, or a reply's own opens them. Every tab stays mounted once opened, so each
 * page keeps its state while another shows. Every tab shows the session's **Screen size**.
 * A listed page of another omp-agents server, such as the session's test server, opens in an app of its own instead,
 * signed in, which no tab can be; that app shows the first of its pages.
 */
export function BrowserPanel({ view, sessionId }: { view: LiveView; sessionId: string }) {
	const pages = usePaneSelect(view, reviewPagesOf, samePages);
	const [open, setOpen] = useState<readonly ReviewPage[]>([]);
	const [active, setActive] = useState(APP_TAB);
	const rootRef = useRef<HTMLDivElement>(null);
	const [screen, setScreen] = useState(() => (SCREEN_AVAILABLE ? screenChoiceOf(screens.get(sessionId)) : FIT_PANEL));
	const chooseScreen = (next: ScreenChoice): void => {
		setScreen(next);
		screens.set(sessionId, storedScreen(next));
	};
	const review = async (listed: readonly ReviewPage[]): Promise<void> => {
		const tabs: ReviewPage[] = [];
		const inApps = new Set<string>();
		for (const page of listed) {
			const origin = URL.parse(page.url)?.origin ?? page.url;
			if (inApps.has(origin)) continue;
			if (await window.ompDesktop?.openDashboard?.(page.url)) inApps.add(origin);
			else tabs.push(page);
		}
		setOpen(tabs);
		setActive(tabs[0]?.url ?? APP_TAB);
	};
	const reviewRef = useRef(review);
	reviewRef.current = review;
	useEffect(() => {
		const take = (): void => {
			const requested = takeReview(view.instanceId);
			if (requested) void reviewRef.current(requested);
		};
		take();
		return onReviewRequest(take);
	}, [view.instanceId]);
	const close = (url: string, refocus: boolean): void => {
		const at = open.findIndex(page => page.url === url);
		const rest = open.filter(page => page.url !== url);
		const next = url === active ? ((rest[at] ?? rest[at - 1])?.url ?? APP_TAB) : active;
		flushSync(() => {
			setOpen(rest);
			setActive(next);
		});
		// The close button left with its tab: the shown tab takes the focus, or once the strip is gone, the address field.
		if (refocus) rootRef.current?.querySelector<HTMLElement>(':scope > [role="tablist"] [data-selected], :scope > [data-selected] input[aria-label="Address"]')?.focus();
	};
	const strip = open.length > 0;
	return (
		<TabsPrimitive.Tabs
			ref={rootRef}
			value={active}
			onValueChange={value => {
				if (value !== null) setActive(value);
			}}
			className="flex min-h-0 flex-1 flex-col"
		>
			{strip && <BrowserTabStrip pages={open} active={active} onClose={close} />}
			{[null, ...open].map(page => {
				const value = page?.url ?? APP_TAB;
				return (
					<TabsPrimitive.TabsPanel key={value} value={value} keepMounted render={strip ? undefined : lonePanel} className="flex min-h-0 flex-1 flex-col">
						{page?.note && <p className="shrink-0 border-b border-border bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">{page.note}</p>}
						<BrowserPage view={view} sessionId={sessionId} page={page} active={value === active} pages={pages} onReview={() => void review(pages)} screen={screen} onScreen={chooseScreen} />
					</TabsPrimitive.TabsPanel>
				);
			})}
		</TabsPrimitive.Tabs>
	);
}

/**
 * The Browser's tabs, drawn as a web browser's: the session's own page pinned first as its icon alone, then each review
 * page by name, which its close button or a middle click closes.
 */
function BrowserTabStrip({ pages, active, onClose }: { pages: readonly ReviewPage[]; active: string; onClose: (url: string, refocus: boolean) => void }) {
	const tabs = [null, ...pages];
	return (
		<TabsPrimitive.TabsList aria-label="Browser tabs" className="flex h-9 shrink-0 items-end overflow-x-auto bg-muted/60 px-2 pt-1.5 [scrollbar-width:none]">
			{tabs.map((page, at) => {
				const value = page?.url ?? APP_TAB;
				const selected = value === active;
				// Chrome draws a divider between two tabs that are neither the selected one.
				const divided = at > 0 && !selected && (tabs[at - 1]?.url ?? APP_TAB) !== active;
				const Icon = page ? IconSparklesTwo : IconWindowApp;
				return (
					<div
						key={value}
						className={cn(
							"group/tab relative flex h-full items-center rounded-t-lg text-xs",
							page ? "min-w-16 max-w-52 flex-1" : "w-9 flex-none",
							selected ? "z-10 bg-background text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
							divided && "before:absolute before:top-2 before:bottom-2 before:-left-px before:w-px before:bg-border group-hover/tab:before:hidden",
							// The selected tab's feet curve into the toolbar below it, as in Chrome.
							selected &&
								// ui-slop-ignore: the radial gradients cut the curve's shape; nothing shows a color ramp.
								"before:absolute before:bottom-0 before:-left-2 before:size-2 before:bg-[radial-gradient(circle_at_0_0,transparent_0.5rem,var(--color-background)_calc(0.5rem+0.5px))] after:absolute after:-right-2 after:bottom-0 after:size-2 after:bg-[radial-gradient(circle_at_100%_0,transparent_0.5rem,var(--color-background)_calc(0.5rem+0.5px))]",
						)}
					>
						<Tooltip content={page?.url ?? "The session's app"} side="bottom" delayDuration={QUICK_TOOLTIP_DELAY}>
							<TabsPrimitive.TabsTab
								{...activityControl("browser.tab")}
								value={value}
								onAuxClick={event => event.button === 1 && page && onClose(page.url, false)}
								className={cn(
									"flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-t-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
									page ? "px-2" : "justify-center",
								)}
							>
								<Icon aria-hidden className={cn("size-3.5 shrink-0", page ? AI_SPARKLES : "text-muted-foreground")} />
								<span
									className={cn(
										"min-w-0 truncate",
										page ? "group-focus-within/tab:mask-[linear-gradient(to_left,transparent_1.5rem,black_2.5rem)] group-hover/tab:mask-[linear-gradient(to_left,transparent_1.5rem,black_2.5rem)]" : "sr-only",
									)}
								>
									{page?.label ?? "App"}
								</span>
							</TabsPrimitive.TabsTab>
						</Tooltip>
						{page && (
							<Tooltip content={`Close ${page.label}`} side="bottom" delayDuration={QUICK_TOOLTIP_DELAY}>
								<button
									type="button"
									aria-label={`Close ${page.label}`}
									onClick={() => onClose(page.url, true)}
									className="group/close absolute top-1/2 right-0.5 grid size-6 -translate-y-1/2 place-items-center rounded-full text-muted-foreground opacity-0 group-focus-within/tab:opacity-100 group-hover/tab:opacity-100 hover:text-foreground"
								>
									<span className="grid size-4 place-items-center rounded-full group-hover/close:bg-foreground/10">
										<IconCrossMedium className="size-3" />
									</span>
								</button>
							</Tooltip>
						)}
					</div>
				);
			})}
		</TabsPrimitive.TabsList>
	);
}

/** The toolbar's **Screen size** menu: the size `screen` shows, the others `onScreen` picks, and **Rotate** for a phone or tablet. */
function ScreenSizeMenu({ screen, onScreen }: { screen: ScreenChoice; onScreen: (screen: ScreenChoice) => void }) {
	const [open, setOpen] = useState(false);
	const shown = screenOf(screen);
	const ScreenIcon = SCREEN_ICONS[screen.size];
	const label = `Screen size: ${SCREEN_LABELS[screen.size]}`;
	return (
		<DropdownMenu open={open} onOpenChange={setOpen}>
			<Tooltip content={label} side="bottom" forceOpen={open ? false : undefined}>
				<DropdownMenuTrigger {...activityControl("browser.screen-size")} render={<Button variant="ghost" size="icon-compact" active={shown !== null} aria-label={label} />}>
					<ScreenIcon />
				</DropdownMenuTrigger>
			</Tooltip>
			<DropdownMenuContent align="end">
				<MenuRadioGroup
					aria-label="Screen size"
					value={screen.size}
					// A turned screen stays turned on the other touch size.
					onValueChange={(size: unknown) => isScreenSize(size) && onScreen(screenChoice(size, screen.landscape))}
				>
					{SCREEN_SIZES.map(size => {
						const Icon = SCREEN_ICONS[size];
						// Each touch size reads turned while the chosen one is.
						const sized = screenOf(screenChoice(size, screen.landscape));
						return (
							<MenuRadioItem key={size} value={size} closeOnSelect>
								<Icon />
								<span className="flex-1">{SCREEN_LABELS[size]}</span>
								{sized && (
									<span className="pl-4 font-mono text-xs text-muted-foreground">
										{sized.width}×{sized.height}
									</span>
								)}
							</MenuRadioItem>
						);
					})}
				</MenuRadioGroup>
				{shown?.device.touch && (
					<>
						<MenuSeparator />
						<MenuItem {...activityControl("browser.rotate")} onClick={() => onScreen({ ...screen, landscape: !screen.landscape })}>
							<IconRotate />
							{screen.landscape ? "Rotate to portrait" : "Rotate to landscape"}
						</MenuItem>
					</>
				)}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** The share of its size a screen size `shown` shows at in the box `ref` renders, `1` for none. */
function useFitZoom(shown: { width: number; height: number } | null): { ref: (box: HTMLDivElement | null) => void; zoom: number } {
	const [box, setBox] = useState<HTMLDivElement | null>(null);
	const [room, setRoom] = useState<{ width: number; height: number } | null>(null);
	useEffect(() => {
		if (!box) return;
		const observer = new ResizeObserver(([entry]) => {
			if (entry) setRoom({ width: entry.contentRect.width, height: entry.contentRect.height });
		});
		observer.observe(box);
		return () => observer.disconnect();
	}, [box]);
	return { ref: setBox, zoom: shown && room ? fitZoom(room, shown) : 1 };
}

/**
 * One page of `view`'s Browser in a `<webview>`: a review page's address, else the address last loaded for
 * `sessionId`, else the first port its jobs and services listen on, shown at `screen`. Each **Attach** of what was
 * picked in it is appended to the view's composer.
 */
function BrowserPage({ view, sessionId, page, active, pages, onReview, screen, onScreen }: {
	view: LiveView;
	sessionId: string;
	page: ReviewPage | null;
	active: boolean;
	/** The pages the latest reply listed, which **Review visuals** opens as tabs. */
	pages: readonly ReviewPage[];
	onReview: () => void;
	/** The session's **Screen size**, which every tab shows and its toolbar changes with `onScreen`. */
	screen: ScreenChoice;
	onScreen: (screen: ScreenChoice) => void;
}) {
	const { read } = sessionProcessesStore.use();
	const servers = useMemo(() => devServers(read?.data ?? null, view.instanceId), [read, view.instanceId]);
	const candidates = useMemo(() => browserCandidates(servers), [servers]);
	const ports = useMemo(
		() => ({ session: candidates.map(candidate => candidate.port), other: read?.data.find(listed => listed.instanceId === view.instanceId)?.otherPorts ?? [] }),
		[candidates, read, view.instanceId],
	);
	const [saved] = useState(() => addresses.get(sessionId));
	const [maximized, setMaximized] = useState(false);
	const shown = screenOf(screen);
	const fit = useFitZoom(shown);
	const webview = useWebview({
		initial: page?.url ?? initialAddress(saved, candidates),
		onSelection: boxes => picking.onSelection(boxes),
		onNavigate: url => {
			if (page === null) addresses.set(sessionId, url);
		},
		// The app has the focus while maximized, so its Escape stops picking or restores too.
		onEscape: () => picking.stop() || setMaximized(false),
		onPickKey: key => picking.pickKey(key),
		ports,
		screen,
	});
	// Picking draws over the shown, zoomed screen, so it shows the app's boxes at the zoom.
	const picking = usePicking(webview, liveDraftKey(view), screenName(screen), fit.zoom);
	const [menuOpen, setMenuOpen] = useState(false);
	const { request } = useDashboardActions();
	const startServer = useAction(async () => {
		const answer = await writeStartServer(view.instanceId);
		if ("started" in answer) {
			webview.load(`http://localhost:${answer.started.port}`);
			toasts({ title: `Started ${answer.started.command}` });
			return;
		}
		request({ t: "prompt", view, text: `${START_SERVER_PROMPT}\n\nStarting it directly failed: ${answer.fallback}`, images: [], delivery: "followUp" });
		toasts({ title: "Asked the session to start its dev server", description: answer.fallback });
	}, "Cannot start the dev server");
	const stopServer = useAction(async (server: DevServer) => {
		await writeProcessStop(view.instanceId, server.id);
		toasts({ title: `Stopped ${commandLabel(server.label)}` });
	}, "Cannot stop the dev server");
	// The candidates choose the first address, fill the server menu, and name the ports a sign-in comes back to, so `ps` and `lsof` run only until they are read once, and while the menu is open.
	sessionProcessesStore.usePolling(null, webview.src === null || read === null || menuOpen);
	const mounted = webview.src !== null;
	const zoom = fit.zoom;
	useShortcuts({ browserRestore: () => active && (picking.stop() || (maximized ? setMaximized(false) : false)) });
	const sectionRef = useRef<HTMLElement>(null);
	// What the maximized Browser covers leaves the tab order and the accessibility tree.
	useEffect(() => (maximized && sectionRef.current ? inertAround(sectionRef.current) : undefined), [maximized]);

	return (
		<section
			ref={sectionRef}
			aria-label="Browser"
			// Maximized, it covers the window below the header (`WindowHeader`, one header height tall), whose window buttons and drag strip stay usable.
			className={cn("@container/browser flex min-h-0 flex-col bg-background", maximized ? "fixed inset-x-0 top-(--title-bar-height) bottom-0 z-30" : "flex-1")}
		>
			{/* In a narrow Browser, such as the sidebar at its default width, the address field takes a row of its own below the buttons. */}
			<div className="flex min-h-9 shrink-0 flex-wrap items-center gap-0.5 border-b border-border px-1.5 @max-[24rem]/browser:pt-1 @max-[16rem]/browser:gap-0">
				<ToolbarButton label="Back" control="browser.back" disabled={!webview.ready || !webview.history.back} onClick={webview.back}>
					<IconArrowLeft />
				</ToolbarButton>
				<ToolbarButton label="Forward" control="browser.forward" disabled={!webview.ready || !webview.history.forward} onClick={webview.forward}>
					<IconArrowRight />
				</ToolbarButton>
				<ToolbarButton label="Reload" control="browser.reload" disabled={!webview.ready} onClick={webview.reload}>
					<IconArrowRotateClockwise />
				</ToolbarButton>
				<form
					className="mx-1 min-w-0 flex-1 @max-[24rem]/browser:order-last @max-[24rem]/browser:mx-0 @max-[24rem]/browser:basis-full @max-[24rem]/browser:pb-1.5"
					onSubmit={event => {
						event.preventDefault();
						webview.load(webview.address);
					}}
				>
					<input
						aria-label="Address"
						value={webview.address}
						placeholder="http://localhost:5173"
						spellCheck={false}
						autoComplete="off"
						onChange={event => webview.setAddress(event.target.value)}
						className="h-7 w-full truncate rounded-md border border-transparent bg-muted/60 px-2 text-xs outline-none placeholder:text-muted-foreground/70 hover:border-border focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
					/>
				</form>
				<DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
					<Tooltip content="Dev servers this session runs" side="bottom">
						<DropdownMenuTrigger {...activityControl("browser.server")} render={<Button variant="ghost" size="icon-compact" aria-label="Dev servers" />}>
							<IconServer />
						</DropdownMenuTrigger>
					</Tooltip>
					<DropdownMenuContent align="end" className="max-w-96">
						{read === null && <MenuItem disabled>Looking for dev servers…</MenuItem>}
						{read !== null && candidates.length === 0 && <MenuItem disabled>This session runs no dev server</MenuItem>}
						{candidates.map(candidate => (
							<Tooltip key={candidate.url} content={candidate.label} side="left">
								<MenuItem onClick={() => webview.load(candidate.url)}>
									<span className="min-w-0 flex-1 truncate">{commandLabel(candidate.label)}</span>
									<span className="font-mono text-xs text-muted-foreground">:{candidate.port}</span>
								</MenuItem>
							</Tooltip>
						))}
						<MenuSeparator />
						<MenuItem {...activityControl("browser.start-server")} disabled={startServer.pending} onClick={() => startServer.run()}>
							<IconPlay />
							{startServer.pending ? "Starting dev server…" : "Start dev server"}
						</MenuItem>
						{servers.length === 1 && (
							<MenuItem {...activityControl("browser.stop-server")} disabled={stopServer.pending} onClick={() => stopServer.run(servers[0])}>
								<IconStopCircle />
								<span className="flex-1">{stopServer.pending ? "Stopping dev server…" : "Stop dev server"}</span>
								<span className="font-mono text-xs text-muted-foreground">{servers[0].ports.map(port => `:${port}`).join(" ")}</span>
							</MenuItem>
						)}
						{servers.length > 1 && (
							<MenuSubmenu>
								<MenuSubmenuTrigger {...activityControl("browser.stop-server")} disabled={stopServer.pending}>
									<IconStopCircle />
									{stopServer.pending ? "Stopping dev server…" : "Stop dev server"}
								</MenuSubmenuTrigger>
								<MenuSubmenuContent className="max-w-96">
									{servers.map(server => (
										<Tooltip key={server.id} content={server.label} side="left">
											<MenuItem onClick={() => stopServer.run(server)}>
												<span className="min-w-0 flex-1 truncate">{commandLabel(server.label)}</span>
												<span className="font-mono text-xs text-muted-foreground">{server.ports.map(port => `:${port}`).join(" ")}</span>
											</MenuItem>
										</Tooltip>
									))}
								</MenuSubmenuContent>
							</MenuSubmenu>
						)}
					</DropdownMenuContent>
				</DropdownMenu>
				{CAPTURE_AVAILABLE && (
					<ToolbarButton
						label="Pick in the app"
						control="browser.select-element"
						disabled={!webview.ready}
						pressed={picking.mode !== null}
						onClick={() => picking.stop() || picking.choose("select")}
					>
						<IconCursorClick />
					</ToolbarButton>
				)}
				{CAPTURE_AVAILABLE && (
					<ToolbarButton label="Screenshot" control="browser.screenshot" disabled={!webview.ready} onClick={() => void picking.screenshot()}>
						<IconCamera1 />
					</ToolbarButton>
				)}
				{SCREEN_AVAILABLE && <ScreenSizeMenu screen={screen} onScreen={onScreen} />}
				{pages.length > 0 && (
					<ToolbarButton
						label={`Review visuals: ${pages.map(each => each.label).join(" · ")}`}
						control="browser.review-visuals"
						ai
						disabled={false}
						onClick={onReview}
					>
						<IconEyeOpen />
					</ToolbarButton>
				)}
				<MoreActionsMenu name="the Browser">
					<MenuItem {...activityControl("browser.maximize")} onClick={() => setMaximized(!maximized)}>
						{maximized ? <IconMinimize /> : <IconExpand />}
						{maximized ? "Restore Browser" : "Maximize Browser"}
						{maximized && <MenuShortcut>{shortcutLabels("browserRestore").join(" ")}</MenuShortcut>}
					</MenuItem>
					{mounted && (
						<MenuLinkItem {...activityControl("browser.open-in-browser")} href={webview.address} target="_blank" rel="noopener noreferrer">
							<IconSquareArrowTopRight />
							Open in default browser
						</MenuLinkItem>
					)}
				</MoreActionsMenu>
			</div>
			{webview.problem && (
				<p role="status" className="shrink-0 border-b border-border px-3 py-1.5 text-xs text-destructive">
					{webview.problem}
				</p>
			)}
			{webview.src === null ? (
				<div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground">
					<IconServer className="size-6 text-muted-foreground/60" />
					<p>No dev server found for this session.</p>
					<p className="text-xs text-muted-foreground/80">Start one, or type its address above.</p>
					<Button
						{...activityControl("browser.start-server")}
						variant="outline"
						size="sm"
						leadingIcon={IconPlay}
						loading={startServer.pending}
						className="mt-1"
						onClick={() => startServer.run()}
					>
						Start dev server
					</Button>
				</div>
			) : (
				<div className={cn("relative flex min-h-0 flex-1 flex-col", shown && "overflow-hidden bg-muted p-3")}>
					{/* The room the frame fits in, which the zoom is measured against; its top padding holds the size line, which rides on the frame. */}
					<div ref={fit.ref} className={cn("flex min-h-0 min-w-0 flex-1", shown && "items-center justify-center pt-5.5")}>
						<div className={cn("relative flex min-h-0", shown ? "shrink-0" : "flex-1")} style={shown ? { width: shown.width * zoom, height: shown.height * zoom } : undefined}>
							{shown && (
								<p className="absolute inset-x-0 bottom-full mb-1.5 h-4 text-center text-xs leading-4 whitespace-nowrap text-muted-foreground tabular-nums">
									{shown.width}×{shown.height} · {Math.round(zoom * 100)}%
								</p>
							)}
							<div className={cn("relative flex min-h-0 flex-1", shown && "overflow-hidden bg-background shadow-sm ring-1 ring-border")}>
								<webview
									ref={webview.ref}
									src={webview.src}
									partition={PREVIEW_PARTITION}
									// Without it the guest drops every `window.open` and `target="_blank"` link; with it the shell opens them in the browser.
									// React writes no attribute for `true` on a name it does not know, and Electron reads only the attribute's presence.
									allowpopups={"" as unknown as boolean}
									// A screen size keeps its own CSS size and shows scaled to the frame, so the app lays out as on the device.
									className={shown ? "absolute top-0 left-0 flex origin-top-left" : "flex min-h-0 w-full flex-1"}
									style={shown ? { width: shown.width, height: shown.height, transform: `scale(${zoom})` } : undefined}
								/>
								{picking.mode !== null && (
									<Picking
										mode={picking.mode}
										color={picking.color}
										elements={picking.elements}
										onDeselect={webview.deselect}
										onAttach={picking.attach}
										attaching={picking.attaching}
									/>
								)}
							</div>
						</div>
					</div>
					{picking.mode !== null && <PickModes mode={picking.mode} onMode={picking.choose} />}
				</div>
			)}
		</section>
	);
}
