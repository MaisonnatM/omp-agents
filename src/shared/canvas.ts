/**
 * What the Browser's **Canvas** and the page its frames show say to each other: the styles and text it edits, how it
 * names an element, and the guest API `desktop/preview-canvas.ts` puts on the page beside the picker's. Everything a
 * guest answers is the app's to forge, so the page parses it with the guards here before it uses it.
 */
import { arrayOf, fields, type Guard, isNumber, isString, nullable, oneOf, recordOf, tagged } from "../json";

/** Where the guest API lives on the page's `window`. */
export const PREVIEW_CANVAS_GLOBAL = "__OMP_CANVAS__";
/** The channel a guest posts {@link CanvasGuestEvent}s on, through `window.postMessage`, then the preload's `sendToHost`. */
export const PREVIEW_CANVAS_CHANNEL = "omp-agents:preview-canvas";
/**
 * The key a Canvas guest posts whether its Select is on under, through `window.postMessage`, so the preload hands the
 * Canvas's tool keys pressed in the page meanwhile to the dashboard, as picking keeps them from the app.
 */
export const PREVIEW_CANVAS_PICKING = "omp-agents:preview-canvas-picking";

/** How the inspector edits a property: one of its values, a length, or a color. */
export type CanvasControl = { kind: "choice"; values: readonly string[] } | { kind: "length" } | { kind: "color" };

/** The inspector's sections, in order. */
export const CANVAS_GROUPS = ["Layout", "Spacing", "Size", "Fill", "Border", "Text"] as const;
export type CanvasGroup = (typeof CANVAS_GROUPS)[number];

const length: CanvasControl = { kind: "length" };
const color: CanvasControl = { kind: "color" };
const choice = (...values: string[]): CanvasControl => ({ kind: "choice", values });

/** A box that lays out its children as items: a flex or a grid container. */
export type CanvasContainer = "flex" | "grid";
const FLEX: readonly CanvasContainer[] = ["flex"];
const FLEX_OR_GRID: readonly CanvasContainer[] = ["flex", "grid"];

/**
 * The CSS properties the Canvas edits, the one list the guest reads, its override rules, the inspector's rows, and the
 * message to the session derive from. Adding a property is one line here. `name` is what a property is called outside
 * its inspector section, where `label` alone would be ambiguous; `containers` are the boxes it acts in, so the inspector
 * shows it only for an element whose `display` makes one.
 */
export const CANVAS_PROPERTIES = {
	display: { group: "Layout", label: "Display", control: choice("block", "flex", "inline-flex", "grid", "inline", "inline-block", "none") },
	"flex-direction": { group: "Layout", label: "Direction", control: choice("row", "column", "row-reverse", "column-reverse"), containers: FLEX },
	"align-items": { group: "Layout", label: "Align", control: choice("stretch", "flex-start", "center", "flex-end", "baseline"), containers: FLEX_OR_GRID },
	"justify-content": {
		group: "Layout",
		label: "Justify",
		control: choice("normal", "flex-start", "center", "flex-end", "space-between", "space-around", "space-evenly"),
		containers: FLEX_OR_GRID,
	},
	gap: { group: "Layout", label: "Gap", control: length, containers: FLEX_OR_GRID },
	"padding-top": { group: "Spacing", label: "Padding top", control: length },
	"padding-right": { group: "Spacing", label: "Padding right", control: length },
	"padding-bottom": { group: "Spacing", label: "Padding bottom", control: length },
	"padding-left": { group: "Spacing", label: "Padding left", control: length },
	"margin-top": { group: "Spacing", label: "Margin top", control: length },
	"margin-right": { group: "Spacing", label: "Margin right", control: length },
	"margin-bottom": { group: "Spacing", label: "Margin bottom", control: length },
	"margin-left": { group: "Spacing", label: "Margin left", control: length },
	width: { group: "Size", label: "Width", control: length },
	height: { group: "Size", label: "Height", control: length },
	"background-color": { group: "Fill", label: "Background", control: color },
	"border-width": { group: "Border", label: "Width", name: "Border width", control: length },
	"border-style": { group: "Border", label: "Style", control: choice("none", "solid", "dashed", "dotted") },
	"border-color": { group: "Border", label: "Color", name: "Border color", control: color },
	"border-radius": { group: "Border", label: "Radius", control: length },
	color: { group: "Text", label: "Color", name: "Text color", control: color },
	"font-size": { group: "Text", label: "Text size", control: length },
	"font-weight": { group: "Text", label: "Weight", control: choice("300", "400", "500", "600", "700", "800") },
	"line-height": { group: "Text", label: "Line height", control: length },
	"letter-spacing": { group: "Text", label: "Letter spacing", control: length },
	"text-align": { group: "Text", label: "Align", name: "Text align", control: choice("start", "center", "end", "justify") },
} as const satisfies Record<string, { group: CanvasGroup; label: string; name?: string; control: CanvasControl; containers?: readonly CanvasContainer[] }>;

