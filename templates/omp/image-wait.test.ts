import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Imported by path, so the typecheck, which leaves omp's extension types out, stays off the extension's own file.
const { default: imageWait } = await import(join(import.meta.dir, "agent/extensions/image-wait.ts"));

const dir = mkdtempSync(join(tmpdir(), "image-wait-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
interface Result {
	content: { type: string; data?: string; text?: string }[];
	isError?: boolean;
}

/** A failed read of `path` in a session whose background jobs are `jobs`, after `start` ran the calls it names. */
function failedRead(path: string, { jobs = [], start = [], parent, limitMs }: { jobs?: string[]; start?: [string, string][]; parent?: string; limitMs?: number }) {
	const handlers: Record<string, (event: object, ctx: object) => unknown> = {};
	imageWait({ on: (name: string, handler: (typeof handlers)[string]) => { handlers[name] = handler; } }, limitMs);
	const ctx = { cwd: dir, getAsyncJobSnapshot: () => ({ running: jobs.map(type => ({ type })) }) };
	for (const [toolCallId, toolName] of start) handlers.tool_execution_start!({ toolCallId, toolName }, ctx);
	const result = handlers.tool_result!({ toolName: "read", toolCallId: "r", parentToolCallId: parent, input: { path }, isError: true, content: [] }, ctx) as Promise<Result | undefined>;
	return { result, end: (toolCallId: string) => handlers.tool_execution_end!({ toolCallId }, ctx) };
}

test("an image a background command writes two seconds later opens", async () => {
	const { result } = failedRead("late.png", { jobs: ["bash"] });
	setTimeout(() => writeFileSync(join(dir, "late.png"), Buffer.from(PNG, "base64")), 2_000);
	const read = await result;
	expect(read?.isError).toBe(false);
	expect(read?.content[1]?.data).toBe(PNG);
});

test("an image a command of the same response writes opens, and the wait stops when that command ends without it", async () => {
	const made = failedRead("same.png", { start: [["b", "bash"]] });
	setTimeout(() => {
		writeFileSync(join(dir, "same.png"), Buffer.from(PNG, "base64"));
		made.end("b");
	}, 300);
	expect((await made.result)?.content[1]?.data).toBe(PNG);
	const never = failedRead("never.png", { start: [["b", "bash"]] });
	setTimeout(() => never.end("b"), 300);
	expect(await never.result).toBeUndefined();
});

test("an image whose command still runs at the limit says to wait for that command", async () => {
	const read = await failedRead("slow.png", { jobs: ["bash"], limitMs: 300 }).result;
	expect(read?.isError).not.toBe(false);
	expect(read?.content[0]?.text).toContain("call `wait` until it ends");
});

test("a read of an image that was there before it started keeps its own error", async () => {
	writeFileSync(join(dir, "huge.png"), Buffer.from(PNG, "base64"));
	// A real pause: the file's change time comes from the disk's clock, which no fake timer moves.
	await Bun.sleep(20);
	expect(await failedRead("huge.png", { jobs: ["bash"], start: [["r", "read"]] }).result).toBeUndefined();
});

test("an image nobody makes fails at once", async () => {
	const started = Date.now();
	expect(await failedRead("none.png", {}).result).toBeUndefined();
	expect(await failedRead("none.png", { jobs: ["task"] }).result).toBeUndefined();
	expect(await failedRead("none.png", { start: [["cell", "eval"]], parent: "cell" }).result).toBeUndefined();
	expect(await failedRead("none.txt", { jobs: ["bash"] }).result).toBeUndefined();
	expect(Date.now() - started).toBeLessThan(150);
});
