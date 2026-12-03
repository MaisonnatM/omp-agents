import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pickPastSession, sessionHeader } from "./smoke-fixture";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function sessionsDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "smoke-fixture-"));
	dirs.push(dir);
	return dir;
}

const NOW = Date.parse("2026-12-03T12:00:00Z");
const HOUR = 3_600_000;

function session(dir: string, name: string, bytes: number, writtenAgoMs: number): void {
	const file = join(dir, name);
	writeFileSync(file, "x".repeat(bytes));
	const at = (NOW - writtenAgoMs) / 1000;
	utimesSync(file, at, at);
}

describe("pickPastSession", () => {
	test("takes the newest session that stopped writing and fits the size bounds", () => {
		const dir = sessionsDir();
		session(dir, "2026-12-01T00-00-00-000Z_a.jsonl", 200_000, 48 * HOUR);
		session(dir, "2026-12-02T00-00-00-000Z_b.jsonl", 200_000, 24 * HOUR);
		session(dir, "2026-12-02T06-00-00-000Z_tiny.jsonl", 10, 20 * HOUR);
		session(dir, "2026-12-02T08-00-00-000Z_huge.jsonl", 4_000_000, 20 * HOUR);
		session(dir, "2026-12-03T11-50-00-000Z_live.jsonl", 200_000, 60_000);
		mkdirSync(join(dir, "2026-12-03T11-55-00-000Z_live"));
		expect(pickPastSession(dir, NOW)).toBe(join(dir, "2026-12-02T00-00-00-000Z_b.jsonl"));
	});

	test("answers null for a workspace with no session directory", () => {
		expect(pickPastSession(join(sessionsDir(), "missing"), NOW)).toBeNull();
	});
});

test("sessionHeader reads the id, cwd, and title omp writes first", () => {
	const file = join(sessionsDir(), "s.jsonl");
	const lines = [
		{ type: "title", v: 1, title: "Review PR 7886 comments" },
		{ type: "session", version: 3, id: "01a2", cwd: "/Users/me/code/yampa" },
		{ type: "message", message: { role: "user", content: "hi" } },
	];
	writeFileSync(file, `${lines.map(line => JSON.stringify(line)).join("\n")}\n`);
	expect(sessionHeader(file)).toEqual({ id: "01a2", cwd: "/Users/me/code/yampa", title: "Review PR 7886 comments" });
});
