/** What a dashboard theme is, shared by the server that reads `theme.json` and the page that draws it, with the checks both run on its colors. */
import { isObject } from "../json";

/**
 * The color tokens a dashboard theme may set, by their CSS custom property name without the `--`.
 * The rest of `web/globals.css` derives from these or stays as the app draws it.
 */
export const THEME_TOKENS = [
	"background",
	"foreground",
	"card",
	"card-foreground",
	"popover",
	"popover-foreground",
	"primary",
	"primary-foreground",
	"secondary",
	"secondary-foreground",
	"muted",
	"muted-foreground",
	"accent",
	"accent-foreground",
	"border",
	"input",
	"ring",
	"sidebar",
	"sidebar-foreground",
	"sidebar-accent",
	"sidebar-accent-foreground",
	"success",
	"warning",
	"destructive",
	"hover",
	"active",
	"selected",
	"focus-ring",
] as const;

export type ThemeToken = (typeof THEME_TOKENS)[number];

export type ThemeColors = Partial<Record<ThemeToken, string>>;

/** A dashboard theme as `GET /api/themes` lists it; a theme sets either scheme or both. */
export interface DashboardTheme {
	/** The theme's directory name under `~/.omp/agent/dashboard-themes/`. */
	id: string;
	name: string;
	light: ThemeColors | null;
	dark: ThemeColors | null;
	/** The image or video drawn behind the window: its `/api/media` address, which changes with the file, and whether it plays. */
	backdrop: { src: string; video: boolean } | null;
	/** Whether the page panel frosts so the backdrop shows behind it; only a theme with a backdrop sets it. */
	glass: boolean;
}

/** A listed theme, or a theme directory the server could not read with why, so the settings page names it. */
export type ThemeEntry = ({ ok: true } & DashboardTheme) | { ok: false; id: string; problem: string };

/** Why a theme cannot be used, in words for the settings page. */
export class ThemeProblem extends Error {}

const TOKENS: ReadonlySet<string> = new Set(THEME_TOKENS);

// A CSS color: a hex, a named color, or a function such as `oklch()`, `rgb()`, or `color-mix()`, with no `;`, `{`, `}`, quotes, or `url(` that could leave the declaration.
const COLOR = /^(?!.*url\()[#a-z0-9(),.%/ +-]{1,120}$/i;

/**
 * One scheme's colors, each a known token set to a color that cannot leave its CSS declaration, or `null` when unset; throws a
 * {@link ThemeProblem} otherwise. The server checks `theme.json` with it, and the page checks its cached listing before drawing it.
 */
export function themeColors(value: unknown, scheme: string): ThemeColors | null {
	if (value === undefined || value === null) return null;
	if (!isObject(value)) throw new ThemeProblem(`"${scheme}" must be an object of colors.`);
	const colors: ThemeColors = {};
	for (const [token, color] of Object.entries(value)) {
		if (!TOKENS.has(token)) throw new ThemeProblem(`"${scheme}.${token}" is not a theme color; use one of ${THEME_TOKENS.join(", ")}.`);
		if (typeof color !== "string" || !COLOR.test(color.trim())) throw new ThemeProblem(`"${scheme}.${token}" must be a CSS color, such as "#1e1e2e" or "oklch(0.7 0.1 250)".`);
		colors[token as ThemeToken] = color.trim();
	}
	return colors;
}

/** The scheme a theme with one scheme pins the page to, or `null` for a theme with both. */
export const pinnedScheme = (theme: DashboardTheme): "light" | "dark" | null => (theme.light && theme.dark ? null : theme.light ? "light" : "dark");

function decodeEntry(raw: unknown): ThemeEntry | null {
	if (!isObject(raw) || typeof raw.id !== "string") return null;
	if (raw.ok === false) return typeof raw.problem === "string" ? { ok: false, id: raw.id, problem: raw.problem } : null;
	const { backdrop } = raw;
	if (typeof raw.name !== "string" || typeof raw.glass !== "boolean") return null;
	const drawn = backdrop === null ? null : isObject(backdrop) && typeof backdrop.src === "string" && backdrop.src.startsWith("/api/media?") && typeof backdrop.video === "boolean" ? { src: backdrop.src, video: backdrop.video } : undefined;
	if (drawn === undefined) return null;
	try {
		const light = themeColors(raw.light, "light");
		const dark = themeColors(raw.dark, "dark");
		return { ok: true, id: raw.id, name: raw.name, light, dark, backdrop: drawn, glass: raw.glass };
	} catch {
		return null;
	}
}

/** A listing kept in localStorage, checked as the server checks `theme.json` since its colors go into a style element; `null` when any entry is off. */
export function decodeThemes(raw: unknown): ThemeEntry[] | null {
	if (!Array.isArray(raw)) return null;
	const themes = raw.map(decodeEntry);
	return themes.every(theme => theme !== null) ? (themes as ThemeEntry[]) : null;
}
