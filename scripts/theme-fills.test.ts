import { expect, test } from "bun:test";
import { join } from "node:path";
import { renderGlobals } from "./theme-fills";

test("web/globals.css holds the theme fills its affectUI tokens give: run bun run theme when this fails", async () => {
	const root = join(import.meta.dir, "..");
	const globals = await Bun.file(join(root, "web/globals.css")).text();
	const tokens = await Bun.file(join(root, "web/affectui-tokens.css")).text();
	expect(renderGlobals(globals, tokens)).toBe(globals);
});
