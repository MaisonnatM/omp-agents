import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { flushJsonFiles } from "../fs";
import { SessionEnds } from "./session-ends";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fileIn(): string {
	const dir = mkdtempSync(join(tmpdir(), "omp-agents-session-ends-"));
	dirs.push(dir);
	return join(dir, "omp-agents", "session-ends.json");
}

describe("SessionEnds", () => {
	test("why a session ended survives a restart, and a session that runs again forgets it", () => {
		const path = fileIn();
		const ends = new SessionEnds(path);
		ends.record("a", "idle");
		ends.record("b", "user");
		flushJsonFiles();
		const restarted = new SessionEnds(path);
		expect(restarted.of("a")).toBe("idle");
		restarted.running(new Set(["a"]));
		flushJsonFiles();
		expect(new SessionEnds(path).of("a")).toBeNull();
		expect(new SessionEnds(path).of("b")).toBe("user");
	});

	test("a cause recorded while the session is still listed as running stays once it leaves", () => {
		const ends = new SessionEnds(fileIn());
		ends.running(new Set(["a"]));
		ends.record("a", "merge");
		ends.running(new Set(["a"]));
		ends.running(new Set());
		expect(ends.of("a")).toBe("merge");
		ends.running(new Set(["a"]));
		expect(ends.of("a")).toBeNull();
	});

	test("a second end of the same session replaces the first", () => {
		const ends = new SessionEnds(fileIn());
		ends.record("a", "idle");
		ends.record("a", "self");
		expect(ends.of("a")).toBe("self");
	});
});
