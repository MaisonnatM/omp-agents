import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { lossesOfUpdate, PATCH_LOSSES, PATCHES_DIR } from "./patches";

test("an update names what it stops only while no patch is ported to the new version", () => {
	const held: Record<string, string[]> = { "1.0.0": ["omp-1.0.0-paid-cursor-fallback.patch", "omp-1.0.0-slim-get-state.patch"], "1.1.0": ["omp-1.1.0-slim-get-state.patch"] };
	const patches = (version: string) => held[version] ?? [];
	expect(lossesOfUpdate("1.0.0", "1.2.0", patches)).toEqual(["the paid fallback model"]);
	expect(lossesOfUpdate("1.0.0", "1.1.0", patches)).toEqual([]);
	expect(lossesOfUpdate("0.9.0", "1.2.0", patches)).toEqual([]);
});

test("every patch says what stops working without it", () => {
	const names = readdirSync(PATCHES_DIR).flatMap(file => /^omp-\d+\.\d+\.\d+-(.+)\.patch$/.exec(file)?.[1] ?? []);
	expect(names.filter(name => !(name in PATCH_LOSSES))).toEqual([]);
});
