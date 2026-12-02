import { expect, test } from "bun:test";
import { patchedTests } from "./omp-patch";

test("the tests a patch adds or changes, per package, once each", () => {
	const first = [
		"diff --git a/packages/ai/src/usage.ts b/packages/ai/src/usage.ts",
		"diff --git a/packages/ai/test/cursor-usage.test.ts b/packages/ai/test/cursor-usage.test.ts",
		"diff --git a/packages/coding-agent/test/tools/tool-commands.test.ts b/packages/coding-agent/test/tools/tool-commands.test.ts",
	].join("\n");
	const second = [
		"diff --git a/docs/settings.md b/docs/settings.md",
		"diff --git a/packages/ai/test/cursor-usage.test.ts b/packages/ai/test/cursor-usage.test.ts",
		"diff --git a/packages/ai/test/fixtures/data.json b/packages/ai/test/fixtures/data.json",
	].join("\n");
	expect(Object.fromEntries(patchedTests([first, second]))).toEqual({
		"packages/ai": ["test/cursor-usage.test.ts"],
		"packages/coding-agent": ["test/tools/tool-commands.test.ts"],
	});
});
