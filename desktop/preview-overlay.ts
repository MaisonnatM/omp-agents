/**
 * What the Browser's Select and its Canvas draw over the page the webview shows: outlines labeled with the element's
 * React component, in a closed shadow root no style of the app reaches and no pointer hits, and the picking mode that
 * outlines the element under the pointer and keeps the pointer events from the app.
 */
/// <reference lib="dom" />
import { getDisplayName, getFiberFromHostInstance, isCompositeFiber, traverseFiber } from "bippy/core";
import { getElementAtPoint, getElementBounds, getElementContext, type ReactGrabElementContext } from "react-grab/primitives";
import type { PreviewElementBox } from "../src/shared/desktop-bridge";

const host = document.createElement("div");
host.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483647";
const root = host.attachShadow({ mode: "closed" });

/** The outlines' color, the dashboard's accent, which the last `select` or `pick` passed. */
let color = "#2563eb";

/** Takes the outlines' color and puts the outlines on the page, which the preload runs before the parser made `<html>`. */
export function showOverlay(outlineColor: string): void {
	color = outlineColor;
	if (!host.isConnected) document.documentElement.append(host);
}

/** The height the label above an outline takes, in CSS pixels; an element closer to the top gets it inside instead. */
const LABEL_HEIGHT = 20;

/** An outline with its label, the name of what it outlines. */
export function outline(): HTMLDivElement {
	const box = document.createElement("div");
	box.style.cssText = "position:fixed;box-sizing:border-box;border-radius:2px;display:none";
	const label = document.createElement("span");
	label.style.cssText = `position:absolute;left:-2px;height:${LABEL_HEIGHT}px;padding:0 6px;border-radius:4px;color:#fff;font:500 11px/${LABEL_HEIGHT}px system-ui,sans-serif;white-space:nowrap`;
	box.append(label);
	root.append(box);
	return box;
}

/** The name of the nearest React component that renders `element` and has one, through bippy, which react-grab reads fibers with, or `null` outside React. */
export function componentName(element: Element): string | null {
	const fiber = traverseFiber(getFiberFromHostInstance(element), node => isCompositeFiber(node) && getDisplayName(node.type) !== null, true);
	return fiber && getDisplayName(fiber.type);
}

/** What an outline's label reads: the React component, else the tag with its id and first two classes, as T3 Code labels it. */
function labelOf(element: Element): string {
	const name = componentName(element);
	if (name) return name;
	const id = element.id ? `#${element.id}` : "";
	const classes = typeof element.className === "string" ? element.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(name => `.${name}`).join("") : "";
	return `${element.tagName.toLowerCase()}${id}${classes}`;
}

/** Draws `box` over `element`, filled at `fill` percent, and returns where it shows in the top window, inside a same-origin iframe too. */
export function place(box: HTMLDivElement, element: Element, fill: number): Omit<PreviewElementBox, "id"> {
	const { x: left, y: top, width, height } = getElementBounds(element);
	Object.assign(box.style, {
		display: "block",
		left: `${left}px`,
		top: `${top}px`,
		width: `${width}px`,
		height: `${height}px`,
		border: `2px solid ${color}`,
		background: `color-mix(in srgb, ${color} ${fill}%, transparent)`,
	});
	const label = box.firstElementChild as HTMLSpanElement;
	label.textContent = labelOf(element);
	label.style.background = color;
	label.style.top = top < LABEL_HEIGHT + 2 ? "0" : `${-LABEL_HEIGHT - 4}px`;
	return { x: left, y: top, width, height };
}

/** Keeps `event` from the app, so a click picks a button without pressing it. */
function swallow(event: Event): void {
	event.preventDefault();
	event.stopImmediatePropagation();
}

/** The events picking keeps from the app, besides the `pointerdown` that picks. */
const SWALLOWED = ["pointerup", "mousedown", "mouseup", "click", "dblclick", "auxclick", "contextmenu"];

/** How long `getElementContext` may take for one element before the caller goes without it, as in T3 Code. */
const CONTEXT_TIMEOUT_MS = 1500;

/** What react-grab knows of `element`, its component, source file and snippet, or `null` once it failed or took too long. */
export async function elementContext(element: Element): Promise<ReactGrabElementContext | null> {
	const timeout = Promise.withResolvers<null>();
	setTimeout(() => timeout.resolve(null), CONTEXT_TIMEOUT_MS);
	return Promise.race([getElementContext(element).catch(() => null), timeout.promise]);
}

/**
 * A picking mode: while on, the element under the pointer shows outlined and a left press hands it to `onPick`, which
 * the app never sees. The keyboard picks too: Tab and Shift+Tab outline the next and previous element the page shows,
 * in document order, and Enter hands the outlined one to `onPick`.
 */
export interface Picking {
	set(on: boolean): void;
	readonly on: boolean;
	/** Hides the hover outline until the pointer moves again. */
	hideHover(): void;
}

export function picking(cursor: string, onPick: (target: Element, event: PointerEvent | KeyboardEvent) => void): Picking {
	const hover = outline();
	let on = false;
	/** The element Tab last outlined, where the next Tab goes on from and Enter picks; a pointer move forgets it. */
	let keyed: Element | null = null;
	const hideHover = (): void => {
		hover.style.display = "none";
	};
	const onPointerMove = (event: PointerEvent): void => {
		keyed = null;
		const target = getElementAtPoint(event.clientX, event.clientY);
		if (target) place(hover, target, 6);
		else hideHover();
	};
	const onKeyDown = (event: KeyboardEvent): void => {
		if (event.altKey || event.ctrlKey || event.metaKey) return;
		if (event.key === "Enter") {
			if (!keyed?.isConnected) return;
			swallow(event);
			onPick(keyed, event);
		} else if (event.key === "Tab") {
			swallow(event);
			// The app's own focus ring would show a second element as if it were the one Enter picks.
			if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
			const shown = [...(document.body?.querySelectorAll("*") ?? [])].filter(element => element.getClientRects().length > 0);
			const index = keyed ? shown.indexOf(keyed) : -1;
			keyed = shown.at(index === -1 ? (event.shiftKey ? -1 : 0) : (index + (event.shiftKey ? -1 : 1)) % shown.length) ?? null;
			if (!keyed) return;
			keyed.scrollIntoView({ block: "nearest", inline: "nearest" });
			place(hover, keyed, 6);
		}
	};
	const onPointerDown = (event: PointerEvent): void => {
		if (event.button !== 0) return;
		swallow(event);
		const target = getElementAtPoint(event.clientX, event.clientY);
		if (target) onPick(target, event);
	};
	return {
		get on() {
			return on;
		},
		set(next) {
			if (next === on) return;
			on = next;
			const change = on ? addEventListener : removeEventListener;
			change("pointermove", onPointerMove as EventListener, true);
			change("pointerdown", onPointerDown as EventListener, true);
			change("keydown", onKeyDown as EventListener, true);
			for (const name of SWALLOWED) change(name, swallow, true);
			document.documentElement[on ? "addEventListener" : "removeEventListener"]("pointerleave", hideHover);
			document.documentElement.style.cursor = on ? cursor : "";
			if (!on) hideHover();
		},
		hideHover,
	};
}
