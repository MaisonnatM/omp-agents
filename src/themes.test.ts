import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decodeThemes, pinnedScheme, ThemeProblem } from "./shared/themes";
import { parseThemeFile, readThemes } from "./themes";

let dir: string;
beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "themes-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

async function theme(id: string, json: unknown, files: Record<string, string> = {}): Promise<void> {
	await mkdir(join(dir, id));
	await writeFile(join(dir, id, "theme.json"), typeof json === "string" ? json : JSON.stringify(json));
	for (const [name, text] of Object.entries(files)) await writeFile(join(dir, id, name), text);
}

const problem = (json: unknown): string => {
	try {
		parseThemeFile(json);
	} catch (err) {
		if (err instanceof ThemeProblem) return err.message;
		throw err;
	}
	return "";
};

test("a color that could leave its declaration is refused", () => {
	for (const color of ["red;}body{display:none", "url(https://x.test/a.png)", '"red"', "red}"]) {
		expect(problem({ dark: { background: color } })).toContain("CSS color");
	}
	expect(parseThemeFile({ dark: { background: "oklch(0.7 0.1 250)", border: "rgb(255 255 255 / 0.08)" } })).toMatchObject({ dark: { background: "oklch(0.7 0.1 250)" } });
});

test("a token outside the list, no scheme, a backdrop outside the directory, or glass without a backdrop is refused", () => {
	expect(problem({ dark: { "font-sans": "#000" } })).toContain("not a theme color");
	expect(problem({ name: "Empty" })).toContain("Set");
	expect(problem({ dark: {}, backdrop: "../token.svg" })).toContain("backdrop");
	expect(problem({ dark: {}, backdrop: "page.html" })).toContain("backdrop");
	expect(problem({ dark: {}, glass: true })).toContain("glass");
});

test("the listing gives the backdrop's media address, names broken themes, and skips names that are not ids", async () => {
	await theme("aurora", { name: "Aurora", dark: { background: "#000" }, backdrop: "sky.svg", glass: true }, { "sky.svg": "<svg/>" });
	await theme("lost", { dark: {}, backdrop: "gone.svg" });
	await theme("bad-json", "{");
	await theme("Not An Id", { dark: {} });
	const themes = await readThemes(dir);
	// The page keeps this listing in localStorage and reads it back through the same check; before toMatchObject, which writes its matchers into the entries it checks.
	expect(decodeThemes(JSON.parse(JSON.stringify(themes)))).toEqual(themes);
	expect(themes.map(entry => entry.id)).toEqual(["aurora", "bad-json", "lost"]);
	expect(themes[0]).toMatchObject({ ok: true, name: "Aurora", backdrop: { src: expect.stringMatching(/^\/api\/media\?.*&v=\d+$/), video: false }, glass: true });
	expect(themes[1]).toMatchObject({ ok: false, problem: expect.stringContaining("not valid JSON") });
	expect(themes[2]).toMatchObject({ ok: false, problem: expect.stringContaining("gone.svg") });
});

test("a cached listing with a color that could leave its declaration is dropped", () => {
	expect(decodeThemes([{ ok: true, id: "t", name: "T", light: { background: "red}" }, dark: null, backdrop: null, glass: false }])).toBeNull();
});

test("a theme with one scheme pins the page to it", () => {
	const base = { id: "t", name: "T", backdrop: null, glass: false };
	expect(pinnedScheme({ ...base, light: {}, dark: null })).toBe("light");
	expect(pinnedScheme({ ...base, light: null, dark: {} })).toBe("dark");
	expect(pinnedScheme({ ...base, light: {}, dark: {} })).toBeNull();
});

test("no directory lists no themes", async () => {
	expect(await readThemes(join(dir, "missing"))).toEqual([]);
});
