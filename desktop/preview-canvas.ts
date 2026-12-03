/**
 * The Canvas in the page a Canvas frame's webview shows, bundled with `preview-pick.ts`: a click picks an element and
 * outlines it, and the edits the dashboard sends show over the app, styles through a stylesheet of its own and text by
 * changing the text React wrote, kept as React writes it again. The dashboard owns the edits; this only shows the
 * whole set it last sent, and reads what the app renders with all of them off.
 */
/// <reference lib="dom" />
import {
	CANVAS_PROPERTY_NAMES,
	type CanvasOverride,
	type CanvasProperty,
	type CanvasTarget,
	type InspectedElement,
	PREVIEW_CANVAS_CHANNEL,
	PREVIEW_CANVAS_GLOBAL,
	PREVIEW_CANVAS_PICKING,
	type PreviewCanvas,
} from "../src/shared/canvas";
import { componentName, elementContext, outline, picking, place, showOverlay } from "./preview-overlay";

const chosen = outline();
let selection: string | null = null;
let overrides: readonly CanvasOverride[] = [];

// A constructed sheet the app's own `<style>` changes never drop, which `disabled` turns off in one step.
const sheet = new CSSStyleSheet();
/** Each text node a text override changed, with what the app last wrote in it. */
const texts = new Map<Text, string>();

/** The element `selector` finds in the page, or `null`, also for a selector the page cannot parse. */
function find(selector: string): Element | null {
	try {
		return document.querySelector(selector);
	} catch {
		return null;
	}
}

/**
 * A selector that finds `element` again after React renders it anew: `:nth-child` steps from the nearest ancestor with
 * an id no other element has, else from `<html>`.
 */
