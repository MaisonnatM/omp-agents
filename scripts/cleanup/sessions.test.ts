import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const STEM = "2026-12-01T10-00-00-000Z_01a2a3a4-b5b6-c7c8-d9d0-e1e2e3e4e5e6";
const toolResult = JSON.stringify({ type: "message", message: { role: "toolResult", content: [{ type: "text", text: "ok" }], details: { render: "x".repeat(2000) } } });
const prompt = JSON.stringify({ type: "message", message: { role: "user", content: "keep me" } });

/** An agent directory holding one session last written `ageDays` ago. */
function agentDir(ageDays: number): string {
	const dir = mkdtempSync(join(tmpdir(), "session-cleanup-"));
	dirs.push(dir);
	const bucket = join(dir, "sessions", "--repo--");
	mkdirSync(bucket, { recursive: true });
	const file = join(bucket, `${STEM}.jsonl`);
	writeFileSync(file, `${prompt}\n${toolResult}\n`);
	const at = new Date(Date.now() - ageDays * 24 * 60 * 60 * 1000);
	utimesSync(file, at, at);
	return dir;
}

/** Runs the script with a PATH that holds `lsof` but no afsctool, as on Linux or a Mac without Homebrew's afsctool. */
function run(dir: string): string {
	const proc = Bun.spawnSync([process.execPath, join(import.meta.dir, "sessions.ts"), "--apply"], { env: { PI_CODING_AGENT_DIR: dir, PATH: "/usr/sbin:/usr/bin:/bin" }, stdout: "pipe", stderr: "pipe" });
	expect(proc.stderr.toString()).toBe("");
	expect(proc.exitCode).toBe(0);
	return proc.stdout.toString();
}

// The script tells a session idle with lsof, which Windows lacks.
const unixTest = test.skipIf(process.platform === "win32");

unixTest("without afsctool, an idle session is slimmed, keeps its prompts and mtime, and stays uncompressed", () => {
	const dir = agentDir(5);
	const file = join(dir, "sessions", "--repo--", `${STEM}.jsonl`);
	const mtime = statSync(file).mtimeMs;
	expect(run(dir)).toContain("afsctool is not installed: idle sessions stay uncompressed");
	const text = readFileSync(file, "utf8");
	expect(text).toContain("keep me");
	expect(text).not.toContain('"details"');
	expect(statSync(file).mtimeMs).toBe(mtime);
});

unixTest("a session touched in the last three days stays whole, and an agent directory with no sessions is left alone", () => {
	const dir = agentDir(1);
	run(dir);
	expect(readFileSync(join(dir, "sessions", "--repo--", `${STEM}.jsonl`), "utf8")).toContain('"details"');
	rmSync(join(dir, "sessions"), { recursive: true });
	expect(run(dir)).toContain("no omp sessions");
});
