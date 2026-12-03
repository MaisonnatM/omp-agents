/**
 * Runs in the main world of the page the Browser's webview shows, bundled to a script that `preview-preload.ts` runs
 * there: the Browser's Select, as T3 Code draws it. The pointer outlines the element under it, a click selects that
 * element, Shift+click adds to the selection, and a click on a selected element drops it. Only `resolve` reads what the
 * elements are, through react-grab's `getElementContext`, which finds their React components and source files. It
 * brings the Canvas's half, `preview-canvas.ts`, into the same script.
 */
/// <reference lib="dom" />
import {
	PREVIEW_PICKER_GLOBAL,
	PREVIEW_SELECTION_CHANNEL,
	type PreviewElement,
	type PreviewElementBox,
	type PreviewPicker,
	type PreviewSelection,
} from "../src/shared/desktop-bridge";
import { elementContext, outline, picking, place, showOverlay } from "./preview-overlay";
import "./preview-canvas";

const HTML_MAX_CHARS = 500;

let nextId = 1;
const selected = new Map<Element, { id: number; outline: HTMLDivElement }>();
const pick = picking("crosshair", (target, event) => toggle(target, event.shiftKey));

/** Places every outline again and tells the page where the selected elements show. */
function report(): void {
	const boxes: PreviewElementBox[] = [];
	for (const [element, { id, outline: box }] of selected) {
		if (element.isConnected) boxes.push({ id, ...place(box, element, 10) });
		else {
			box.remove();
			selected.delete(element);
		}
	}
	const selection: PreviewSelection = { selecting: pick.on, boxes };
	window.postMessage({ [PREVIEW_SELECTION_CHANNEL]: selection }, "*");
}

let frame = 0;
const reportSoon = (): void => {
	if (frame === 0) frame = requestAnimationFrame(() => ((frame = 0), report()));
};

function remove(element: Element): void {
	selected.get(element)?.outline.remove();
	selected.delete(element);
}

function toggle(element: Element, additive: boolean): void {
	if (selected.has(element)) remove(element);
	else {
		if (!additive) for (const other of Array.from(selected.keys())) remove(other);
		selected.set(element, { id: nextId++, outline: outline() });
	}
	report();
}

async function describe(id: number, element: Element): Promise<PreviewElement> {
	const fallback = { id, name: element.tagName.toLowerCase(), snippet: element.outerHTML.slice(0, HTML_MAX_CHARS) };
	const context = await elementContext(element);
	return context ? { id, name: context.componentName ?? fallback.name, snippet: context.snippet } : fallback;
}

const picker: PreviewPicker = {
	select(on, outlineColor) {
		showOverlay(outlineColor);
		pick.set(on);
		report();
	},
	deselect(id) {
		for (const [element, entry] of selected) if (entry.id === id) remove(element);
		report();
	},
	clear() {
		for (const element of Array.from(selected.keys())) remove(element);
		pick.set(false);
		report();
	},
	resolve() {
		pick.hideHover();
		return Promise.all(Array.from(selected, ([element, { id }]) => describe(id, element)));
	},
};

Object.defineProperty(window, PREVIEW_PICKER_GLOBAL, { value: Object.freeze(picker) });
addEventListener("scroll", reportSoon, { capture: true, passive: true });
addEventListener("resize", reportSoon, { passive: true });
