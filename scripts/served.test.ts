import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scriptToken, smokeTokenFile } from "./served";

describe("smokeTokenFile", () => {
	const tmp = mkdtempSync(join(tmpdir(), "served-test-"));
	const file = join(tmp, "oa-f24680", "config", "omp-agents", "token");
	mkdirSync(join(file, ".."), { recursive: true });
	writeFileSync(file, "smoke-token\n");
	afterAll(() => rmSync(tmp, { recursive: true, force: true }));

	test("finds the token of the smoke server on the address's port, so browse.ts signs in with it", () => {
		expect(smokeTokenFile("http://localhost:24680/sessions?x=1", tmp)).toBe(file);
		expect(scriptToken(undefined, file)).toBe("smoke-token");
		expect(scriptToken("given", file)).toBe("given");
	});

	test("finds none for another port or an address without one", () => {
		expect(smokeTokenFile("http://localhost:24681/", tmp)).toBeNull();
		expect(smokeTokenFile("https://example.com/", tmp)).toBeNull();
		expect(smokeTokenFile("not a url", tmp)).toBeNull();
	});
});
