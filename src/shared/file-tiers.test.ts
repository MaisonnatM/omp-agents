import { describe, expect, test } from "bun:test";
import { sourceLines, tierGroups, tierHeads } from "./file-tiers";

describe("tierHeads", () => {
	test("heads the first file of each tier with its size", () => {
		const files = [{ path: "src/a.ts" }, { path: "src/b.ts" }, { path: "src/a.test.ts" }, { path: "bun.lock" }];
		expect([...tierHeads(tierGroups(files))]).toEqual([
			["src/a.ts", { tier: "source", size: 2 }],
			["src/a.test.ts", { tier: "test", size: 1 }],
			["bun.lock", { tier: "generated", size: 1 }],
		]);
	});

	test("heads nothing when every file is in one tier", () => {
		expect(tierHeads(tierGroups([{ path: "src/a.ts" }, { path: "src/b.ts" }])).size).toBe(0);
	});
});

describe("sourceLines", () => {
	test("counts source files alone and every file in one pass", () => {
		const files = [
			{ path: "src/a.ts", added: 10, removed: 2 },
			{ path: "src/a.test.ts", added: 5, removed: null },
			{ path: "bun.lock", added: 100, removed: 40 },
		];
		expect(sourceLines(files)).toEqual({ source: { added: 10, removed: 2 }, all: { added: 115, removed: 42 } });
	});
});
