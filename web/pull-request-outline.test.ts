import { describe, expect, test } from "bun:test";
import { pullRequestOutline } from "./pull-request-outline";

const file = (path: string, additions = 1, deletions = 0) => ({ path, additions, deletions });

describe("pullRequestOutline", () => {
	test("groups source files by their first two directories, largest first, and counts tests and generated files apart", () => {
		const outline = pullRequestOutline([file("web/components/a.tsx", 2), file("web/components/b.tsx", 3, 1), file("src/server.ts", 40), file("web/a.test.ts", 50), file("bun.lock", 900)], []);
		expect(outline.areas).toEqual([
			{ name: "src", files: 1, added: 40, removed: 0 },
			{ name: "web/components", files: 2, added: 5, removed: 1 },
		]);
		expect(outline.tiers).toEqual({ source: 3, test: 1, generated: 1 });
	});

	test("groups headlines by conventional type in a fixed order, without prefixes, merges, or repeats", () => {
		const outline = pullRequestOutline([], [{ headline: "fix(web): stop the flicker" }, { headline: "Merge branch 'main' into me/x" }, { headline: "feat!: add the outline" }, { headline: "rename a helper" }, { headline: "fix: stop the flicker" }]);
		expect(outline.themes).toEqual([
			{ label: "Added", headlines: ["Add the outline"] },
			{ label: "Fixed", headlines: ["Stop the flicker"] },
			{ label: "Changed", headlines: ["Rename a helper"] },
		]);
	});
});
