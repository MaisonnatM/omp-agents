/**
 * `BrowserCanvas`: the Browser's **Canvas**, a board to pan and zoom that shows the session's app in frames at screen
 * sizes. A click in a frame selects an element, whose styles and text the inspector edits live, and **Apply** asks the
 * session to change the source to match.
 */
import { IconArrowRedoDown, IconArrowUndoUp, IconCrossMedium, IconCrossSmall, IconCursor1, IconCursorClick, IconFocusSquare, IconHand5Finger, IconPlusSmall, IconZoomIn, IconZoomOut } from "central-icons";
import type { IconComponent } from "@/lib/icon-context";
import { type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { ControlId } from "../../src/shared/activity";
import { type BrowserPorts, isTypingTarget, PREVIEW_PARTITION, SCREEN_SIZES, type ScreenChoice, screenChoice, screenOf } from "../../src/shared/desktop-bridge";
import type { LiveView } from "../../src/shared/sessions";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem } from "@/components/ui/menu";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { activityControl } from "../activity";
import { SCREEN_LABELS } from "../browser-model";
import { type CanvasFrame, type FrameSize, frameSize, pageOf } from "../canvas-model";
import { type ShortcutId, shortcutLabels, useShortcuts } from "../shortcuts";
import { type Canvas, useCanvas } from "../use-canvas";
import { useWebview } from "../use-webview";
import { inertAround, SCREEN_ICONS, ToolbarButton } from "./browser-toolbar";
import { CanvasInspector } from "./canvas-inspector";

/** What a pointer does over the frames: select an element, use the app, or pan the surface. */
type CanvasMode = "select" | "interact" | "hand";

const MODES: readonly { mode: CanvasMode; label: string; icon: IconComponent; control: ControlId; shortcut: ShortcutId }[] = [
	{ mode: "select", label: "Select", icon: IconCursor1, control: "canvas.mode.select", shortcut: "canvasSelect" },
	{ mode: "interact", label: "Interact", icon: IconCursorClick, control: "canvas.mode.interact", shortcut: "canvasInteract" },
	{ mode: "hand", label: "Hand", icon: IconHand5Finger, control: "canvas.mode.hand", shortcut: "canvasHand" },
];

/** The screen sizes a frame can show, every one but **Fit panel**. */
const FRAME_SIZES = SCREEN_SIZES.filter((size): size is FrameSize => size !== "fit");

/** Where the surface shows the canvas: the screen pixel of the canvas origin, and the zoom. */
interface Camera {
	x: number;
	y: number;
	zoom: number;
}

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 2;
/** How much each zoom button press zooms. */
const ZOOM_STEP = 1.25;
/** How much one pixel of a pinch or a Ctrl+wheel zooms, as an exponent. */
const WHEEL_ZOOM = 0.01;
/** The room Zoom to fit leaves around the frames, in screen pixels. */
const FIT_PADDING = 48;
/** The height of the label above each frame, in screen pixels, which Zoom to fit leaves room for. */
const LABEL_HEIGHT = 24;
/** The room the floating toolbar takes at the bottom of the board, its offset included, which Zoom to fit leaves clear. */
const TOOLBAR_ROOM = 60;
/** How far a pointer moves before a press on the background is a pan rather than a click. */
const CLICK_SLOP = 3;

