import { type Finding, lineAt, type Rule } from "../rule";

/** Files whose job is raw color, art, or its own motion: the theme's token sheets, the animated backgrounds, the terminal palette, and brand logos. */
const ART = /^web\/(globals\.css|affectui-tokens\.css|shadcn\.css|components\/dithercn\/|lib\/dither\/|components\/terminal\/|components\/settings\/provider-logos\.tsx|components\/integrations\/brand-logos\.tsx|components\/app-mark\.tsx|components\/org-icon\.tsx)/;

/** Interface motion stays at or under this many milliseconds; see docs/design-rules.md. */
const MAX_MOTION_MS = 300;

/** A line under a comment holding this, with its reason, may break the bans, for a pattern that only looks like one, such as a gradient that cuts a shape. */
const IGNORE = "ui-slop-ignore:";

interface Ban {
	pattern: RegExp;
	message: (match: RegExpMatchArray, source: string) => string | null;
	/** Whether the art files above may break it. */
	art?: boolean;
}

const GRADIENT: Ban = { pattern: /\b(?:bg-(?:linear|radial|conic|gradient)-|(?:linear|radial|conic)-gradient\()/g, message: () => "gradient: use a flat theme color", art: true };

/** Tailwind's color utilities, each of which takes a palette hue: `bg-red-500`, `hover:text-emerald-600/80`, `border-t-zinc-200`. */
const COLOR_UTILITY = String.raw`(?:bg|text|border(?:-[xytrblse])?|ring(?:-offset)?|outline|fill|stroke|from|via|to|decoration|divide|accent|caret|shadow|placeholder)`;
const HUE = "red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone";
const PALETTE = new RegExp(String.raw`(?<![\w-])${COLOR_UTILITY}-(?:(?:${HUE})-\d{2,3}|white|black)(?![\w-])`, "g");

/** A raw hex color literal: `#fff`, `#7c3aed`, `#7c3aed80`. */
const HEX = /(?<![\w&#-])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![\w-])/g;

/** The name of the JSX tag whose attributes hold `index`: the nearest `<name` before it outside any `{…}` expression. */
function tagAt(source: string, index: number): string | null {
	let depth = 0;
	for (let i = index - 1; i >= 0; i--) {
		const char = source[i];
		if (char === "}") depth++;
		else if (char === "{") depth--;
		else if (char === "<" && depth === 0) return /^[A-Za-z][\w.-]*/.exec(source.slice(i + 1))?.[0] ?? null;
	}
	return null;
}

const BANS: Ban[] = [
	{ pattern: /\bfont-(semibold|bold|extrabold|black)\b/g, message: m => `font-${m[1]}: use font-normal or font-medium` },
	{ pattern: /font-weight:\s*(bold|[6-9]\d\d)\b/g, message: m => `font-weight ${m[1]}: use 400 or 500` },
	{ pattern: /(?<!first-letter:)\buppercase\b/g, message: () => "uppercase text: write it in sentence case" },
	{ pattern: /\btracking-(wide|wider|widest)\b/g, message: m => `tracking-${m[1]}: wide letter-spacing goes with all-caps labels, which are banned` },
	{ pattern: /\banimate-bounce\b/g, message: () => "animate-bounce: no bounce" },
	{ pattern: /\bduration-(?:\[)?(\d+)(?:ms\])?/g, message: m => (Number(m[1]) > MAX_MOTION_MS ? `duration ${m[1]}ms: keep interface motion at or under ${MAX_MOTION_MS}ms` : null), art: true },
	GRADIENT,
	{ pattern: PALETTE, message: m => `${m[0]}: a raw palette hue skips the theme; use a token such as text-destructive-foreground, bg-warning-surface, bg-info, or text-muted-foreground`, art: true },
	{ pattern: HEX, message: m => `${m[0]}: a raw hex color skips the theme; use a token from web/globals.css such as bg-muted, text-muted-foreground, or border-border`, art: true },
	{
		pattern: /(?<![\w.-])title=[{"']/g,
		message: (m, source) => {
			const tag = tagAt(source, m.index ?? 0);
			// An iframe's title is its accessible name, not a tooltip.
			return tag && /^[a-z]/.test(tag) && tag !== "iframe" ? `title= on <${tag}>: the native tooltip is slow and unstyled; wrap the element in Tooltip from web/components/ui/tooltip.tsx` : null;
		},
	},
];

/** The look a model falls back to when nobody decides; each ban and its reason is in docs/design-rules.md. */
export const uiSlop: Rule = {
	id: "ui-slop",
	why: "Follow docs/design-rules.md: two font weights, sentence case, theme tokens instead of hex, palette hues, or gradients, the app's Tooltip instead of title=, no bounce, motion at or under 300ms.",
	appliesTo: path => /^web\/.*\.(tsx|css)$/.test(path) && !/\.test\.tsx$/.test(path),
	check(source, path) {
		const art = ART.test(path);
		const lines = source.split("\n");
		const findings: Finding[] = [];
		for (const ban of BANS) {
			if (art && ban.art) continue;
			for (const match of source.matchAll(ban.pattern)) {
				const line = lineAt(source, match.index);
				if (lines[line - 2]?.includes(IGNORE)) continue;
				// A gradient inside a mask fades an edge; it never paints a color ramp.
				if (ban === GRADIENT && /mask/i.test(source.slice(Math.max(0, match.index - 24), match.index))) continue;
				const message = ban.message(match, source);
				if (message) findings.push({ line, message });
			}
		}
		return findings;
	},
};
