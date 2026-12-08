/**
 * A **Studio**'s **Style guide**, `style.md`: what the Browser learns of the app's look with no agent turn, from the
 * computed styles of each page captured and from the CSS of each take kept, merged so the user's own edits stay.
 */
import { isObject } from "../json";

/** What a style guide lists, in the order its sections show. */
export const STYLE_CATEGORIES = [
	{ key: "colors", title: "Colors", limit: 12 },
	{ key: "radii", title: "Corner radius", limit: 6 },
	{ key: "fonts", title: "Font families", limit: 4 },
	{ key: "sizes", title: "Font sizes", limit: 8 },
	{ key: "weights", title: "Font weights", limit: 4 },
	{ key: "icons", title: "Icons", limit: 3 },
] as const;

export type StyleCategory = (typeof STYLE_CATEGORIES)[number]["key"];

/** One value learned, such as `#2563eb`, with what it is used for or where it came from. */
export interface StyleEntry {
	value: string;
	note?: string;
}

/** What one page or take shows, most used first in each category. */
export type StyleSample = Record<StyleCategory, StyleEntry[]>;

/** Every value a Studio ever learned, by category, kept in `style.json` so a line the user deleted never comes back. */
export type StyleKnown = Record<StyleCategory, string[]>;

/** What the style routes answer: the guide's text, `null` before the Studio learned anything. */
export interface StudioStyleView {
	markdown: string | null;
}

/** The first lines of a new `style.md`. */
export const STYLE_INTRO = "# Style\n\nWhat the Studio learned from your app's pages and the takes you kept. Edit it freely: each capture and kept take only adds lines for values it has not seen before.\n";

/** The longest `style.md` the Style tab saves, in characters. */
export const STYLE_MAX_CHARS = 100_000;

const MAX_TEXT = 200;

export const emptySample = (): StyleSample => ({ colors: [], radii: [], fonts: [], sizes: [], weights: [], icons: [] });

export const emptyKnown = (): StyleKnown => ({ colors: [], radii: [], fonts: [], sizes: [], weights: [], icons: [] });

export const isEmptySample = (sample: StyleSample): boolean => STYLE_CATEGORIES.every(({ key }) => sample[key].length === 0);

const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "" && value.length <= MAX_TEXT && !value.includes("\n");

const isEntry = (value: unknown): value is StyleEntry => isObject(value) && isText(value.value) && (value.note === undefined || isText(value.note));

export const isStyleSample = (value: unknown): value is StyleSample =>
	isObject(value) && STYLE_CATEGORIES.every(({ key }) => Array.isArray(value[key]) && value[key].length <= 50 && value[key].every(isEntry));

/** `value` read as `style.json`: every category's list of strings, an unreadable one empty. */
export function knownOf(value: unknown): StyleKnown {
	const known = emptyKnown();
	if (!isObject(value)) return known;
	for (const { key } of STYLE_CATEGORIES) {
		const list = value[key];
		if (Array.isArray(list)) known[key] = list.filter(item => typeof item === "string");
	}
	return known;
}

const HEADING = /^#{1,2}\s/;

/**
 * `markdown` with each entry of `sample` never seen before added as a bullet after its category's section's last bullet, or
 * in a new section at the end when the user removed it; `null` markdown, a Studio with no guide yet, starts from
 * {@link STYLE_INTRO}. It never changes or removes a line, so every edit the user made stays.
 */
