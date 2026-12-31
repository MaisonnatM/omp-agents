/** `DashboardSidebar`, one of the dashboard's two sidebars, resizable and closeable; `useSidebarPanels` keeps both panels' state and `SidebarToggle` shows or hides one. */
import { IconSidebarHiddenLeftWide, IconSidebarHiddenRightWide, IconSidebarSimpleLeftWide, IconSidebarSimpleRightWide } from "central-icons";
import type { IconComponent } from "@/lib/icon-context";
import { createContext, type ReactNode, type TouchEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { Sidebar, type SidebarSide } from "@/components/ui/sidebar";
import { QUICK_TOOLTIP_DELAY, Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { activityControl } from "../activity";
import { type ShortcutId, shortcutLabels } from "../shortcuts";
import { useStoredState } from "../stored-state";
import { Separator, useDragSeparator } from "./drag-separator";
import { HistoryButtons } from "./header-controls";

/**
 * The dashboard's two sidebars, each one resizable and closeable on its own. Fluid's provider holds a single width
 * and open state, and its rail resizes by pointer only and collapses on click without persisting. So each side keeps
 * its own state here, stored in localStorage, and a separator replaces the rail: pointer drag, arrow keys, and
 * double-click to reset.
 */
const MIN_WIDTH = 240;
/** What the session pane keeps between the sidebars, in px, however wide the right one is dragged. */
const PANE_MIN_WIDTH = 480;
/** A phone's width, in px: a window narrower than this has no room for a sidebar beside a usable pane, so its sidebars float. `--breakpoint-phone` in `web/globals.css` draws the same line for `max-phone:`. */
export const PHONE_MAX_WIDTH = MIN_WIDTH + PANE_MIN_WIDTH;
const STEP = 16;
/** What a floating sidebar leaves of the page beside it, in px, for a tap that closes it. */
const FLOATING_TAP_STRIP = 46;
/** The show and hide motion: a drawer's curve, fast out of the gate and settling without overshoot. */
const MOTION_MS = 260;
/** How far left a finger swipes, in px, to close the floating Sessions sidebar. */
const SWIPE_CLOSE = 60;
const MOTION = "ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none";

interface SidebarSpec {
	/** What the sidebar lists, as its controls name it. */
	name: string;
	id: string;
	defaultWidth: number;
	/** In px; the right sidebar goes wider, so the Browser can show an app at a laptop's width, as far as the session pane keeps {@link PANE_MIN_WIDTH}. */
	maxWidth: number;
	widthKey: string;
	openKey: string;
	shortcut: ShortcutId;
	hideIcon: IconComponent;
	showIcon: IconComponent;
	/** Whether the toggle rides the sidebar's outer edge, 9 px in from it, and stays in the header row once the sidebar closes; otherwise it sits in the pane header. */
	edgeToggle: boolean;
	/** How the docked sidebar's panel draws: the sessions sidebar sits on the window with no border, the details sidebar continues the page's inset panel, its left border the only line between them. */
	panel: string;
}

const SIDEBARS: Record<SidebarSide, SidebarSpec> = {
	left: {
		name: "Sessions",
		id: "sessions-sidebar",
		defaultWidth: 320,
		maxWidth: 560,
		widthKey: "omp-agents.sidebar-width",
		openKey: "omp-agents.sidebar-open",
		shortcut: "sessionsSidebar",
		hideIcon: IconSidebarHiddenLeftWide,
		showIcon: IconSidebarSimpleLeftWide,
		edgeToggle: true,
		panel: "",
	},
	right: {
		name: "Details",
		id: "details-sidebar",
		defaultWidth: 288,
		maxWidth: 960,
		widthKey: "omp-agents.plan-width",
		openKey: "omp-agents.plan-open",
		shortcut: "detailsSidebar",
		hideIcon: IconSidebarHiddenRightWide,
		showIcon: IconSidebarSimpleRightWide,
		edgeToggle: false,
		panel: "inset-panel rounded-l-none bg-background",
	},
};

export interface SidebarPanel {
	open: boolean;
	/** In px, within {@link MIN_WIDTH} and {@link SidebarPanel.max}. */
	width: number;
	/** The widest the sidebar can be in the window now, in px. */
	max: number;
	/** The window is too narrow to keep the sidebar beside a usable page, so the open sidebar floats over the page instead of shrinking it. */
	floating: boolean;
}

const clamp = (width: number, max: number): number => Math.round(Math.min(max, Math.max(MIN_WIDTH, width)));

interface StoredPanel {
	open: boolean;
	/** As stored, which a narrow window can cut without changing it. */
	width: number;
	setWidth: (width: number) => void;
	setOpen: (open: boolean) => void;
}

/** `side`'s panel as localStorage keeps it. A default is removed rather than stored, so a reset sidebar follows the default if it changes. */
function useStoredPanel(side: SidebarSide): StoredPanel {
	const { widthKey, openKey, defaultWidth } = SIDEBARS[side];
	const [width, setWidth] = useStoredState(widthKey, raw => {
		const stored = Number(raw);
		return Number.isFinite(stored) && stored > 0 ? stored : defaultWidth;
	});
	const [open, setOpen] = useStoredState(openKey, raw => raw !== "false");
	return { open, width, setWidth, setOpen };
}

/** `side`'s panel; a floating one covers the page, as on a phone, so it opens only when asked and keeps that in memory, out of what the window stores. */
function usePanel(side: SidebarSide, floating: boolean): StoredPanel {
	const stored = useStoredPanel(side);
	const [open, setOpen] = useState(false);
	return floating ? { ...stored, open, setOpen } : stored;
}

const subscribeResize = (onChange: () => void): (() => void) => {
	window.addEventListener("resize", onChange);
	return () => window.removeEventListener("resize", onChange);
};

export interface SidebarPanels {
	panels: Record<SidebarSide, SidebarPanel>;
	resize: (side: SidebarSide, width: number) => void;
	/** Shows or hides `side`. Focus inside what hides moves to the toggle that replaces it. */
	setOpen: (side: SidebarSide, open: boolean) => void;
}

export function useSidebarPanels(): SidebarPanels {
	const windowWidth = useSyncExternalStore(subscribeResize, () => window.innerWidth);
	const floating = windowWidth < PHONE_MAX_WIDTH;
	const sides: Record<SidebarSide, StoredPanel> = { left: usePanel("left", floating), right: usePanel("right", floating) };
	// A floating sidebar takes the whole window but a strip, which a tap closes it on, since its rows and the Details tabs cut to nothing in a desktop sidebar's width.
	const floatingMax = Math.max(MIN_WIDTH, windowWidth - FLOATING_TAP_STRIP);
	const panel = (side: SidebarSide, max: number): SidebarPanel => ({ open: sides[side].open, width: floating ? max : clamp(sides[side].width, max), max, floating });
	const left = panel("left", floating ? floatingMax : SIDEBARS.left.maxWidth);
	const leftShown = left.open ? left.width : 0;
	const panels = { left, right: panel("right", floating ? floatingMax : Math.max(MIN_WIDTH, Math.min(SIDEBARS.right.maxWidth, windowWidth - leftShown - PANE_MIN_WIDTH))) };
	return {
		panels,
		resize: (side, width) => sides[side].setWidth(clamp(width, panels[side].max)),
		setOpen: (side, open) => {
			if (open === sides[side].open) return;
			const { id } = SIDEBARS[side];
			const hiding = document.querySelector(open ? `[aria-controls="${id}"][aria-expanded="false"]` : `#${id}`);
			const refocus = hiding?.contains(document.activeElement) ?? false;
			flushSync(() => sides[side].setOpen(open));
			if (refocus) document.querySelector<HTMLElement>(`[aria-controls="${id}"]:not([hidden] *)`)?.focus();
		},
	};
}

interface SidebarToggleProps {
	side: SidebarSide;
	open: boolean;
	onToggle: () => void;
}

/** Shows or hides a sidebar: the left one's from the corner it rides on, the right one's from the pane header. */
export function SidebarToggle({ side, open, onToggle }: SidebarToggleProps) {
	const { name, id, shortcut, hideIcon: Hide, showIcon: Show } = SIDEBARS[side];
	return (
		<Tooltip content={`${open ? "Hide" : "Show"} the ${name.toLowerCase()} sidebar`} shortcut={shortcutLabels(shortcut)} side="bottom" delayDuration={QUICK_TOOLTIP_DELAY}>
			<Button
				{...activityControl(side === "left" ? "sidebar.left.toggle" : "sidebar.right.toggle")}
				variant="ghost"
				size="icon-compact"
				// On a touch screen the left toggle, alone in its corner, also takes taps up to 4px outside its 36px box, the 44px a finger needs; the right one sits among the header's buttons, whose taps that margin would take.
				className={cn("shrink-0 text-muted-foreground", side === "left" && "pointer-coarse:after:-inset-1")}
				aria-label={`${name} sidebar`}
				aria-expanded={open}
				aria-controls={id}
				onClick={onToggle}
			>
				<span className="grid *:col-start-1 *:row-start-1">
					<Hide className={cn("transition-opacity", MOTION, !open && "opacity-0")} style={{ transitionDuration: `${MOTION_MS}ms` }} />
					<Show className={cn("transition-opacity", MOTION, open && "opacity-0")} style={{ transitionDuration: `${MOTION_MS}ms` }} />
				</span>
			</Button>
		</Tooltip>
	);
}

interface SidebarResizeHandleProps {
	side: SidebarSide;
	width: number;
	max: number;
	onWidth: (width: number) => void;
	onDragging: (dragging: boolean) => void;
}

function SidebarResizeHandle({ side, width, max, onWidth, onDragging }: SidebarResizeHandleProps) {
	const { name, defaultWidth } = SIDEBARS[side];
	// The handle sits on the sidebar's inner edge: moving it toward the page widens the left sidebar and narrows the right one.
	const direction = side === "left" ? 1 : -1;
	const events = useDragSeparator({
		value: width,
		onValue: onWidth,
		axis: "vertical",
		direction,
		keyStep: STEP,
		shiftSteps: 4,
		min: MIN_WIDTH,
		max,
		reset: defaultWidth,
		read: (event, start) => start.value + direction * (event.clientX - start.coordinate),
	});
	return (
		<Separator
			{...events}
			onPointerDown={event => {
				onDragging(true);
				events.onPointerDown(event);
			}}
			onPointerUp={event => {
				onDragging(false);
				events.onPointerUp(event);
			}}
			onPointerCancel={() => {
				onDragging(false);
				events.onPointerCancel();
			}}
			onLostPointerCapture={() => onDragging(false)}
			axis="vertical"
			label={`Resize the ${name.toLowerCase()} sidebar`}
			min={MIN_WIDTH}
			max={max}
			now={width}
			className={cn("inset-y-0 w-3 cursor-col-resize", side === "left" ? "-right-1.5" : "-left-1.5")}
		/>
	);
}

interface DashboardSidebarProps {
	side: SidebarSide;
	panel: SidebarPanel;
	onResize: (width: number) => void;
	onToggle: () => void;
	/** The address of what the page shows; a change closes a floating sidebar. */
	address: string;
	/** Places the sidebar in the window's grid. */
	className?: string;
	children: ReactNode;
}

/** Whether the sidebar a component sits in is open, so what it shows is in sight; outside any sidebar it always is. */
export const SidebarOpen = createContext(true);

/**
 * A sidebar with its resize handle, sliding its width open and shut, to nothing. A sidebar with an edge toggle keeps it on
 * its outer edge, so the toggle glides with the edge and follows a resize drag, and stays in the header row once closed. The
 * hidden sidebar stays mounted, so its filter and scroll survive; the right one's toggle sits in the pane header (see `App`).
 */
export function DashboardSidebar({ side, panel, onResize, onToggle, address, className, children }: DashboardSidebarProps) {
	const { id, edgeToggle, panel: panelStyle } = SIDEBARS[side];
	// While the width moves: the transition applies only then, so a resize drag follows the pointer without lag.
	const [moving, setMoving] = useState(false);
	const [shownOpen, setShownOpen] = useState(panel.open);
	if (shownOpen !== panel.open) {
		setShownOpen(panel.open);
		setMoving(true);
	}
	useEffect(() => {
		if (!moving) return;
		const timer = window.setTimeout(() => setMoving(false), MOTION_MS);
		return () => window.clearTimeout(timer);
	}, [moving, panel.open]);
	// A floating sidebar is a place to pick where to go: once a pick changes the address, it gets out of the page's way.
	const floatingOpen = panel.floating && panel.open;
	const shownAddress = useRef(address);
	useEffect(() => {
		if (shownAddress.current === address) return;
		shownAddress.current = address;
		if (floatingOpen) onToggle();
	}, [address, floatingOpen, onToggle]);
	// While a resize drag runs: a page in a `<webview>`, the Browser's, would take the pointer from the handle's capture once it crosses into it.
	const [dragging, setDragging] = useState(false);
	const sliding = !panel.floating && moving;
	// A floating sidebar slides over the page in place of taking width from it; `starting:` gives its first frame, since a closed one is hidden.
	const offscreen = side === "left" ? "-translate-x-full starting:-translate-x-full" : "translate-x-full starting:translate-x-full";
	const floatingClass = cn("absolute inset-y-0 z-40 transition-[translate] shadow-xl", MOTION, side === "left" ? "left-0 bg-sidebar starting:-translate-x-full" : "right-0 bg-background starting:translate-x-full", !panel.open && offscreen);
	// A swipe back toward its edge closes the Sessions sidebar; the details sidebar has rows of tabs that scroll sideways under the same finger.
	const swipeStart = useRef<{ x: number; y: number } | null>(null);
	const swipe = floatingOpen && side === "left" && {
		onTouchStart: (event: TouchEvent) => {
			const touch = event.touches[0];
			swipeStart.current = touch && event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
		},
		onTouchEnd: (event: TouchEvent) => {
			const start = swipeStart.current;
			const touch = event.changedTouches[0];
			swipeStart.current = null;
			if (!start || !touch) return;
			const left = start.x - touch.clientX;
			if (left > SWIPE_CLOSE && left > 2 * Math.abs(touch.clientY - start.y)) onToggle();
		},
	};
	return (
		<div className={cn("relative h-full shrink-0", className, sliding && cn("transition-[width]", MOTION))} style={{ width: panel.open && !panel.floating ? panel.width : 0, transitionDuration: `${MOTION_MS}ms` }}>
			{floatingOpen && <button type="button" aria-label={`Hide the ${SIDEBARS[side].name.toLowerCase()} sidebar`} className="fixed inset-0 z-30 cursor-default bg-scrim/20 transition-opacity duration-200 starting:opacity-0 motion-reduce:transition-none" onClick={onToggle} />}
			{/* The content stays put against the outer edge while the width slides; the toggle sits outside it, so a closed sidebar's toggle is not clipped. */}
			<div className={cn("flex h-full", side === "right" && "justify-end", !panel.floating && (!panel.open || moving) && "overflow-hidden")}>
				{/* Closing, it turns inert at once so focus and clicks leave it, and hidden once the width has slid shut. */}
				<Sidebar
					id={id}
					side={side}
					{...swipe}
					hidden={!panel.open && !moving}
					inert={!panel.open}
					className={cn(panel.floating ? floatingClass : "relative", "h-full", dragging && "[&_webview]:pointer-events-none")}
					panelClassName={panel.floating ? undefined : panelStyle}
					style={{ width: panel.width, transitionDuration: panel.floating ? `${MOTION_MS}ms` : undefined }}
				>
					<SidebarOpen.Provider value={panel.open}>{children}</SidebarOpen.Provider>
					{!panel.floating && <SidebarResizeHandle side={side} width={panel.width} max={panel.max} onWidth={onResize} onDragging={setDragging} />}
				</Sidebar>
			</div>
			{edgeToggle && (
				<div
					className={cn(
						"absolute top-[calc((var(--window-header-height)-1.75rem)/2)] flex items-center gap-0.5 [-webkit-app-region:no-drag]",
						// A closed sidebar leaves no strip: its toggle floats over the header's left end, past the desktop app's window buttons, which `WindowHeader` keeps clear.
						"handheld:top-[calc((var(--window-header-height)-2.25rem)/2)]",
						floatingOpen ? "z-50 -translate-x-full transition-opacity duration-200 starting:opacity-0 motion-reduce:transition-none" : panel.floating ? "left-[9px] z-20 handheld:left-1.5" : panel.open ? "right-[9px] z-10" : "left-[calc(env(titlebar-area-x,0px)+9px)] z-20",
					)}
					// Remounts as a floating sidebar opens, so the buttons fade in at its far edge instead of jumping there.
					key={floatingOpen ? "floating" : "edge"}
					style={floatingOpen ? { left: panel.width - 9 } : undefined}
				>
					<SidebarToggle side={side} open={panel.open} onToggle={onToggle} />
					{/* A docked sidebar, or a phone's open one, holds back and forward at its right edge; otherwise `WindowHeader` shows them. */}
					{panel.open && (
						<div className={cn(panel.floating && "hidden handheld:block")}>
							<HistoryButtons />
						</div>
					)}
				</div>
			)}
		</div>
	);
}
