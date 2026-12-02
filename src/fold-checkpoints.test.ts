import { Database } from "bun:sqlite";
import { afterEach, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FoldCheckpoints } from "./fold-checkpoints";
import type { FoldCheckpoint } from "./line-reader";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const dbFile = (): string => {
	const dir = mkdtempSync(join(tmpdir(), "omp-agents-checkpoints-"));
	dirs.push(dir);
	return join(dir, "nested", "fold-checkpoints.db");
};

const checkpoint = (offset: number): FoldCheckpoint => ({ offset, head: "h", tail: "t", fold: { lines: ["a", "b"], open: { x: [1, true] } } });

test("a saved checkpoint is handed over once, and only to a store of the same fold code", () => {
	const file = dbFile();
	new FoldCheckpoints(file, () => "v1").write([["/s/a.jsonl", checkpoint(10)]], new Set(["/s/a.jsonl"]));

	const next = new FoldCheckpoints(file, () => "v1");
	expect(next.take("/s/a.jsonl")).toEqual(checkpoint(10));
	expect(next.take("/s/a.jsonl")).toBeUndefined();
	expect(new FoldCheckpoints(file, () => "v2").take("/s/a.jsonl")).toBeUndefined();
	expect(new FoldCheckpoints(file, () => null).take("/s/a.jsonl")).toBeUndefined();
});

test("a transcript no longer listed loses its checkpoint, and a later one replaces the one before", () => {
	const file = dbFile();
	new FoldCheckpoints(file, () => "v1").write([["/s/a.jsonl", checkpoint(10)], ["/s/b.jsonl", checkpoint(20)]], new Set(["/s/a.jsonl", "/s/b.jsonl"]));

	const second = new FoldCheckpoints(file, () => "v1");
	second.take("/s/a.jsonl");
	second.write([["/s/a.jsonl", checkpoint(30)]], new Set(["/s/a.jsonl"]));

	const third = new FoldCheckpoints(file, () => "v1");
	expect(third.take("/s/a.jsonl")?.offset).toBe(30);
	expect(third.take("/s/b.jsonl")).toBeUndefined();
});

test("a corrupt file, or one of an older layout, reads as empty and is started over", () => {
	const warn = spyOn(console, "warn").mockImplementation(() => {});
	try {
		for (const spoil of [(file: string) => writeFileSync(file, "not a database ".repeat(500)), (file: string) => new Database(file).run("CREATE TABLE folds (path TEXT)")]) {
			const file = dbFile();
			new FoldCheckpoints(file, () => "v1").write([["/s/a.jsonl", checkpoint(10)]], new Set(["/s/a.jsonl"]));
			rmSync(file);
			rmSync(`${file}-wal`, { force: true });
			rmSync(`${file}-shm`, { force: true });
			spoil(file);

			const store = new FoldCheckpoints(file, () => "v1");
			expect(store.take("/s/a.jsonl")).toBeUndefined();
			store.write([["/s/a.jsonl", checkpoint(40)]], new Set(["/s/a.jsonl"]));
			expect(new FoldCheckpoints(file, () => "v1").take("/s/a.jsonl")?.offset).toBe(40);
		}
	} finally {
		warn.mockRestore();
	}
});
