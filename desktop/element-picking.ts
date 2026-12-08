/**
 * Element picking over a page, apart from how the page finds and names its elements: outlines in a closed shadow root
 * no style of the page reaches and no pointer hits, the picking mode that outlines the element under the pointer and
 * keeps the pointer events from the page, and the selector that finds a picked element again. The Browser's Select and
 * Canvas run it through react-grab (`preview-overlay.ts`), a **Studio** take's page through the DOM (`web/take-guest.ts`).
 */
/// <reference lib="dom" />

/** Where an element shows in its window, in CSS pixels. */
export interface ElementBox {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** How a page finds the element under a point, where an element shows, and what an outline's label names it. */
export interface ElementReader {
	elementAt(x: number, y: number): Element | null;
	bounds(element: Element): ElementBox;
	label(element: Element): string;
}

/**
 * A picking mode: while on, the element under the pointer shows outlined and a left press hands it to `onPick`, which
 * the page never sees. The keyboard picks too: Tab and Shift+Tab outline the next and previous element the page shows,
 * in document order, and Enter hands the outlined one to `onPick`.
 */
export interface Picking {
	set(on: boolean): void;
	readonly on: boolean;
	/** Hides the hover outline until the pointer moves again. */
	hideHover(): void;
}

/** What one page draws over itself to pick elements. */
export interface ElementOverlay {
	/** Takes the outlines' color and puts the outlines on the page, which may run before the parser made `<html>`. */
	showOverlay(color: string): void;
	/** An outline with its label, the name of what it outlines. */
	outline(): HTMLDivElement;
	/** Draws `box` over `element`, filled at `fill` percent, and returns where it shows. */
	place(box: HTMLDivElement, element: Element, fill: number): ElementBox;
	picking(cursor: string, onPick: (target: Element, event: PointerEvent | KeyboardEvent) => void): Picking;
}

/** The tag with its id and first two classes, as T3 Code labels an element outside React. */
export function tagLabel(element: Element): string {
	const id = element.id ? `#${element.id}` : "";
	const classes = typeof element.className === "string" ? element.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(name => `.${name}`).join("") : "";
	return `${element.tagName.toLowerCase()}${id}${classes}`;
}

/**
 * A selector that finds `element` again after React renders it anew: `:nth-child` steps from the nearest ancestor with
 * an id no other element has, else from `<html>`.
 */
export function selectorOf(element: Element): string {
	const document = element.ownerDocument;
	const steps: string[] = [];
	for (let node: Element | null = element; node; node = node.parentElement) {
		if (node.id && document.querySelectorAll(`#${CSS.escape(node.id)}`).length === 1) {
			steps.unshift(`#${CSS.escape(node.id)}`);
			break;
		}
		const parent = node.parentElement;
		const tag = node.tagName.toLowerCase();
		steps.unshift(parent ? `${tag}:nth-child(${Array.prototype.indexOf.call(parent.children, node) + 1})` : tag);
	}
	return steps.join(" > ");
}

/** The height the label above an outline takes, in CSS pixels; an element closer to the top gets it inside instead. */
const LABEL_HEIGHT = 20;

/** Keeps `event` from the page, so a click picks a button without pressing it. */
function swallow(event: Event): void {
	event.preventDefault();
	event.stopImmediatePropagation();
}

/** The events picking keeps from the page, besides the `pointerdown` that picks. */
const SWALLOWED = ["pointerup", "mousedown", "mouseup", "click", "dblclick", "auxclick", "contextmenu"];

export function elementOverlay(reader: ElementReader): ElementOverlay {
	const host = document.createElement("div");
	host.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483647";
	const root = host.attachShadow({ mode: "closed" });
	/** The outlines' color, the dashboard's accent, which the last `showOverlay` passed. */
	let color = "#2563eb";

	const outline = (): HTMLDivElement => {
		const box = document.createElement("div");
		box.style.cssText = "position:fixed;box-sizing:border-box;border-radius:2px;display:none";
		const label = document.createElement("span");
		label.style.cssText = `position:absolute;left:-2px;height:${LABEL_HEIGHT}px;padding:0 6px;border-radius:4px;color:#fff;font:500 11px/${LABEL_HEIGHT}px system-ui,sans-serif;white-space:nowrap`;
		box.append(label);
		root.append(box);
		return box;
	};

	const place = (box: HTMLDivElement, element: Element, fill: number): ElementBox => {
		const { x: left, y: top, width, height } = reader.bounds(element);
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
		label.textContent = reader.label(element);
		label.style.background = color;
		label.style.top = top < LABEL_HEIGHT + 2 ? "0" : `${-LABEL_HEIGHT - 4}px`;
		return { x: left, y: top, width, height };
	};

	const picking = (cursor: string, onPick: (target: Element, event: PointerEvent | KeyboardEvent) => void): Picking => {
		const hover = outline();
		let on = false;
		/** The element Tab last outlined, where the next Tab goes on from and Enter picks; a pointer move forgets it. */
		let keyed: Element | null = null;
		const hideHover = (): void => {
			hover.style.display = "none";
		};
		const onPointerMove = (event: PointerEvent): void => {
			keyed = null;
			const target = reader.elementAt(event.clientX, event.clientY);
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
				// The page's own focus ring would show a second element as if it were the one Enter picks.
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
			const target = reader.elementAt(event.clientX, event.clientY);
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
	};

	return {
		showOverlay(next) {
			color = next;
			if (!host.isConnected) document.documentElement.append(host);
		},
		outline,
		place,
		picking,
	};
}
