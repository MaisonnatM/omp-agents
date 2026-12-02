import { afterAll, describe, expect, test } from "bun:test";
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type FoldCheckpoint, FoldedFile, withoutBulkyDetails } from "./line-reader";

const dirs: string[] = [];
afterAll(() => {
	for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** A fold that keeps every line it was given, and counts the lines this one was given itself. */
class Lines {
	readonly lines: string[] = [];
	applied = 0;
	applyLine(line: string): void {
		this.lines.push(line);
		this.applied++;
	}
	save(): string[] {
		return [...this.lines];
	}
}

/** The fold a later process restores from `saved`, and the file it resumes at the checkpoint. */
function resumed(path: string, saved: FoldCheckpoint, chunkBytes?: number): FoldedFile<Lines> {
	const fold = new Lines();
	fold.lines.push(...(saved.fold as string[]));
	return new FoldedFile(path, () => new Lines(), chunkBytes, { fold, at: saved });
}

function folded(): { path: string; file: FoldedFile<Lines> } {
	const dir = mkdtempSync(join(tmpdir(), "omp-agents-folded-"));
	dirs.push(dir);
	const path = join(dir, "file.jsonl");
	return { path, file: new FoldedFile(path, () => new Lines()) };
}

describe("FoldedFile", () => {
	test("a file that does not exist yet folds nothing, then folds each complete line once as it is appended", async () => {
		const { path, file } = folded();
		expect(await file.read()).toEqual({ readable: true, restarted: false });
		expect(file.fold.lines).toEqual([]);

		writeFileSync(path, "one\n\ntw");
		await file.read();
		expect(file.fold.lines).toEqual(["one"]);

		appendFileSync(path, "o\nthree\n");
		await file.read();
		expect(file.fold.lines).toEqual(["one", "two", "three"]);
	});

	test("a file rewritten shorter starts a fresh fold from its first line, and appends then add to that fold", async () => {
		const { path, file } = folded();
		writeFileSync(path, "old one\nold two\n");
		await file.read();
		const old = file.fold;

		writeFileSync(path, "new\n");
		expect(await file.read()).toEqual({ readable: true, restarted: true });
		expect(file.fold).not.toBe(old);
		expect([old.lines, file.fold.lines]).toEqual([["old one", "old two"], ["new"]]);

		appendFileSync(path, "next\n");
		expect(await file.read()).toEqual({ readable: true, restarted: false });
		expect(file.fold.lines).toEqual(["new", "next"]);
	});

	test("reads asked for at once fold each appended line once", async () => {
		const { path, file } = folded();
		writeFileSync(path, "a\nb\n");
		await Promise.all([file.read(), file.read(), file.read()]);
		expect(file.fold.lines).toEqual(["a", "b"]);
	});

	test("a read in small chunks folds lines across chunk edges, a line longer than a chunk whole, and leaves a trailing partial line", async () => {
		const { path } = folded();
		const file = new FoldedFile(path, () => new Lines(), 4);
		writeFileSync(path, "ab\ncdef\nabcdefghijkl\né€\npart");
		expect(await file.read()).toEqual({ readable: true, restarted: false });
		expect(file.fold.lines).toEqual(["ab", "cdef", "abcdefghijkl", "é€"]);

		appendFileSync(path, "ial\n");
		await file.read();
		expect(file.fold.lines).toEqual(["ab", "cdef", "abcdefghijkl", "é€", "partial"]);
	});

	test("a fold resumed from its checkpoint folds only the lines appended since, and ends as a fold of the whole file", async () => {
		const { path, file } = folded();
		writeFileSync(path, "one\ntwo\nthr");
		await file.read();
		const saved = (await file.checkpoint())!;
		expect(saved.offset).toBe(8);
		expect(await file.checkpoint()).toBeNull();

		appendFileSync(path, "ee\nfour\n");
		const next = resumed(path, saved);
		expect(await next.read()).toEqual({ readable: true, restarted: false });
		expect(next.fold.lines).toEqual(["one", "two", "three", "four"]);
		expect(next.fold.applied).toBe(2);

		const unchanged = resumed(path, (await next.checkpoint())!);
		await unchanged.read();
		expect(unchanged.fold.lines).toEqual(["one", "two", "three", "four"]);
		expect(await unchanged.checkpoint()).toBeNull();
	});

	test("a long file read in small chunks resumes at its checkpoint, and is read again from its first line once a byte near its start or its checkpoint changed", async () => {
		const { path } = folded();
		const lines = Array.from({ length: 400 }, (_, i) => `line ${String(i).padStart(4, "0")} ${"x".repeat(20)}`);
		const text = `${lines.join("\n")}\n`;
		writeFileSync(path, text);
		const file = new FoldedFile(path, () => new Lines(), 100);
		await file.read();
		const saved = (await file.checkpoint())!;

		appendFileSync(path, "after\n");
		const next = resumed(path, saved, 100);
		expect(await next.read()).toEqual({ readable: true, restarted: false });
		expect(next.fold.lines).toEqual([...lines, "after"]);

		for (const at of [10, text.length - 100]) {
			const changed = `${text.slice(0, at)}Y${text.slice(at + 1)}after\n`;
			writeFileSync(path, changed);
			const again = resumed(path, saved, 100);
			expect(await again.read()).toEqual({ readable: true, restarted: true });
			expect(again.fold.lines).toEqual(changed.trimEnd().split("\n"));
		}
	});

	test("a file truncated, or replaced, while no process watched it is folded again from its first line", async () => {
		for (const replacement of ["one\n", "uno\ntwo\nthree\n", "one\nTWO\nthree\n"]) {
			const { path, file } = folded();
			writeFileSync(path, "one\ntwo\n");
			await file.read();
			const saved = (await file.checkpoint())!;

			writeFileSync(path, replacement);
			const next = resumed(path, saved);
			expect(await next.read()).toEqual({ readable: true, restarted: true });
			expect(next.fold.lines).toEqual(replacement.trimEnd().split("\n"));
		}
	});
});

describe("withoutBulkyDetails", () => {
	const result = (toolName: string, details: object) =>
		JSON.stringify({ type: "message", message: { role: "toolResult", toolCallId: "c1", toolName, content: [{ type: "text", text: 'ok,"details":{' }], details, isError: false, timestamp: 1 } });
	const trace = { trace: "x".repeat(70_000), nested: { details: { a: 1 }, isError: true } };

	test("empties a large result's details and keeps the rest, for a tool whose details no fold reads", () => {
		const stripped = JSON.parse(withoutBulkyDetails(result("bash", trace)));
		expect(stripped.message.details).toEqual({});
		expect(stripped.message.content).toEqual([{ type: "text", text: 'ok,"details":{' }]);
		expect(stripped.message.isError).toBe(false);
	});

	test("keeps small lines, and the details of edit, write, and artifact", () => {
		const small = result("bash", { trace: "x" });
		expect(withoutBulkyDetails(small)).toBe(small);
		for (const tool of ["edit", "write", "artifact"]) expect(withoutBulkyDetails(result(tool, trace))).toBe(result(tool, trace));
	});
});
