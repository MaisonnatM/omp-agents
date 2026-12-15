import { Database } from "bun:sqlite";
import { afterEach, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FoldCheckpoints, foldCode } from "./fold-checkpoints";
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
		// The older layout is written through a handle closed after, since Windows cannot delete the directory while one is open.
		const olderLayout = (file: string) => {
			const db = new Database(file);
			db.run("CREATE TABLE folds (path TEXT)");
			db.close();
		};
		for (const spoil of [(file: string) => writeFileSync(file, "not a database ".repeat(500)), olderLayout]) {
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

test("the fold code's version holds through an edit to a comment, a type, or the layout, and changes with the code", () => {
	const dir = mkdtempSync(join(tmpdir(), "omp-agents-fold-code-"));
	dirs.push(dir);
	const module = join(dir, "fold.ts");
	const versionOf = (source: string): string | null => {
		writeFileSync(module, source);
		return foldCode([module]);
	};
	const first = versionOf("/** Folds. */\nexport function fold(line: string): number {\n\treturn line.length;\n}\n");
	expect(first).toMatch(/^[0-9a-f]{64}$/);
	expect(versionOf("// Counts each line.\nexport function fold(line: string | undefined): number { return line.length }\ninterface Unused { a: 1 }\n")).toBe(first);
	expect(versionOf("export function fold(line: string): number {\n\treturn line.length + 1;\n}\n")).not.toBe(first);
	expect(foldCode([join(dir, "missing.ts")])).toBeNull();
});

test("each session directory's workspace is saved apart from the fold code's version, and replaced whole", () => {
	const file = dbFile();
	const first = new FoldCheckpoints(file, () => "v1");
	expect(first.workspaces()).toEqual(new Map());
	first.writeWorkspaces(new Map([["/c/app-wip", "/c/app"], ["/c/app", null]]));
	expect(new FoldCheckpoints(file, () => "v2").workspaces()).toEqual(new Map([["/c/app-wip", "/c/app"], ["/c/app", null]]));
	first.writeWorkspaces(new Map([["/c/other", null]]));
	expect(new FoldCheckpoints(file, () => "v1").workspaces()).toEqual(new Map([["/c/other", null]]));
});
