import { useSyncExternalStore } from "react";
import { pinnedScheme } from "../src/shared/themes";
import { appliedTheme, CUSTOM_THEME_KEY, drawDashboardTheme } from "./dashboard-theme";
import { themesStore } from "./reads";
import { onStoredChange, useStoredState } from "./stored-state";

/** The page's color scheme: follow the OS, or pin light or dark. */
export type Theme = "system" | "light" | "dark";

export const THEMES: readonly Theme[] = ["system", "light", "dark"];

const THEME_KEY = "omp-agents.theme";

const OS_DARK = "(prefers-color-scheme: dark)";

const themeOf = (stored: string | null): Theme => THEMES.find(theme => theme === stored) ?? "system";

// The Fluid tokens switch on a `.dark` class; a dashboard theme with one scheme pins the page to it.
function applyStoredTheme(): void {
	const theme = themeOf(localStorage.getItem(THEME_KEY));
	const custom = appliedTheme();
	const pinned = custom && pinnedScheme(custom);
	const dark = pinned ? pinned === "dark" : theme === "dark" || (theme === "system" && window.matchMedia(OS_DARK).matches);
	document.documentElement.classList.toggle("dark", dark);
	drawDashboardTheme(custom, dark);
}

/** Applies the saved theme and dashboard theme before the first render, again whenever either changes, from this page, another, the server, or an agent's edit, and follows the OS while it is `system`. */
export function startTheme(): void {
	applyStoredTheme();
	onStoredChange(THEME_KEY, applyStoredTheme);
	onStoredChange(CUSTOM_THEME_KEY, applyStoredTheme);
	themesStore.subscribe(applyStoredTheme);
	window.matchMedia(OS_DARK).addEventListener("change", applyStoredTheme);
}

/** The saved theme and its setter, which keeps it in localStorage; {@link startTheme} applies it. */
export const useTheme = (): [Theme, (theme: Theme) => void] => useStoredState(THEME_KEY, themeOf);

function onClassChange(changed: () => void): () => void {
	const observer = new MutationObserver(changed);
	observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
	return () => observer.disconnect();
}

/** The theme's CSS variable `token` on the page, such as a color, read again whenever the theme switches. */
export function useThemeValue(token: string): string {
	return useSyncExternalStore(onClassChange, () => getComputedStyle(document.documentElement).getPropertyValue(token).trim());
}

/** Whether the page shows dark now, read from the `.dark` class the tokens switch on, so it also follows the OS under `system`. */
export function useDarkClass(): boolean {
	return useSyncExternalStore(onClassChange, () => document.documentElement.classList.contains("dark"));
}