export type CanvasProperty = keyof typeof CANVAS_PROPERTIES;
export const CANVAS_PROPERTY_NAMES = Object.keys(CANVAS_PROPERTIES) as CanvasProperty[];

/** What `property` is called on its own, in the changes list and as its fields' accessible name. */
export function propertyName(property: CanvasProperty): string {
	const entry: { label: string; name?: string } = CANVAS_PROPERTIES[property];
	return entry.name ?? entry.label;
}
export const isCanvasProperty: Guard<CanvasProperty> = oneOf(CANVAS_PROPERTY_NAMES);

/** What an edit changes: one of {@link CANVAS_PROPERTIES}, or the text of an element that holds only text. */
export type CanvasField = CanvasProperty | "text";
export const isCanvasField: Guard<CanvasField> = (value): value is CanvasField => value === "text" || isCanvasProperty(value);

/** Where the JSX that renders an element is, as React reports it: what the agent opens, never how the Canvas finds the element. */
export interface SourceSite {
	file: string;
	line: number;
	column: number | null;
}

/**
 * An element of a page, as the Canvas names it. `selector`, a path of `:nth-child` steps from the nearest ancestor with
 * an id, finds it again after React renders it anew or hot reload swaps another file; the component and the source say
 * what it is to the user and the agent.
 */
export interface CanvasTarget {
	selector: string;
	/** Its tag, lowercase, such as `div`. */
	tag: string;
	/** The nearest React component that renders it and has a name, or `null` outside React. */
	component: string | null;
	source: SourceSite | null;
}

/** What a frame's page shows on top of the app: a CSS value or a text, on the element `selector` finds. Each takes the whole set. */
export type CanvasOverride = { kind: "style"; id: string; selector: string; property: CanvasProperty; value: string } | { kind: "text"; id: string; selector: string; text: string };

/** An element as the inspector shows it, read in the guest with every Canvas override off, so it shows what the source renders. */
export interface InspectedElement {
	target: CanvasTarget;
	/** Its text when it holds text alone, the only text the Canvas edits, else `null`. */
	text: string | null;
	/** Each of {@link CANVAS_PROPERTIES}, computed. */
	computed: Partial<Record<CanvasProperty, string>>;
}

/** The guest API on `window.__OMP_CANVAS__`, a frozen object; calling any method again with the same arguments changes nothing. */
export interface PreviewCanvas {
	/** Turns picking on or off: a click picks the element under the pointer without pressing it, and posts `picked`; the outlines take `color`. */
	pick(on: boolean, color: string): void;
	/** Outlines the element `selector` finds, the selection, or none. */
	select(selector: string | null): void;
	/** Shows `overrides`, replacing all it showed, and keeps them as React renders and hot reload swaps code. */
	render(overrides: readonly CanvasOverride[]): void;
	/** The element `selector` finds, or `null` when none does. */
	inspect(selector: string): Promise<InspectedElement | null>;
	/** The ids of `overrides` the page already renders with every Canvas override off: those the source now does itself. */
	settle(overrides: readonly CanvasOverride[]): string[];
}

/** What a guest posts: the element a click picked. */
export type CanvasGuestEvent = { kind: "picked"; element: InspectedElement };

const isSourceSite: Guard<SourceSite> = fields<SourceSite>({ file: isString, line: isNumber, column: nullable(isNumber) });
export const isCanvasTarget: Guard<CanvasTarget> = fields<CanvasTarget>({ selector: isString, tag: isString, component: nullable(isString), source: nullable(isSourceSite) });
const isComputed: Guard<Partial<Record<CanvasProperty, string>>> = (value): value is Partial<Record<CanvasProperty, string>> =>
	recordOf(isString)(value) && Object.keys(value).every(key => isCanvasProperty(key));
export const isInspectedElement: Guard<InspectedElement> = fields<InspectedElement>({ target: isCanvasTarget, text: nullable(isString), computed: isComputed });
export const isCanvasGuestEvent: Guard<CanvasGuestEvent> = tagged<CanvasGuestEvent, "kind">("kind", { picked: { element: isInspectedElement } });
export const isOverrideIds: Guard<string[]> = arrayOf(isString);
