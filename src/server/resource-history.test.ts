import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parsePs } from "../process-census";
import type { ResourceSample } from "../shared/resources";
import { namedIn, ResourceHistory, redactCommand } from "./resource-history";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "omp-agents-resources-"));
	dirs.push(dir);
	return dir;
}

const HOUR = 3_600_000;
const NOW = Date.parse("2026-11-27T12:00:00Z");

const sample = (at: number): ResourceSample => ({
	at,
	reading: { pressure: "normal", totalBytes: 24, availableBytes: 12, swapUsedBytes: 0, swapOutBytesPerMin: 0, swapOutBytes: 0, calmTicks: 0, at },
	byClass: { session: 1, process: 0, stray: 0, mcp: 0, heavy: 0, dashboard: 2 },
	jetsam: [],
});

const report = (timestamp: string, body: unknown): string => `${JSON.stringify({ bug_type: "298", timestamp })}\n${JSON.stringify(body, null, 2)}`;

describe("ResourceHistory", () => {
	test("read answers the samples of the last hours across day files, oldest first, and skips a cut line", async () => {
		const dir = join(tempDir(), "resources");
		const history = new ResourceHistory(dir, { now: () => NOW, reportsDir: tempDir() });
		for (const at of [NOW - 30 * HOUR, NOW - 13 * HOUR, NOW - HOUR, NOW]) history.append(sample(at));
		writeFileSync(join(dir, "2026-11-27.jsonl"), `{"at":`, { flag: "a" });
		expect((await history.read(24)).map(({ at }) => at)).toEqual([NOW - 13 * HOUR, NOW - HOUR, NOW]);
		expect((await history.read(2)).map(({ at }) => at)).toEqual([NOW - HOUR, NOW]);
	});

	test("the first append of a day deletes the day files older than 14 days", () => {
		const dir = tempDir();
		writeFileSync(join(dir, "2026-11-01.jsonl"), "");
		writeFileSync(join(dir, "2026-11-20.jsonl"), "");
		new ResourceHistory(dir, { now: () => NOW, reportsDir: tempDir() }).append(sample(NOW));
		expect(readdirSync(dir).sort()).toEqual(["2026-11-20.jsonl", "2026-11-27.jsonl"]);
	});

	test("record keeps one sample a minute, each with the Jetsam events since the last kept one", async () => {
		const dir = tempDir();
		const reports = tempDir();
		const history = new ResourceHistory(dir, { now: () => NOW, reportsDir: reports });
		await history.record(sample(NOW - 120_000));
		writeFileSync(join(reports, "JetsamEvent-2026-11-27-115930.ips"), report("2026-11-27 11:59:30.00 +0000", { largestProcess: "bun", processes: [{ reason: "low-swap" }] }));
		await history.record(sample(NOW - 90_000));
		await history.record(sample(NOW - 60_000));
		await history.record(sample(NOW));
		const kept = await history.read(1);
		expect(kept.map(({ at, jetsam }) => [at, jetsam.length])).toEqual([[NOW - 120_000, 0], [NOW - 60_000, 0], [NOW, 1]]);
	});

	test("jetsamSince reads each report's time, largest process, and memory kills, newer than the time asked, and skips what it cannot read", async () => {
		const reports = tempDir();
		writeFileSync(
			join(reports, "JetsamEvent-2026-11-24-114355.ips"),
			report("2026-11-24 11:43:55.00 +0100", { largestProcess: "bun", processes: [{ reason: "low-swap" }, { reason: "idle-exit" }, { reason: "per-process-limit" }, {}] }),
		);
		writeFileSync(join(reports, "JetsamEvent-2026-11-23-095245.000.ips"), report("2026-11-23 09:52:45.00 +0100", { largestProcess: "Google Chrome", processes: [] }));
		writeFileSync(join(reports, "JetsamEvent-2026-11-25-000000.ips"), "not json\n{");
		mkdirSync(join(reports, "JetsamEvent-2026-11-26-000000.ips"));
		writeFileSync(join(reports, "Other-2026-11-25.ips"), report("2026-11-25 00:00:00.00 +0000", { largestProcess: "x", processes: [] }));
		const history = new ResourceHistory(tempDir(), { now: () => NOW, reportsDir: reports });
		const nov24 = Date.parse("2026-11-24T10:43:55Z");
		expect(await history.jetsamSince(0)).toEqual([
			{ at: Date.parse("2026-11-23T08:52:45Z"), largestProcess: "Google Chrome", killed: 0 },
			{ at: nov24, largestProcess: "bun", killed: 2 },
		]);
		expect(await history.jetsamSince(nov24)).toEqual([]);
	});

	test("jetsamSince answers none when the reports folder is missing", async () => {
		const missing = join(tempDir(), "gone");
		expect(existsSync(missing)).toBe(false);
		expect(await new ResourceHistory(tempDir(), { reportsDir: missing }).jetsamSince(0)).toEqual([]);
	});

	test("a kept line names the owners and the whole computer's processes that held the most memory, with their command lines, and read leaves them out and still reads a line written before them", async () => {
		const dir = tempDir();
		const history = new ResourceHistory(dir, { now: () => NOW, reportsDir: tempDir() });
		const table = parsePs(
			[
				"  101     1   101 1300000   0.0 Wed Dec  2 15:51:41 2026 node /opt/app/server.js --api-key sk-abcdefghijklmnopqrstu",
				"  102     1   102  650000   0.0 Wed Dec  2 15:51:41 2026 /opt/homebrew/bin/python3.14 worker.py",
				"  103   101   101   20000   0.0 Wed Dec  2 15:51:41 2026 bun run dev",
			].join("\n"),
		);
		const footprint = { owner: { kind: "heavy" as const, label: "node", pid: 101 }, memoryBytes: 1_320_000 * 1024, processCount: 2, stoppable: false };
		const file = join(dir, "2026-11-27.jsonl");
		writeFileSync(file, `${JSON.stringify(sample(NOW - HOUR))}\n`);
		history.append({ ...sample(NOW), ...namedIn([{ footprint, rows: [table.get(103)!, table.get(101)!] }], table) });
		const kept = JSON.parse(readFileSync(file, "utf8").split("\n")[1]!);
		expect(kept.owners).toEqual([
			{
				owner: footprint.owner,
				memoryBytes: footprint.memoryBytes,
				processCount: 2,
				processes: [
					{ pid: 101, memoryBytes: 1_300_000 * 1024, command: "node /opt/app/server.js --api-key …" },
					{ pid: 103, memoryBytes: 20_000 * 1024, command: "bun run dev" },
				],
			},
		]);
		expect(kept.processes.map(({ pid, command }: { pid: number; command: string }) => [pid, command])).toEqual([
			[101, "node /opt/app/server.js --api-key …"],
			[102, "/opt/homebrew/bin/python3.14 worker.py"],
			[103, "bun run dev"],
		]);
		expect(await history.read(2)).toEqual([sample(NOW - HOUR), sample(NOW)]);
	});

	test("redactCommand leaves out environment values, secret flags, URL passwords, and API keys, and cuts a long command", () => {
		expect(redactCommand("env OPENAI_API_KEY=abc HOME=/Users/me node x.js --token=t0k --password hunter2 --port 4317")).toBe(
			"env OPENAI_API_KEY=… HOME=… node x.js --token=… --password … --port 4317",
		);
		expect(redactCommand("git clone https://me:pat123@github.com/x/y ghp_abcdefghijklmnopqrstuv")).toBe("git clone https://me:…@github.com/x/y ghp-…");
		expect(redactCommand(`node ${"a".repeat(400)}`)).toHaveLength(300);
	});
});
