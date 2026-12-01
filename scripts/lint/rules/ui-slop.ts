import { type Finding, lineAt, type Rule } from "../rule";

/** Files whose job is raw color, art, or its own motion: the theme's token sheets, the animated backgrounds, the terminal palette, and brand logos. */
const ART = /^web\/(globals\.css|affectui-tokens\.css|shadcn\.css|components\/dithercn\/|lib\/dither\/|components\/terminal\/|components\/settings\/provider-logos\.tsx|components\/app-mark\.tsx|components\/org-icon\.tsx)/;

/** Interface motion stays at or under this many milliseconds; see docs/design-rules.md. */
const MAX_MOTION_MS = 300;

/** A line under a comment holding this, with its reason, may break the bans, for a pattern that only looks like one, such as a gradient that cuts a shape. */
const IGNORE = "ui-slop-ignore:";

interface Ban {
	pattern: RegExp;
	message: (match: RegExpMatchArray) => string | null;
	/** Whether the art files above may break it. */
	art?: boolean;
}

const GRADIENT: Ban = { pattern: /\b(?:bg-(?:linear|radial|conic|gradient)-|(?:linear|radial|conic)-gradient\()/g, message: () => "gradient: use a flat theme color", art: true };

const BANS: Ban[] = [
	{ pattern: /\bfont-(semibold|bold|extrabold|black)\b/g, message: m => `font-${m[1]}: use font-normal or font-medium` },
	{ pattern: /font-weight:\s*(bold|[6-9]\d\d)\b/g, message: m => `font-weight ${m[1]}: use 400 or 500` },
	{ pattern: /(?<!first-letter:)\buppercase\b/g, message: () => "uppercase text: write it in sentence case" },
	{ pattern: /\btracking-(wide|wider|widest)\b/g, message: m => `tracking-${m[1]}: wide letter-spacing goes with all-caps labels, which are banned` },
	{ pattern: /\banimate-bounce\b/g, message: () => "animate-bounce: no bounce" },
	{ pattern: /\bduration-(?:\[)?(\d+)(?:ms\])?/g, message: m => (Number(m[1]) > MAX_MOTION_MS ? `duration ${m[1]}ms: keep interface motion at or under ${MAX_MOTION_MS}ms` : null), art: true },
	GRADIENT,
	{ pattern: /-\[#[0-9a-fA-F]{3,8}\]|\b(?:color|background|background-color|fill|stroke|border-color)\s*:\s*["']?#[0-9a-fA-F]{3,8}\b/g, message: () => "raw hex color: use a theme token such as bg-muted or text-muted-foreground", art: true },
];

/** The look a model falls back to when nobody decides; each ban and its reason is in docs/design-rules.md. */
export const uiSlop: Rule = {
	id: "ui-slop",
	why: "Follow docs/design-rules.md: two font weights, sentence case, theme tokens instead of hex or gradients, no bounce, motion at or under 300ms.",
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
				const message = ban.message(match);
				if (message) findings.push({ line, message });
			}
		}
		return findings;
	},
};