export function mergeStyle(markdown: string | null, known: StyleKnown, sample: StyleSample): { markdown: string; known: StyleKnown; added: number } {
	const lines = (markdown ?? STYLE_INTRO).replace(/\n+$/, "").split("\n");
	const next = emptyKnown();
	let added = 0;
	for (const { key, title } of STYLE_CATEGORIES) {
		const seen = new Set(known[key].map(value => value.toLowerCase()));
		const fresh = sample[key].filter(entry => {
			const id = entry.value.toLowerCase();
			if (seen.has(id)) return false;
			seen.add(id);
			return true;
		});
		next[key] = [...known[key], ...fresh.map(entry => entry.value)];
		if (fresh.length === 0) continue;
		added += fresh.length;
		const bullets = fresh.map(entry => `- ${entry.value}${entry.note ? ` (${entry.note})` : ""}`);
		const heading = `## ${title}`.toLowerCase();
		const at = lines.findIndex(line => line.trim().toLowerCase() === heading);
		if (at === -1) {
			if (lines.length > 0 && lines.some(line => line.trim() !== "")) lines.push("");
			lines.push(`## ${title}`, ...bullets);
			continue;
		}
		const after = lines.findIndex((line, index) => index > at && HEADING.test(line));
		const end = after === -1 ? lines.length : after;
		// After the section's last bullet, so the user's own prose under the list stays below it.
		let insert = at + 1;
		for (let index = at + 1; index < end; index++) if (/^\s*[-*]\s/.test(lines[index]!)) insert = index + 1;
		lines.splice(insert, 0, ...bullets);
	}
	const merged = lines.join("\n").replace(/^\n+/, "");
	return { markdown: merged === "" ? "" : `${merged}\n`, known: next, added };
}

const hex2 = (channel: number): string => Math.round(Math.min(255, Math.max(0, channel))).toString(16).padStart(2, "0");

/**
 * A CSS color as the guide lists it: `#rrggbb`, with `aa` when it is not opaque, for hex and `rgb()` colors, the
 * text squeezed and lowercased for other functions such as `oklch()`; `null` for a transparent one or no color.
 */
