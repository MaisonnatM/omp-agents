import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readHeavyQueue } from "./heavy-queue";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function endedPid(): number {
	const child = Bun.spawnSync(["true"]);
	return child.pid;
}

test("lists the live holders by slot and the live waiters oldest first, leaving out files whose process ended", () => {
	const dir = mkdtempSync(join(tmpdir(), "omp-agents-heavy-queue-"));
	dirs.push(dir);
	const live = process.pid;
	const ended = endedPid();
	writeFileSync(join(dir, "slot-1"), `pid ${live}: bun run build\n`);
	writeFileSync(join(dir, "slot-0"), `pid ${ended}: vitest run\n`);
	writeFileSync(join(dir, "slot-2"), "");
	writeFileSync(join(dir, `wait-${live}`), JSON.stringify({ label: "npx vitest run", since: 2000, why: "all 3 heavy slots are busy", foreground: true }));
	writeFileSync(join(dir, `wait-${ended}`), JSON.stringify({ label: "gone", since: 1000, why: "all 3 heavy slots are busy", foreground: false }));
	writeFileSync(join(dir, `wait-${live}.tmp`), "{");
	writeFileSync(join(dir, "focused-4317"), "some-session\n");

	const queue = readHeavyQueue(dir);
	expect(queue.running).toEqual([{ pid: live, slot: 2, label: "bun run build", since: expect.any(Number) }]);
	expect(queue.waiting).toEqual([{ pid: live, label: "npx vitest run", since: 2000, why: "all 3 heavy slots are busy", foreground: true }]);
});

test("a missing directory reads as an empty queue", () => {
	expect(readHeavyQueue(join(tmpdir(), "omp-agents-heavy-queue-missing", String(process.pid)))).toEqual({ running: [], waiting: [] });
});
