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
	test("why a session ended survives a restart, and a resume forgets it so a later unrecorded stop shows no old cause", () => {
		const path = fileIn();
		const ends = new SessionEnds(path);
		ends.record("a", "idle", 1);
		ends.record("b", "user", 2);
		flushJsonFiles();
		const restarted = new SessionEnds(path);
		expect(restarted.of("a")).toEqual({ cause: "idle", at: 1 });
		restarted.forget(["a"]);
		flushJsonFiles();
		expect(new SessionEnds(path).of("a")).toBeNull();
		expect(new SessionEnds(path).of("b")).toEqual({ cause: "user", at: 2 });
	});

	test("a second end of the same session replaces the first", () => {
		const ends = new SessionEnds(fileIn());
		ends.record("a", "idle", 1);
		ends.record("a", "self", 5);
		expect(ends.of("a")).toEqual({ cause: "self", at: 5 });
	});
});