export function normalizeColor(css: string): string | null {
	const text = css.trim().toLowerCase();
	if (text === "" || text === "transparent" || text === "none" || text === "currentcolor" || text === "inherit") return null;
	const hex = /^#([0-9a-f]{3,8})$/.exec(text)?.[1];
	if (hex) {
		if (![3, 4, 6, 8].includes(hex.length)) return null;
		const full = hex.length <= 4 ? [...hex].map(digit => digit + digit).join("") : hex;
		const alpha = full.slice(6);
		if (alpha === "00") return null;
		return `#${alpha === "ff" ? full.slice(0, 6) : full}`;
	}
	const rgb = /^rgba?\(\s*([\d.]+%?)[\s,]+([\d.]+%?)[\s,]+([\d.]+%?)\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/.exec(text);
	if (rgb) {
		const channel = (part: string): number => (part.endsWith("%") ? (Number.parseFloat(part) * 255) / 100 : Number.parseFloat(part));
		const alphaText = rgb[4];
		const alpha = alphaText === undefined ? 1 : alphaText.endsWith("%") ? Number.parseFloat(alphaText) / 100 : Number.parseFloat(alphaText);
		if (alpha === 0) return null;
		const color = `#${hex2(channel(rgb[1]!))}${hex2(channel(rgb[2]!))}${hex2(channel(rgb[3]!))}`;
		return alpha >= 1 ? color : `${color}${hex2(alpha * 255)}`;
	}
	if (/^(?:hsla?|oklch|oklab|lab|lch|hwb|color)\(/.test(text)) {
		if (/\/\s*0(?:\.0*)?%?\s*\)$/.test(text)) return null;
		return text.replace(/\s+/g, " ").replace(/\(\s+/, "(").replace(/\s+\)/, ")");
	}
	return null;
}

/** A length as the guide lists it: whole `px`, `rem` at 16px, a percent as written; `null` for zero or one it cannot read, such as `calc()`. */
export function normalizeLength(css: string): string | null {
	const first = css.trim().toLowerCase().split(/\s+/)[0] ?? "";
	const match = /^(-?[\d.]+)(px|rem|%)?$/.exec(first);
	if (!match) return null;
	const amount = Number.parseFloat(match[1]!);
	if (!Number.isFinite(amount) || amount <= 0) return null;
	if (match[2] === "%") return `${Math.round(amount)}%`;
	if (match[2] === "rem") return `${Math.round(amount * 16)}px`;
	if (match[2] === "px" || amount === 0) return `${Math.round(amount)}px`;
	return null;
}

/** A font stack's first family without its quotes, such as `Inter` for `"Inter", system-ui, sans-serif`. */
export const firstFamily = (stack: string): string | null => stack.split(",")[0]?.trim().replace(/^["']|["']$/g, "").trim() || null;

/** A font weight as a number's text: `bold` is 700, `normal` 400. */
export function normalizeWeight(css: string): string | null {
	const text = css.trim().toLowerCase();
	if (text === "bold") return "700";
	if (text === "normal") return "400";
	return /^\d{3}$/.test(text) ? text : null;
}

const ICON_LIBRARIES: [RegExp, string][] = [
	[/lucide/, "Lucide"],
	[/tabler/, "Tabler"],
	[/heroicon/, "Heroicons"],
	[/phosphor|\bph-[a-z]/, "Phosphor"],
	[/material[- ]symbols/, "Material Symbols"],
	[/material[- ]icons/, "Material Icons"],
	[/font ?awesome|\bfa-[a-z]/, "Font Awesome"],
	[/bootstrap-icons|\bbi-[a-z]/, "Bootstrap Icons"],
	[/feather/, "Feather"],
	[/remixicon|\bri-[a-z]+-(?:line|fill)\b/, "Remix Icon"],
	[/iconify/, "Iconify"],
];

/** The icon library `text` names, such as a `<svg>`'s class, a font family, or a script's address; `null` for none. */
export function iconLibraryOf(text: string): string | null {
	const lower = text.toLowerCase();
	return ICON_LIBRARIES.find(([pattern]) => pattern.test(lower))?.[1] ?? null;
}

/** The `limit` values of `counts` used most, most first, ties by value. */
export function ranked(counts: ReadonlyMap<string, number>, limit: number): string[] {
	return [...counts]
		.sort(([a, countA], [b, countB]) => countB - countA || a.localeCompare(b))
		.slice(0, limit)
		.map(([value]) => value);
}

const bump = (counts: Map<string, number>, value: string | null, by = 1): void => {
	if (value) counts.set(value, (counts.get(value) ?? 0) + by);
};

/** The CSS a take's HTML declares: its `<style>` blocks, `style` attributes, and SVG `fill` and `stroke` attributes. */
function cssOf(html: string): string {
	const parts: string[] = [];
	for (const match of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) parts.push(match[1]!);
	for (const match of html.matchAll(/\s(?:style|fill|stroke)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) parts.push(match[1] ?? match[2] ?? "");
	return parts.join(";\n");
}

const declared = (css: string, property: string): string[] => [...css.matchAll(new RegExp(`(?<![\\w-])${property}\\s*:\\s*([^;}]+)`, "gi"))].map(match => match[1]!.replace(/!important/i, "").trim());

/** The style choices take `html`, named `name`, declares in its CSS, each noted as from that kept take. */
export function takeStyleSample(html: string, name: string): StyleSample {
	const css = cssOf(html);
	const note = `kept take "${name}"`;
	const colors = new Map<string, number>();
	for (const match of css.matchAll(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb|color)\([^)]*\)/gi)) bump(colors, normalizeColor(match[0]));
	const tally = (property: string, read: (value: string) => string | null): Map<string, number> => {
		const counts = new Map<string, number>();
		for (const value of declared(css, property)) bump(counts, read(value));
		return counts;
	};
	const sample = emptySample();
	const fill = (key: StyleCategory, counts: Map<string, number>): void => {
		const limit = STYLE_CATEGORIES.find(category => category.key === key)!.limit;
		sample[key] = ranked(counts, limit).map(value => ({ value, note }));
	};
	fill("colors", colors);
	fill("radii", tally("border-radius", normalizeLength));
	fill("fonts", tally("font-family", stack => {
		const family = firstFamily(stack);
		return family && !iconLibraryOf(family) ? family : null;
	}));
	fill("sizes", tally("font-size", normalizeLength));
	fill("weights", tally("font-weight", normalizeWeight));
	const library = iconLibraryOf(html) ?? (/<svg[\s>]/i.test(html) ? "Inline SVG" : null);
	if (library) sample.icons = [{ value: library, note }];
	return sample;
}
