/**
 * What the **Studio** learns of a page for its **Style guide**: the probe the Browser runs in the page at capture,
 * which counts each computed style the visible elements use, the sample those counts make, and the guide's part of
 * every take prompt.
 */
import { isObject } from "../src/json";
import { emptySample, firstFamily, iconLibraryOf, normalizeColor, normalizeLength, normalizeWeight, ranked, STYLE_CATEGORIES, type StyleCategory, type StyleSample } from "../src/shared/studio-style";

/** What the probe counts: how often each computed value shows, by what it is. */
const BUCKETS = ["text", "background", "border", "radius", "family", "size", "weight", "svgClass", "svgSize", "svgStroke"] as const;

type Bucket = (typeof BUCKETS)[number];

export type PageStyleCounts = Record<Bucket, Record<string, number>>;

/** The most elements the probe reads, so a huge page answers fast. */
const PROBE_LIMIT = 4000;

/**
 * Runs in the page: counts the computed styles of its visible elements. A background counts once per 100×100 pixels
 * it covers, so the page's own background ranks first. It must use nothing from outside its body, since the Browser
 * runs its source text.
 */
function probePageStyle(limit: number): PageStyleCounts {
	const counts: Record<string, Record<string, number>> = {};
	for (const bucket of ["text", "background", "border", "radius", "family", "size", "weight", "svgClass", "svgSize", "svgStroke"]) counts[bucket] = {};
	const add = (bucket: string, value: string | null | undefined, by = 1): void => {
		if (!value) return;
		const bucketCounts = counts[bucket]!;
		bucketCounts[value] = (bucketCounts[value] ?? 0) + by;
	};
	let read = 0;
	for (const element of Array.from(document.body?.querySelectorAll("*") ?? [])) {
		if (read >= limit) break;
		const box = element.getBoundingClientRect();
		if (box.width === 0 || box.height === 0) continue;
		const style = getComputedStyle(element);
		if (style.visibility === "hidden" || Number(style.opacity) === 0) continue;
		read++;
		if (element instanceof SVGElement) {
			if (element.tagName.toLowerCase() !== "svg") continue;
			add("svgClass", element.getAttribute("class") || "(none)");
			add("svgSize", `${Math.round(Math.max(box.width, box.height))}px`);
			add("svgStroke", element.getAttribute("stroke-width") ?? element.querySelector("[stroke-width]")?.getAttribute("stroke-width"));
			continue;
		}
		const hasText = Array.from(element.childNodes).some(node => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "");
		if (hasText) {
			add("text", style.color);
			add("family", style.fontFamily);
			add("size", style.fontSize);
			add("weight", style.fontWeight);
		}
		add("background", style.backgroundColor, Math.max(1, Math.round((box.width * box.height) / 10_000)));
		if (Number.parseFloat(style.borderTopWidth) > 0) add("border", style.borderTopColor);
		add("radius", style.borderTopLeftRadius);
	}
	return counts as PageStyleCounts;
}

/** The script the Browser runs in the page at capture; it answers {@link PageStyleCounts}. */
export const PAGE_STYLE_PROBE = `(${probePageStyle.toString()})(${PROBE_LIMIT})`;

const isCounts = (value: unknown): value is Record<string, number> => isObject(value) && Object.values(value).every(count => typeof count === "number" && Number.isFinite(count));

const limitOf = (key: StyleCategory): number => STYLE_CATEGORIES.find(category => category.key === key)!.limit;

/** Counts of `counts`' values as `read` names them, those it names `null` left out. */
function regrouped(counts: Record<string, number>, read: (value: string) => string | null): Map<string, number> {
	const grouped = new Map<string, number>();
	for (const [value, count] of Object.entries(counts)) {
		const name = read(value);
		if (name) grouped.set(name, (grouped.get(name) ?? 0) + count);
	}
	return grouped;
}

/** What a page's probe answer shows, most used first; an answer that is not one, such as a probe that failed, shows nothing. */
export function pageStyleSample(answer: unknown): StyleSample {
	const sample = emptySample();
	if (!isObject(answer) || !BUCKETS.every(bucket => isCounts(answer[bucket]))) return sample;
	const counts = answer as PageStyleCounts;

	// A color is listed once, its note naming what it colors, most first.
	const roles = new Map<string, Map<string, number>>();
	for (const role of ["text", "background", "border"] as const) {
		for (const [color, count] of regrouped(counts[role], normalizeColor)) {
			const byRole = roles.get(color) ?? new Map<string, number>();
			byRole.set(role, count);
			roles.set(color, byRole);
		}
	}
	const colorTotals = new Map([...roles].map(([color, byRole]) => [color, [...byRole.values()].reduce((sum, count) => sum + count, 0)]));
	sample.colors = ranked(colorTotals, limitOf("colors")).map(color => ({ value: color, note: ranked(roles.get(color)!, 3).join(", ") }));

	sample.radii = ranked(regrouped(counts.radius, normalizeLength), limitOf("radii")).map(value => ({ value }));
	const families = regrouped(counts.family, firstFamily);
	const textFamilies = new Map([...families].filter(([family]) => !iconLibraryOf(family)));
	sample.fonts = ranked(textFamilies, limitOf("fonts")).map(value => ({ value }));
	sample.sizes = ranked(regrouped(counts.size, normalizeLength), limitOf("sizes")).map(value => ({ value }));
	sample.weights = ranked(regrouped(counts.weight, normalizeWeight), limitOf("weights")).map(value => ({ value }));

	// Icons: the libraries the SVGs' classes and the icon fonts name, the SVGs' usual size and stroke as the note.
	const libraries = regrouped(counts.svgClass, value => iconLibraryOf(value) ?? "Inline SVG");
	for (const [family, count] of families) {
		const library = iconLibraryOf(family);
		if (library) libraries.set(library, (libraries.get(library) ?? 0) + count);
	}
	const [size] = ranked(new Map(Object.entries(counts.svgSize)), 1);
	const [stroke] = ranked(new Map(Object.entries(counts.svgStroke)), 1);
	const svgNote = [size, stroke && `stroke ${stroke}`].filter(Boolean).join(", ");
	sample.icons = ranked(libraries, limitOf("icons")).map(value => ({ value, ...(svgNote && !/icons?$|symbols$/i.test(value) ? { note: svgNote } : {}) }));
	return sample;
}

/** Take prompt `prompt` with the Studio's style guide `markdown`, kept at `dir`'s `style.md`; an empty guide adds nothing. */
export function withStyleGuide(prompt: string, dir: string, markdown: string | null): string {
	const guide = markdown?.trim();
	if (!guide) return prompt;
	return [
		prompt,
		"",
		`The app's style guide, \`${dir}/style.md\`, learned from its pages and the takes the user kept, and edited by the user. Give it to each subagent: every take follows its colors, corner radius, type, and icons, unless the take's direction changes one on purpose.`,
		"",
		"<style-guide>",
		guide,
		"</style-guide>",
	].join("\n");
}
