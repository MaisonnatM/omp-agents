/**
 * The built-in Cleanup routine's command: strips and slims old omp sessions, compresses them when afsctool is
 * installed, removes worktrees nobody touched for three days, and clears caches that rebuild themselves. Each step runs
 * even when one before it failed; the run exits 1 when any failed, so the routine starts a session on its report.
 * Windows has no `lsof`, which tells an idle session or worktree from a busy one, so the run skips everything there.
 */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const home = homedir();
const agentDir = process.env.PI_CODING_AGENT_DIR ?? join(home, ".omp", "agent");
const PATH = [join(home, ".bun", "bin"), join(home, ".local", "bin"), "/opt/homebrew/bin", "/usr/local/bin", process.env.PATH, "/usr/sbin"].filter(Boolean).join(":");
const env = { ...process.env, PATH };

/** Runs one step with its output in the report; whether it exited 0. */
async function step(name: string, argv: string[], quiet = false): Promise<boolean> {
	console.log(`\n== ${name}`);
	const proc = Bun.spawn(argv, { env, stdin: "ignore", stdout: quiet ? "ignore" : "inherit", stderr: "inherit" });
	const code = await proc.exited;
	if (code !== 0) console.log(`${name} exited ${code}`);
	return code === 0;
}

async function main(): Promise<number> {
	if (process.platform === "win32") {
		console.log("Cleanup runs on macOS and Linux only: nothing was cleaned.");
		return 0;
	}
	const results: boolean[] = [];
	const omp = Bun.which("omp", { PATH });
	if (omp) results.push(await step("Strip old omp sessions", [omp, "gc", "--strip", "--blobs", "--strip-after-days", "3", "--apply"]));
	else console.log("\n== omp is not on the PATH: omp gc skipped");
	results.push(await step("Slim and compress idle sessions", [process.execPath, join(import.meta.dir, "sessions.ts"), "--apply"]));
	const afsctool = Bun.which("afsctool", { PATH });
	const archives = [join(agentDir, "session-archive"), join(agentDir, "cache", "stt-runtime")].filter(dir => existsSync(dir));
	if (afsctool && archives.length > 0) results.push(await step("Compress the session archive and speech runtime", [afsctool, "-c", "-9", ...archives], true));
	results.push(await step("Remove untouched worktrees", [process.execPath, join(import.meta.dir, "worktrees.ts"), "--apply"]));
	results.push(await step("Clear caches", ["bash", join(import.meta.dir, "caches.sh")]));
	return results.every(Boolean) ? 0 : 1;
}

process.exit(await main());
