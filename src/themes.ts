import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { agentDir } from "./omp/config";
import { isThemeId, parseTheme, type ThemeEntry } from "./shared/themes";

/**
 * The dashboard's themes, one directory each holding `theme.json` and any backdrop file, which an agent writes when asked.
 * Inside omp's agent directory, so `/api/media` serves a backdrop without opening the dashboard's own config directory.
 */
export const themesDir = join(agentDir, "dashboard-themes");

/** One theme directory, read as `parseTheme` reads its `theme.json`, with the backdrop resolved to a file that exists. */
async function readTheme(dir: string, id: string): Promise<ThemeEntry> {
	const file = Bun.file(join(dir, id, "theme.json"));
	if (!(await file.exists())) return { ok: false, id, problem: "No theme.json in this directory." };
	let json: unknown;
	try {
		json = await file.json();
	} catch (err) {
		return { ok: false, id, problem: `theme.json is not valid JSON: ${err instanceof Error ? err.message : String(err)}` };
	}
	const theme = parseTheme(id, json);
	if (typeof theme === "string") return { ok: false, id, problem: theme };
	const changed = (await file.stat()).mtimeMs;
	if (theme.backdrop === null) return { ok: true, ...theme, version: changed };
	const backdrop = join(dir, id, theme.backdrop);
	const drawn = await stat(backdrop).catch(() => null);
	return drawn?.isFile() ? { ok: true, ...theme, backdrop, version: Math.max(changed, drawn.mtimeMs) } : { ok: false, id, problem: `The backdrop ${theme.backdrop} is not in the theme's directory.` };
}

/** Every theme in `dir`, by name; an empty list when the directory does not exist yet. */
export async function readThemes(dir = themesDir): Promise<ThemeEntry[]> {
	const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
	const themes = await Promise.all(entries.filter(entry => entry.isDirectory() && isThemeId(entry.name)).map(entry => readTheme(dir, entry.name)));
	return themes.sort((a, b) => (a.ok ? a.name : a.id).localeCompare(b.ok ? b.name : b.id));
}
