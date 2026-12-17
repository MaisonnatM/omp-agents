/** The page's chosen dashboard theme: which one the user picked, and the stylesheet that draws its colors over `globals.css`. */
import type { DashboardTheme, ThemeEntry } from "../src/shared/themes";
import { themesStore } from "./reads";
import { useStoredState } from "./stored-state";

/** The id of the chosen dashboard theme, a directory in `~/.omp/agent/dashboard-themes/`; absent for none. */
export const CUSTOM_THEME_KEY = "omp-agents.custom-theme";

const STYLE_ID = "custom-theme";

const chosenIn = (themes: readonly ThemeEntry[] | undefined, id: string | null): DashboardTheme | null =>
	themes?.find((theme): theme is ThemeEntry & { ok: true } => theme.ok && theme.id === id) ?? null;

/** The dashboard theme the page wears: the chosen id found in the last listing, kept from the previous visit until the first read. */
export const appliedTheme = (): DashboardTheme | null => chosenIn(themesStore.get().read?.data, localStorage.getItem(CUSTOM_THEME_KEY));

/** What {@link drawDashboardTheme} last wrote, so a poll that changed nothing leaves the stylesheet alone. */
let drawn = "";

/** Draws `theme`'s colors for the scheme in effect over `globals.css`, and marks a glass theme for the frosted page panel. */
export function drawDashboardTheme(theme: DashboardTheme | null, dark: boolean): void {
	const colors = theme && (dark ? theme.dark : theme.light);
	// `html:root` outranks both `:root` and `.dark` in `globals.css`.
	const css = colors ? `html:root{${Object.entries(colors).map(([token, color]) => `--${token}:${color};`).join("")}}` : "";
	document.documentElement.toggleAttribute("data-theme-glass", theme?.glass ?? false);
	if (css === drawn) return;
	drawn = css;
	document.getElementById(STYLE_ID)?.remove();
	if (!css) return;
	const style = document.createElement("style");
	style.id = STYLE_ID;
	style.textContent = css;
	document.head.append(style);
}

/** The chosen dashboard theme's id, `""` for none, and its setter. */
export const useCustomTheme = (): [string, (id: string) => void] => useStoredState(CUSTOM_THEME_KEY, raw => raw ?? "");

/** The dashboard theme the page wears, read again every few seconds while one is chosen. */
export function useAppliedTheme(): DashboardTheme | null {
	const [chosen] = useCustomTheme();
	return chosenIn(themesStore.usePolling(null, chosen !== "").read?.data, chosen);
}
