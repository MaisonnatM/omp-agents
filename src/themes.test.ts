import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseTheme } from "./shared/themes";
import { readThemes } from "./themes";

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

test("a color that could leave its declaration is refused", () => {
	for (const color of ["red;}body{display:none", "url(https://x.test/a.png)", '"red"', "red}"]) {
		expect(typeof parseTheme("t", { dark: { background: color } })).toBe("string");
	}
	expect(parseTheme("t", { dark: { background: "oklch(0.7 0.1 250)", border: "rgb(255 255 255 / 0.08)" } })).toMatchObject({ dark: { background: "oklch(0.7 0.1 250)" } });
});

test("a token outside the list, no scheme, or a backdrop outside the directory is refused", () => {
	expect(parseTheme("t", { dark: { "font-sans": "#000" } })).toContain("not a theme color");
	expect(parseTheme("t", { name: "Empty" })).toContain("Set");
	expect(parseTheme("t", { dark: {}, backdrop: "../token.svg" })).toContain("backdrop");
	expect(parseTheme("t", { dark: {}, backdrop: "page.html" })).toContain("backdrop");
});

test("the listing resolves the backdrop, names broken themes, and skips names that are not ids", async () => {
	await theme("aurora", { name: "Aurora", dark: { background: "#000" }, backdrop: "sky.svg", glass: true }, { "sky.svg": "<svg/>" });
	await theme("lost", { dark: {}, backdrop: "gone.svg" });
	await theme("bad-json", "{");
	await theme("Not An Id", { dark: {} });
	const themes = await readThemes(dir);
	expect(themes.map(entry => entry.id)).toEqual(["aurora", "bad-json", "lost"]);
	expect(themes[0]).toMatchObject({ ok: true, name: "Aurora", backdrop: join(dir, "aurora", "sky.svg"), glass: true });
	expect(themes[1]).toMatchObject({ ok: false, problem: expect.stringContaining("not valid JSON") });
	expect(themes[2]).toMatchObject({ ok: false, problem: expect.stringContaining("gone.svg") });
});

test("no directory lists no themes", async () => {
	expect(await readThemes(join(dir, "missing"))).toEqual([]);
});