const clampZoom = (zoom: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

/** `camera` at `zoom`, keeping the canvas point under `point`, in the surface's pixels, where it is. */
function zoomAround(camera: Camera, zoom: number, point: { x: number; y: number }): Camera {
	const next = clampZoom(zoom);
	const scale = next / camera.zoom;
	return { zoom: next, x: point.x - (point.x - camera.x) * scale, y: point.y - (point.y - camera.y) * scale };
}

/** The screen a frame emulates and its CSS size, which a frame size always has. */
function frameScreen(frame: CanvasFrame): { choice: ScreenChoice; width: number; height: number } {
	const choice = screenChoice(frameSize(frame), frame.screen.landscape);
	const { width, height } = screenOf(choice) ?? { width: 0, height: 0 };
	return { choice, width, height };
}

/** The camera that shows every frame and its label in a surface of `room`'s size, above the floating toolbar, at 100% at most. */
function fitCamera(frames: readonly CanvasFrame[], room: { width: number; height: number }): Camera {
	if (frames.length === 0) return { x: 0, y: 0, zoom: 1 };
	const boxes = frames.map(frame => ({ ...frameScreen(frame), x: frame.x, y: frame.y }));
	const left = Math.min(...boxes.map(box => box.x));
	const top = Math.min(...boxes.map(box => box.y));
	const width = Math.max(...boxes.map(box => box.x + box.width)) - left;
	const height = Math.max(...boxes.map(box => box.y + box.height)) - top;
	const zoom = clampZoom(Math.min((room.width - 2 * FIT_PADDING) / width, (room.height - 2 * FIT_PADDING - LABEL_HEIGHT - TOOLBAR_ROOM) / height, 1));
	return { zoom, x: (room.width - width * zoom) / 2 - left * zoom, y: (room.height + LABEL_HEIGHT - TOOLBAR_ROOM - height * zoom) / 2 - top * zoom };
}

/** A thin rule between groups of buttons. */
const Divider = () => <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-border" />;

/** A tool of the board's floating toolbar, as Figma's: filled with the accent color while it is on. */
function ToolButton({ label, control, shortcut, pressed, onClick, children }: {
	label: string;
	control: ControlId;
	shortcut: readonly string[];
	pressed: boolean;
	onClick: () => void;
	children: ReactNode;
}) {
	return (
		<Tooltip content={label} shortcut={shortcut} side="top">
			<Button {...activityControl(control)} variant={pressed ? "primary" : "ghost"} size="icon" aria-label={label} aria-pressed={pressed} onClick={onClick}>
				{children}
			</Button>
		</Tooltip>
	);
}

/**
 * Live session `view`'s Canvas over the app the Browser shows at `address`, covering the window below its header until
 * `onClose`. An empty Canvas opens with one frame of that page at the Browser's `screen`. `working` is whether the
 * session runs a turn, after which the frames check what it changed.
 */
export function BrowserCanvas({ view, sessionId, ports, address, screen, working, onClose }: {
	view: LiveView;
	sessionId: string;
	ports: BrowserPorts;
	address: string;
	screen: ScreenChoice;
	working: boolean;
	onClose: () => void;
}) {
	const [origin] = useState(() => new URL(address).origin);
	// Each page shows after the app's host, as the Browser's address field shows it.
	const host = new URL(origin).host;
	const canvas = useCanvas({ view, sessionId, origin, working });
	const [mode, setMode] = useState<CanvasMode>("select");
	const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
	const [accent] = useState(() => getComputedStyle(document.documentElement).getPropertyValue("--primary").trim());
	const rootRef = useRef<HTMLDivElement>(null);
	const surfaceRef = useRef<HTMLDivElement>(null);
	const { frames } = canvas.doc;

	// What the Canvas covers leaves the tab order and the accessibility tree; focus starts on the Canvas and goes back to the Browser's Canvas button after.
	useEffect(() => {
		const root = rootRef.current;
		if (!root) return;
		const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const restore = inertAround(root);
		root.focus();
		return () => {
			restore();
			opener?.focus();
		};
	}, []);

	// An empty Canvas starts with the page the Browser shows, at its screen size; the ref keeps a second mount from adding another.
	const seeded = useRef(false);
	useEffect(() => {
		if (seeded.current) return;
		seeded.current = true;
		if (frames.length === 0) canvas.addFrame(pageOf(address), screen.size === "fit" ? screenChoice("desktop", false) : screen);
	});

	const zoomToFit = (): void => {
		const surface = surfaceRef.current;
		if (surface) setCamera(fitCamera(frames, surface.getBoundingClientRect()));
	};
	// The Canvas opens zoomed to fit its frames.
	const fitted = useRef(false);
	useEffect(() => {
		if (fitted.current || frames.length === 0) return;
		fitted.current = true;
		zoomToFit();
	});

	const zoomBy = (factor: number): void => {
		const surface = surfaceRef.current;
		if (!surface) return;
		const { width, height } = surface.getBoundingClientRect();
		setCamera(current => zoomAround(current, current.zoom * factor, { x: width / 2, y: height / 2 }));
	};

	// A pinch or Ctrl+wheel zooms around the pointer and a plain wheel pans; React's wheel listener is passive, so it cannot keep the page from zooming.
	useEffect(() => {
		const surface = surfaceRef.current;
		if (!surface) return;
		const onWheel = (event: WheelEvent): void => {
			event.preventDefault();
			if (event.ctrlKey || event.metaKey) {
				const rect = surface.getBoundingClientRect();
				const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
				setCamera(current => zoomAround(current, current.zoom * Math.exp(-event.deltaY * WHEEL_ZOOM), point));
			} else setCamera(current => ({ ...current, x: current.x - event.deltaX, y: current.y - event.deltaY }));
		};
		surface.addEventListener("wheel", onWheel, { passive: false });
		return () => surface.removeEventListener("wheel", onWheel);
	}, []);

	// A drag on the background, or anywhere in Hand mode, pans; a click on the background in Select mode clears the selection.
	const pan = useRef<{ x: number; y: number; moved: boolean } | null>(null);
	const [panning, setPanning] = useState(false);
	const panHandlers = {
		onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => {
			if (event.button !== 0 || (event.target instanceof Element && event.target.closest("[data-canvas-frame]"))) return;
			event.currentTarget.setPointerCapture(event.pointerId);
			pan.current = { x: event.clientX, y: event.clientY, moved: false };
		},
		onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => {
			const from = pan.current;
			if (!from) return;
			const dx = event.clientX - from.x;
			const dy = event.clientY - from.y;
			if (!from.moved && Math.hypot(dx, dy) < CLICK_SLOP) return;
			pan.current = { x: event.clientX, y: event.clientY, moved: true };
			setPanning(true);
			setCamera(current => ({ ...current, x: current.x + dx, y: current.y + dy }));
		},
		onPointerUp: () => {
			if (pan.current && !pan.current.moved && mode === "select") canvas.clearSelection();
			pan.current = null;
			setPanning(false);
		},
		onPointerCancel: () => {
			pan.current = null;
			setPanning(false);
		},
	};

	const escape = (): void => {
		if (canvas.selection) canvas.clearSelection();
		else onClose();
	};
	useShortcuts({
		canvasClose: () => {
			// Esc in a field of the inspector leaves the field, keeping the Canvas and its selection.
			const focused = document.activeElement;
			if (focused instanceof HTMLElement && isTypingTarget(focused)) return void focused.blur();
			escape();
		},
		canvasSelect: () => setMode("select"),
		canvasInteract: () => setMode("interact"),
		canvasHand: () => setMode("hand"),
		// In a text field ⌘Z and ⇧⌘Z stay the field's own undo and redo.
		canvasUndo: () => (canvas.canUndo && !isTypingTarget(document.activeElement) ? canvas.undo() : false),
		canvasRedo: () => (canvas.canRedo && !isTypingTarget(document.activeElement) ? canvas.redo() : false),
	});

	// A new frame shows the page of the selection, else of the last frame.
	const page = canvas.selection?.page ?? frames.at(-1)?.path ?? pageOf(address);

	return (
		<div
			ref={rootRef}
			role="region"
			aria-label="Canvas"
			tabIndex={-1}
			// It covers the window below the header (`WindowHeader`, one header height tall), whose window buttons and drag strip stay usable, as the maximized Browser does.
			className="fixed inset-x-0 top-(--title-bar-height) bottom-0 z-30 flex flex-col bg-background outline-none"
		>
			<div className="flex h-9 shrink-0 items-center gap-0.5 border-b border-border px-1.5">
				<ToolbarButton label="Close Canvas" control="canvas.close" shortcut={shortcutLabels("canvasClose")} disabled={false} onClick={onClose}>
					<IconCrossMedium />
				</ToolbarButton>
				<Divider />
				<h2 className="flex-1 truncate px-1.5 text-sm font-medium">Canvas</h2>
				<ToolbarButton label="Undo" control="canvas.undo" shortcut={shortcutLabels("canvasUndo")} disabled={!canvas.canUndo} onClick={canvas.undo}>
					<IconArrowUndoUp />
				</ToolbarButton>
				<ToolbarButton label="Redo" control="canvas.redo" shortcut={shortcutLabels("canvasRedo")} disabled={!canvas.canRedo} onClick={canvas.redo}>
					<IconArrowRedoDown />
				</ToolbarButton>
			</div>
			<div className="flex min-h-0 flex-1">
				<div className="relative min-w-0 flex-1">
					<div
						ref={surfaceRef}
						className={cn("absolute inset-0 touch-none overflow-hidden bg-muted", mode === "hand" && "cursor-grab", panning && "cursor-grabbing")}
						{...panHandlers}
					>
						<div className="absolute top-0 left-0 origin-top-left" style={{ transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})` }}>
							{frames.map(frame => (
								<CanvasFrameView
									key={frame.id}
									frame={frame}
									canvas={canvas}
									origin={origin}
									host={host}
									ports={ports}
									picking={mode === "select"}
									accent={accent}
									zoom={camera.zoom}
									selected={canvas.selection?.frameId === frame.id}
									onEscape={escape}
								/>
							))}
						</div>
						{/* In Hand mode a clear layer over the frames takes the pointer, which a webview would keep. */}
						{mode === "hand" && <div aria-hidden className="absolute inset-0" />}
					</div>
					{/* The tools float over the board, as Figma's bottom toolbar; outside the surface, a press on them never pans. */}
					<div role="group" aria-label="Tools" className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-xl bg-popover p-1 shadow-lg ring-1 ring-border">
						{MODES.map(({ mode: each, label, icon: Icon, control, shortcut }) => (
							<ToolButton key={each} label={label} control={control} shortcut={shortcutLabels(shortcut)} pressed={mode === each} onClick={() => setMode(each)}>
								<Icon />
							</ToolButton>
						))}
						<Divider />
						<AddFrameMenu page={page} onAdd={size => canvas.addFrame(page, screenChoice(size, false))} />
					</div>
				</div>
				<CanvasInspector
					canvas={canvas}
					host={host}
					zoom={
						<>
							<ToolbarButton label="Zoom out" control="canvas.zoom-out" disabled={camera.zoom <= MIN_ZOOM} onClick={() => zoomBy(1 / ZOOM_STEP)}>
								<IconZoomOut />
							</ToolbarButton>
							<span className="w-9 text-center text-xs tabular-nums">{Math.round(camera.zoom * 100)}%</span>
							<ToolbarButton label="Zoom in" control="canvas.zoom-in" disabled={camera.zoom >= MAX_ZOOM} onClick={() => zoomBy(ZOOM_STEP)}>
								<IconZoomIn />
							</ToolbarButton>
							<ToolbarButton label="Zoom to fit" control="canvas.zoom-fit" disabled={frames.length === 0} onClick={zoomToFit}>
								<IconFocusSquare />
							</ToolbarButton>
						</>
					}
				/>
			</div>
		</div>
	);
}

/** The floating toolbar's **Add frame** menu: a frame of `page` at each screen size, added to the right of the others. */
function AddFrameMenu({ page, onAdd }: { page: string; onAdd: (size: FrameSize) => void }) {
	const [open, setOpen] = useState(false);
	return (
		<DropdownMenu open={open} onOpenChange={setOpen}>
			<Tooltip content={`Add frame of ${page}`} side="top" forceOpen={open ? false : undefined}>
				<DropdownMenuTrigger {...activityControl("canvas.add-frame")} render={<Button variant="ghost" size="icon" aria-label="Add frame" active={open} />}>
					<IconPlusSmall />
				</DropdownMenuTrigger>
			</Tooltip>
			<DropdownMenuContent side="top" align="center">
				{FRAME_SIZES.map(size => {
					const Icon = SCREEN_ICONS[size];
					const shown = screenOf(screenChoice(size, false));
					return (
						<MenuItem key={size} onClick={() => onAdd(size)}>
							<Icon />
							<span className="flex-1">{SCREEN_LABELS[size]}</span>
							{shown && (
								<span className="pl-4 font-mono text-xs text-muted-foreground">
									{shown.width}×{shown.height}
								</span>
							)}
						</MenuItem>
					);
				})}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/**
 * One frame of the Canvas: its page of the app at `origin` in a `<webview>` at the frame's screen size, which the
 * surface's zoom scales, under a label that drags it. While `picking`, a click in it selects an element for `canvas`.
 */
function CanvasFrameView({ frame, canvas, origin, host, ports, picking, accent, zoom, selected, onEscape }: {
	frame: CanvasFrame;
	canvas: Canvas;
	origin: string;
	host: string;
	ports: BrowserPorts;
	picking: boolean;
	accent: string;
	zoom: number;
	selected: boolean;
	onEscape: () => void;
}) {
	const { choice, width, height } = frameScreen(frame);
	const [initial] = useState(() => origin + frame.path);
	// The page it shows, read again as it navigates, which a new page's overrides and outline need before React renders.
	const [page, setPage] = useState(frame.path);
	const pageRef = useRef(page);
	const webview = useWebview({
		initial,
		screen: choice,
		ports,
		onSelection: () => {},
		onPickKey: () => {},
		onEscape,
		onNavigate: url => {
			const next = pageOf(url);
			pageRef.current = next;
			setPage(next);
			canvas.updateFrame(frame.id, { path: next });
		},
		onCanvasPick: element => canvas.pick(frame.id, element),
		// A new page, or the same one reloaded, starts bare: it gets its overrides, the selection read again, picking, and the selection's outline.
		onDocument: () => {
			attach.current(frame.id, { guest: webview.canvas, page: pageRef.current, capture: webview.capture });
			webview.canvas.pick(picking, accent);
			if (canvas.selection?.page === pageRef.current) webview.canvas.select(canvas.selection.element.target.selector);
		},
	});

	// The Canvas reaches the page through it, which renders the page's overrides; a picture needs the page ready, so it wires again then.
	const attach = useRef(canvas.attach);
	attach.current = canvas.attach;
	useEffect(() => {
		attach.current(frame.id, { guest: webview.canvas, page, capture: webview.capture });
	}, [frame.id, page, webview.ready]);
	useEffect(() => () => attach.current(frame.id, null), [frame.id]);

	useEffect(() => {
		if (webview.ready) webview.canvas.pick(picking, accent);
	}, [webview.ready, picking, accent]);

	// Dragging the label moves the frame, drawn at its offset until the drag ends, when the Canvas keeps it.
	const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
	const dragFrom = useRef<{ x: number; y: number } | null>(null);
	const dragHandlers = {
		onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => {
			if (event.button !== 0) return;
			event.currentTarget.setPointerCapture(event.pointerId);
			dragFrom.current = { x: event.clientX, y: event.clientY };
		},
		onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => {
			const from = dragFrom.current;
			if (from) setDrag({ x: (event.clientX - from.x) / zoom, y: (event.clientY - from.y) / zoom });
		},
		onPointerUp: () => {
			if (drag) canvas.moveFrame(frame.id, frame.x + drag.x, frame.y + drag.y);
			dragFrom.current = null;
			setDrag(null);
		},
		onPointerCancel: () => {
			dragFrom.current = null;
			setDrag(null);
		},
	};

	return (
		<div data-canvas-frame className="absolute" style={{ left: frame.x + (drag?.x ?? 0), top: frame.y + (drag?.y ?? 0), width, height }}>
			{/* The label keeps its screen size at any zoom: it spans the frame's zoomed width, then scales back. */}
			<div
				className={cn(
					"group/label absolute bottom-full left-0 flex origin-bottom-left cursor-grab items-center gap-1.5 pb-1 text-xs text-muted-foreground select-none",
					selected && "text-primary",
					drag && "cursor-grabbing",
				)}
				style={{ width: width * zoom, height: LABEL_HEIGHT, transform: `scale(${1 / zoom})` }}
				{...dragHandlers}
			>
				<span className="shrink-0">
					{SCREEN_LABELS[frameSize(frame)]} · {width}×{height}
				</span>
				<span className="min-w-0 flex-1 truncate" title={host + page}>
					{host + page}
				</span>
				<Tooltip content="Remove frame" side="bottom">
					<Button
						{...activityControl("canvas.remove-frame")}
						variant="ghost"
						size="icon-xs"
						aria-label="Remove frame"
						className="opacity-0 group-hover/label:opacity-100 focus-visible:opacity-100"
						onPointerDown={event => event.stopPropagation()}
						onClick={() => canvas.dropFrame(frame.id)}
					>
						<IconCrossSmall />
					</Button>
				</Tooltip>
			</div>
			{/* White whatever the theme, as a browser draws a page that sets no background. */}
			<div className="relative size-full overflow-hidden bg-white ring-1 ring-border">
				{webview.src !== null && (
					<webview
						ref={webview.ref}
						src={webview.src}
						partition={PREVIEW_PARTITION}
						// Without it the guest drops every `window.open` and `target="_blank"` link; with it the shell opens them in the browser.
						// React writes no attribute for `true` on a name it does not know, and Electron reads only the attribute's presence.
						allowpopups={"" as unknown as boolean}
						// It keeps the screen size's CSS size, so the app lays out as on the device; the surface's zoom scales it.
						className="absolute top-0 left-0 flex"
						style={{ width, height }}
					/>
				)}
				{webview.problem && (
					<p role="status" className="absolute inset-x-0 top-0 bg-background px-3 py-1.5 text-xs text-destructive">
						{webview.problem}
					</p>
				)}
			</div>
		</div>
	);
}