function selectorOf(element: Element): string {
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

/** The text node `element` holds alone, the only text the Canvas edits. */
function textNodeOf(element: Element): Text | null {
	const only = element.childNodes.length === 1 ? element.firstChild : null;
	return only instanceof Text ? only : null;
}

// Each text write it sees is the app's, since the observer is off while the Canvas writes: that is what the source renders now.
const observer = new MutationObserver(records => {
	for (const { type, target } of records) if (type === "characterData" && target instanceof Text && texts.has(target)) texts.set(target, target.nodeValue ?? "");
	writeTexts();
});

/** Writes each text override over the app's text, keeping what the app wrote last, and gives back the text of nodes no override changes any more. */
function writeTexts(): void {
	observer.disconnect();
	const wanted = new Map<Text, string>();
	for (const override of overrides) {
		if (override.kind !== "text") continue;
		const element = find(override.selector);
		const node = element && textNodeOf(element);
		if (node) wanted.set(node, override.text);
	}
	for (const [node, underlying] of texts) {
		if (wanted.has(node)) continue;
		if (node.isConnected) node.nodeValue = underlying;
		texts.delete(node);
	}
	for (const [node, text] of wanted) {
		if (!texts.has(node)) texts.set(node, node.nodeValue ?? "");
		if (node.nodeValue !== text) node.nodeValue = text;
	}
	if (overrides.some(override => override.kind === "text")) observer.observe(document, { subtree: true, childList: true, characterData: true });
}

/** Writes the style overrides as the sheet's rules, one per element, each value `!important` so the app's own rules give way. */
function writeStyles(): void {
	const rules = new Map<string, Map<CanvasProperty, string>>();
	for (const override of overrides) {
		if (override.kind !== "style") continue;
		const rule = rules.get(override.selector) ?? new Map<CanvasProperty, string>();
		rule.set(override.property, override.value);
		rules.set(override.selector, rule);
	}
	while (sheet.cssRules.length > 0) sheet.deleteRule(0);
	for (const [selector, values] of rules) {
		try {
			const index = sheet.insertRule(`${selector} {}`, sheet.cssRules.length);
			const rule = sheet.cssRules[index] as CSSStyleRule;
			// Through CSSOM, a value the dashboard sent never closes the rule or adds another; one CSS does not take is dropped.
			for (const [property, value] of values) rule.style.setProperty(property, value, "important");
		} catch {
			// A selector the page cannot parse shows nothing.
		}
	}
	if (!document.adoptedStyleSheets.includes(sheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
}

/** Runs `read` with every override off, as the source renders the page, and shows them again before the page paints. */
function unmasked<T>(read: () => T): T {
	observer.disconnect();
	sheet.disabled = true;
	for (const [node, underlying] of texts) node.nodeValue = underlying;
	try {
		return read();
	} finally {
		sheet.disabled = false;
		writeTexts();
	}
}

/** Each of the Canvas's properties of `element`, computed, with lengths to a tenth of a pixel rather than layout fractions such as `231.602px`. */
function computedOf(element: Element): Partial<Record<CanvasProperty, string>> {
	const style = getComputedStyle(element);
	const round = (length: string): string => String(Math.round(Number(length) * 10) / 10);
	return Object.fromEntries(CANVAS_PROPERTY_NAMES.map(property => [property, style.getPropertyValue(property).replace(/-?\d+\.\d+(?=px)/g, round)]));
}

/** The React component and the source file of `element`, through react-grab, or none once it took too long. */
async function sourceOf(element: Element): Promise<Pick<CanvasTarget, "component" | "source">> {
	const context = await elementContext(element);
	const component = context?.componentName ?? componentName(element);
	if (!context?.filePath || context.lineNumber === null) return { component, source: null };
	return { component, source: { file: context.filePath, line: context.lineNumber, column: context.columnNumber } };
}

async function inspect(selector: string): Promise<InspectedElement | null> {
	const element = find(selector);
	if (!element) return null;
	const { computed, text } = unmasked(() => ({ computed: computedOf(element), text: textNodeOf(element)?.nodeValue ?? null }));
	const target: CanvasTarget = { selector, tag: element.tagName.toLowerCase(), ...(await sourceOf(element)) };
	return { target, text, computed };
}

// The chosen outline follows its element as the app or an override resizes it.
let watched: Element | null = null;
const resized = new ResizeObserver(() => placeSoon());

function placeChosen(): void {
	const element = selection === null ? null : find(selection);
	if (element !== watched) {
		resized.disconnect();
		if (element) resized.observe(element);
		watched = element;
	}
	if (element) place(chosen, element, 0);
	else chosen.style.display = "none";
}

let frame = 0;
function placeSoon(): void {
	if (frame === 0) frame = requestAnimationFrame(() => ((frame = 0), placeChosen()));
}

// Only an element of this document has a selector the dashboard can send back.
const pick = picking("default", target => {
	if (target.ownerDocument !== document) return;
	selection = selectorOf(target);
	pick.hideHover();
	placeChosen();
	void inspect(selection).then(element => {
		if (element) window.postMessage({ [PREVIEW_CANVAS_CHANNEL]: { kind: "picked", element } }, "*");
	});
});

/** What the page renders now for the property `override` changes, or `null` when its element is gone. */
function styleOf(override: Extract<CanvasOverride, { kind: "style" }>): string | null {
	const element = find(override.selector);
	return element && getComputedStyle(element).getPropertyValue(override.property);
}

/** The text the app wrote in the element `selector` finds, under any text override. */
function sourceText(selector: string): string | null {
	const element = find(selector);
	const node = element && textNodeOf(element);
	return node ? (texts.get(node) ?? node.nodeValue) : null;
}

const canvas: PreviewCanvas = {
	pick(on, outlineColor) {
		showOverlay(outlineColor);
		pick.set(on);
		window.postMessage({ [PREVIEW_CANVAS_PICKING]: on }, "*");
		placeChosen();
	},
	select(selector) {
		selection = selector;
		placeChosen();
	},
	render(next) {
		overrides = next;
		writeStyles();
		writeTexts();
		// The hover outline shows the element as it was; the next pointer move draws it again.
		pick.hideHover();
		placeSoon();
	},
	inspect,
	settle(checked) {
		const styles = checked.filter(override => override.kind === "style");
		const shown = styles.map(styleOf);
		const source = unmasked(() => styles.map(styleOf));
		const met = new Set(styles.filter((_, index) => shown[index] !== null && shown[index] === source[index]).map(({ id }) => id));
		for (const override of checked) if (override.kind === "text" && sourceText(override.selector)?.trim() === override.text.trim()) met.add(override.id);
		return [...met];
	},
};

Object.defineProperty(window, PREVIEW_CANVAS_GLOBAL, { value: Object.freeze(canvas) });
addEventListener("scroll", placeSoon, { capture: true, passive: true });
addEventListener("resize", placeSoon, { passive: true });
