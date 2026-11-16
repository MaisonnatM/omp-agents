import { isObject } from "../json";
import { MEDIA_FILE_TYPES } from "./transcript";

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

/** The tokens glass mixes with transparency, so a backdrop shows through the panels. */
export const GLASS_TOKENS: readonly ThemeToken[] = ["background", "card", "sidebar"];

export type ThemeColors = Partial<Record<ThemeToken, string>>;

/** One color scheme's tokens; a theme sets either scheme or both, and one that sets a single scheme pins the page to it. */
export interface DashboardTheme {
	/** The theme's directory name under `~/.omp/agent/dashboard-themes/`. */
	id: string;
	name: string;
	light: ThemeColors | null;
	dark: ThemeColors | null;
	/** The absolute path of the image or video drawn behind the window, or `null` for none. */
	backdrop: string | null;
	/** Whether the panels let the backdrop show through. */
	glass: boolean;
}

/** A theme directory whose `theme.json` the server could not read, with why, so the settings page names it. */
export interface BrokenTheme {
	id: string;
	problem: string;
}

/** A theme as the server lists it, with `version`, the latest change to its files in ms, so the page reloads a backdrop rewritten in place. */
export type ThemeEntry = ({ ok: true; version: number } & DashboardTheme) | ({ ok: false } & BrokenTheme);

const TOKENS: ReadonlySet<string> = new Set(THEME_TOKENS);

// A CSS color: a hex, a named color, or a function such as `oklch()`, `rgb()`, or `color-mix()`, with no `;`, `{`, `}`, quotes, or `url(` that could leave the declaration.
const COLOR = /^(?!.*url\()[#a-z0-9(),.%/ +-]{1,120}$/i;

export const MAX_THEME_ID_LENGTH = 64;
const THEME_ID = /^[a-z0-9][a-z0-9-]*$/;

/** Whether `id` can name a theme directory: lowercase letters, digits, and hyphens. */
export const isThemeId = (id: string): boolean => id.length <= MAX_THEME_ID_LENGTH && THEME_ID.test(id);

/** The extension of a backdrop file the page can draw, or `null`. */
export function backdropExtension(file: string): string | null {
	const extension = file.slice(file.lastIndexOf(".") + 1).toLowerCase();
	return file.includes(".") && extension in MEDIA_FILE_TYPES ? extension : null;
}

function colorsOf(value: unknown, scheme: string): ThemeColors | null | string {
	if (value === undefined || value === null) return null;
	if (!isObject(value)) return `"${scheme}" must be an object of colors.`;
	const colors: ThemeColors = {};
	for (const [token, color] of Object.entries(value)) {
		if (!TOKENS.has(token)) return `"${scheme}.${token}" is not a theme color; use one of ${THEME_TOKENS.join(", ")}.`;
		if (typeof color !== "string" || !COLOR.test(color.trim())) return `"${scheme}.${token}" must be a CSS color, such as "#1e1e2e" or "oklch(0.7 0.1 250)".`;
		colors[token as ThemeToken] = color.trim();
	}
	return colors;
}

/**
 * The theme `json` describes, with `backdrop` still the file name as written, or why it is not one.
 * `json` is `{ name, light?, dark?, backdrop?, glass? }`, with at least one of `light` and `dark`.
 */
export function parseTheme(id: string, json: unknown): DashboardTheme | string {
	if (!isObject(json)) return "theme.json must hold an object.";
	const name = typeof json.name === "string" && json.name.trim() ? json.name.trim().slice(0, 60) : id;
	const light = colorsOf(json.light, "light");
	if (typeof light === "string") return light;
	const dark = colorsOf(json.dark, "dark");
	if (typeof dark === "string") return dark;
	if (!light && !dark) return 'Set "light", "dark", or both.';
	const { backdrop, glass } = json;
	if (backdrop !== undefined && (typeof backdrop !== "string" || backdrop.includes("/") || backdrop.includes("\\") || !backdropExtension(backdrop)))
		return `"backdrop" must name a file in the theme's directory, one of ${Object.keys(MEDIA_FILE_TYPES).map(extension => `.${extension}`).join(", ")}.`;
	if (glass !== undefined && typeof glass !== "boolean") return '"glass" must be true or false.';
	return { id, name, light, dark, backdrop: backdrop ?? null, glass: glass === true };
}
