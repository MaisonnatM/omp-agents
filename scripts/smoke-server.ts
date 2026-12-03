/**
 * Starts a smoke server on real data: rebuilds the smoke fixture for `--port`, from the live setup or, with `--snapshot`
 * or without a live omp-agents config as in CI, from the committed smoke snapshot, then serves this checkout on that port
 * with the fixture's config, data, and omp directory. See docs/agent-smoke.md#smoke-server.
 */
import { existsSync, rmSync, symlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

const USAGE = "Usage: bun scripts/smoke-server.ts --port <port> [--snapshot] [--workspace <dir>]... [--session <file.jsonl>]...";

const { values } = parseArgs({
	options: {
		port: { type: "string" },
		snapshot: { type: "boolean" },
		workspace: { type: "string", multiple: true },
		session: { type: "string", multiple: true },
		help: { type: "boolean" },
	},
});
if (values.help || !values.port || !/^\d+$/.test(values.port)) {
	console.log(USAGE);
	process.exit(values.help ? 0 : 2);
}

const root = join(import.meta.dir, "..");
// Beside the checkout: outside a temp directory such as /tmp, whose sessions the page never lists, and outside the checkout, whose workspace would claim the fixture's own omp-agents repository.
const out = join(root, "..", `oa-smoke-${values.port}`);
// A short link to it, since a session's socket lives under the config directory and macOS caps its path at 103 bytes.
const fixture = `/tmp/oa-f${values.port}`;
const pass = (flag: string, list: string[] | undefined): string[] => (list ?? []).flatMap(value => [flag, value]);
const liveConfig = join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "omp-agents");
const build =
	values.snapshot || !existsSync(liveConfig)
		? [join(root, "scripts", "smoke-snapshot.ts"), "--restore", "--out", out]
		: [join(root, "scripts", "smoke-fixture.ts"), "--out", out, ...pass("--workspace", values.workspace), ...pass("--session", values.session)];
const built = Bun.spawnSync(["bun", ...build], { stdout: "inherit", stderr: "inherit" });
if (built.exitCode !== 0) process.exit(built.exitCode ?? 1);
rmSync(fixture, { force: true });
symlinkSync(out, fixture);

const server = Bun.spawn(["bun", join(root, "src", "server.ts")], {
	cwd: root,
	env: {
		...process.env,
		PORT: values.port,
		XDG_CONFIG_HOME: join(fixture, "config"),
		XDG_DATA_HOME: join(fixture, "data"),
		PI_CODING_AGENT_DIR: join(fixture, "agent"),
		// Empty, so the page lists only the fixture's sessions, not Claude Code's or Codex's.
		CLAUDE_CONFIG_DIR: join(fixture, "claude"),
		CODEX_HOME: join(fixture, "codex"),
		GH_CONFIG_DIR: process.env.GH_CONFIG_DIR || join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "gh"),
	},
	stdio: ["inherit", "inherit", "inherit"],
});
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => server.kill(signal));
process.exit(await server.exited);
