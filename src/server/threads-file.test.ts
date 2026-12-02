import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ThreadsFile } from "./threads-file";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function threadsPath(): string {
	const dir = mkdtempSync(join(tmpdir(), "omp-agents-threads-"));
	dirs.push(dir);
	return join(dir, "omp-agents", "threads.json");
}

const link = { sessionId: "t1", parentSessionId: "p1", anchorEntryId: "a1" };

describe("ThreadsFile", () => {
	test("a recorded thread stays linked to its reply for the next server, and recording it again changes nothing", () => {
		const path = threadsPath();
		const first = new ThreadsFile(path);
		expect(first.value).toEqual([]);
		expect(first.apply(link)).toBe(true);
		expect(first.apply(link)).toBe(false);
		expect(new ThreadsFile(path).value).toEqual([link]);
	});

	test("a file with a thread missing its reply moves aside rather than being written over", () => {
		const path = threadsPath();
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, JSON.stringify({ threads: [{ sessionId: "t1", parentSessionId: "p1" }] }));
		expect(new ThreadsFile(path).value).toEqual([]);
		expect(existsSync(`${path}.invalid`)).toBe(true);
	});
});
