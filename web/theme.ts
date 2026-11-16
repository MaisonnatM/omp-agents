import { useEffect, useSyncExternalStore } from "react";
import { getJson } from "./api";
import { onStoredChange, useStoredState } from "./stored-state";
import { GLASS_TOKENS, type ThemeEntry } from "../src/shared/themes";

/** The page's color scheme: follow the OS, or pin light or dark. */
export type Theme = "system" | "light" | "dark";

export const THEMES: readonly Theme[] = ["system", "light", "dark"];

const THEME_KEY = "omp-agents.theme";
/** The id of the dashboard theme drawn over the scheme, a directory in `~/.omp/agent/dashboard-themes/`; absent for none. */
const CUSTOM_THEME_KEY = "omp-agents.custom-theme";
/** The last listing of the chosen dashboard theme, kept on this machine so the first paint already wears it. */
const CUSTOM_THEME_CACHE_KEY = "omp-agents.custom-theme-cache";

/** A dashboard theme as {@link applyStoredTheme} draws it. */
export type AppliedTheme = Extract<ThemeEntry, { ok: true }>;

const OS_DARK = "(prefers-color-scheme: dark)";
/** How often the page reads the themes again while one is chosen or listed, so an agent's edit shows without a reload. */
const POLL_MS = 4000;

const themeOf = (stored: string | null): Theme => THEMES.find(theme => theme === stored) ?? "system";

function cachedTheme(id: string): AppliedTheme | null {
	try {
		const cached: unknown = JSON.parse(localStorage.getItem(CUSTOM_THEME_CACHE_KEY) ?? "null");
		return cached && typeof cached === "object" && (cached as AppliedTheme).id === id ? (cached as AppliedTheme) : null;
	} catch {
		return null;
	}
}

let listed: readonly ThemeEntry[] | null = null;
let applied: AppliedTheme | null = null;
const listeners = new Set<() => void>();
const emit = (): void => listeners.forEach(listener => listener());
const subscribe = (listener: () => void): (() => void) => {
	listeners.add(listener);
	return () => listeners.delete(listener);
};

/** How many mounted lists of the themes keep them read while no theme is chosen. */
let watchers = 0;

function styleElement(): HTMLStyleElement {
	const found = document.getElementById("custom-theme");
	if (found instanceof HTMLStyleElement) return found;
	const style = document.createElement("style");
	style.id = "custom-theme";
	document.head.append(style);
	return style;
}

// The Fluid tokens switch on a `.dark` class; a dashboard theme that sets one scheme pins the page to it.
function applyStoredTheme(): void {
	const id = localStorage.getItem(CUSTOM_THEME_KEY);
	const custom = id ? cachedTheme(id) : null;
	const theme = themeOf(localStorage.getItem(THEME_KEY));
	const wantsDark = theme === "dark" || (theme === "system" && window.matchMedia(OS_DARK).matches);
	const dark = custom && !custom.light ? true : custom && !custom.dark ? false : wantsDark;
	const root = document.documentElement;
	root.classList.toggle("dark", dark);
	const style = styleElement();
	const colors = (custom && (dark ? custom.dark : custom.light)) ?? {};
	// `html:root` outranks both `:root` and `.dark` in `globals.css`.
	style.textContent = `html:root{${Object.entries(colors).map(([token, color]) => `--${token}:${color};`).join("")}}`;
	if (custom?.glass && custom.backdrop) {
		// Glass mixes the scheme's surfaces, as the theme or the app sets them, with transparency, so the backdrop shows through the panels.
		const computed = getComputedStyle(root);
		const glass = GLASS_TOKENS.map(token => `--${token}:color-mix(in srgb, ${computed.getPropertyValue(`--${token}`).trim()} 78%, transparent);`).join("");
		style.textContent += `html:root{${glass}}`;
	}
	if (applied !== custom) {
		applied = custom;
		emit();
	}
}

/** Reads the themes again, keeps the chosen one's listing, and applies it; a theme that left the directory clears the cache. */
export async function refreshThemes(): Promise<void> {
	const themes = await getJson<ThemeEntry[]>("/api/themes").catch(() => null);
	if (!themes) return;
	listed = themes;
	const id = localStorage.getItem(CUSTOM_THEME_KEY);
	const chosen = themes.find((theme): theme is AppliedTheme => theme.ok && theme.id === id);
	const cached = id ? cachedTheme(id) : null;
	if (chosen && JSON.stringify(chosen) !== JSON.stringify(cached)) localStorage.setItem(CUSTOM_THEME_CACHE_KEY, JSON.stringify(chosen));
	else if (!chosen && cached) localStorage.removeItem(CUSTOM_THEME_CACHE_KEY);
	applyStoredTheme();
	emit();
}

/** Applies the saved theme before the first render, again whenever it changes, from this page, another, the server, or an agent's edit, and follows the OS while it is `system`. */
export function startTheme(): void {
	applyStoredTheme();
	onStoredChange(THEME_KEY, applyStoredTheme);
	onStoredChange(CUSTOM_THEME_KEY, () => {
		applyStoredTheme();
		void refreshThemes();
	});
	window.matchMedia(OS_DARK).addEventListener("change", applyStoredTheme);
	void refreshThemes();
	window.setInterval(() => {
		if (document.visibilityState === "visible" && (localStorage.getItem(CUSTOM_THEME_KEY) || watchers > 0)) void refreshThemes();
	}, POLL_MS);
}

/** The saved theme and its setter, which keeps it in localStorage; {@link startTheme} applies it. */
export const useTheme = (): [Theme, (theme: Theme) => void] => useStoredState(THEME_KEY, themeOf);

/** The chosen dashboard theme's id, `""` for none, and its setter. */
export const useCustomTheme = (): [string, (id: string) => void] => useStoredState(CUSTOM_THEME_KEY, raw => raw ?? "");

/** The themes the server last listed, `null` before the first read; holding it keeps the list read every few seconds. */
export function useThemeList(): readonly ThemeEntry[] | null {
	useEffect(() => {
		watchers += 1;
		void refreshThemes();
		return () => {
			watchers -= 1;
		};
	}, []);
	return useSyncExternalStore(subscribe, () => listed);
}

/** The dashboard theme the page wears now, for its backdrop. */
export const useAppliedTheme = (): AppliedTheme | null => useSyncExternalStore(subscribe, () => applied);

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
