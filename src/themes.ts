/** Reads the dashboard themes an agent writes under `~/.omp/agent/dashboard-themes/`, each checked before the page draws it. */
import { readdir, stat } from "node:fs/promises";
import { extname, join } from "node:path";
import { isObject } from "./json";
import { agentDir } from "./omp/config";
import { type DashboardTheme, ThemeProblem, type ThemeEntry, themeColors } from "./shared/themes";
import { isVideoExtension, MEDIA_FILE_TYPES, mediaUrl } from "./shared/transcript";

/**
 * The dashboard's themes, one directory each holding `theme.json` and any backdrop file, which an agent writes when asked.
 * Inside omp's agent directory, so `/api/media` serves a backdrop without opening the dashboard's own config directory.
 */
export const themesDir = join(agentDir, "dashboard-themes");

const MAX_THEME_ID_LENGTH = 64;
const THEME_ID = /^[a-z0-9][a-z0-9-]*$/;

/** The parts of `theme.json` the theme keeps as written, with `backdrop` a file name in its directory. */
interface ThemeFile {
	name: string | null;
	light: DashboardTheme["light"];
	dark: DashboardTheme["dark"];
	backdrop: string | null;
	glass: boolean;
}

/** `json` as `{ name?, light?, dark?, backdrop?, glass? }`, with at least one of `light` and `dark`; throws a {@link ThemeProblem}. */
export function parseThemeFile(json: unknown): ThemeFile {
	if (!isObject(json)) throw new ThemeProblem("theme.json must hold an object.");
	const name = typeof json.name === "string" && json.name.trim() ? json.name.trim().slice(0, 60) : null;
	const light = themeColors(json.light, "light");
	const dark = themeColors(json.dark, "dark");
	if (!light && !dark) throw new ThemeProblem('Set "light", "dark", or both.');
	const { backdrop, glass } = json;
	if (backdrop !== undefined && (typeof backdrop !== "string" || backdrop.includes("/") || backdrop.includes("\\") || !(extname(backdrop).slice(1).toLowerCase() in MEDIA_FILE_TYPES)))
		throw new ThemeProblem(`"backdrop" must name a file in the theme's directory, one of ${Object.keys(MEDIA_FILE_TYPES).map(extension => `.${extension}`).join(", ")}.`);
	if (glass !== undefined && typeof glass !== "boolean") throw new ThemeProblem('"glass" must be true or false.');
	if (glass && backdrop === undefined) throw new ThemeProblem('"glass" needs a "backdrop" to show behind the page.');
	return { name, light, dark, backdrop: backdrop ?? null, glass: glass === true };
}

/** One theme directory, its backdrop's address changing with either file so the page reloads a backdrop rewritten in place. */
async function readTheme(dir: string, id: string): Promise<ThemeEntry> {
	const file = Bun.file(join(dir, id, "theme.json"));
	try {
		if (!(await file.exists())) throw new ThemeProblem("No theme.json in this directory.");
		const json: unknown = await file.json().catch((err: unknown) => {
			throw new ThemeProblem(`theme.json is not valid JSON: ${err instanceof Error ? err.message : String(err)}`);
		});
		const theme = parseThemeFile(json);
		const entry = { ok: true as const, id, name: theme.name ?? id, light: theme.light, dark: theme.dark, glass: theme.glass };
		if (theme.backdrop === null) return { ...entry, backdrop: null };
		const path = join(dir, id, theme.backdrop);
		const drawn = await stat(path).catch(() => null);
		if (!drawn?.isFile()) throw new ThemeProblem(`The backdrop ${theme.backdrop} is not in the theme's directory.`);
		const changed = Math.round(Math.max((await file.stat()).mtimeMs, drawn.mtimeMs));
		return { ...entry, backdrop: { src: `${mediaUrl(path)}&v=${changed}`, video: isVideoExtension(extname(path).slice(1)) } };
	} catch (err) {
		if (err instanceof ThemeProblem) return { ok: false, id, problem: err.message };
		throw err;
	}
}

/** Every theme in `dir`, by name; an empty list when the directory does not exist yet. */
export async function readThemes(dir = themesDir): Promise<ThemeEntry[]> {
	const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
	const named = entries.filter(entry => entry.isDirectory() && entry.name.length <= MAX_THEME_ID_LENGTH && THEME_ID.test(entry.name));
	const themes = await Promise.all(named.map(entry => readTheme(dir, entry.name)));
	return themes.sort((a, b) => (a.ok ? a.name : a.id).localeCompare(b.ok ? b.name : b.id));
}
