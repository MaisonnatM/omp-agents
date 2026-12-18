/**
 * Starts a smoke server on real data: rebuilds the smoke fixture for `--port`, from the live setup or, with `--snapshot`
 * or without a live omp-agents config as in CI, from the committed smoke snapshot, then serves this checkout on that port
 * with the fixture's config, data, and omp directory..
 */
import { existsSync, rmSync, symlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { HOSTNAME } from "../src/server/address";

const USAGE = "Usage: bun scripts/smoke-server.ts --port <port> [--snapshot] [--workspace <dir>]... [--session <file.jsonl>]...";

/**
 * The environment the fixture build and the server get: the caller's, without the git configuration an agent harness
 * injects, such as an eval's rewrite of every remote, and with `gh` on the user's own config rather than an inherited
 * `GH_CONFIG_DIR`, which an eval may point at a signed-out fixture.
 */
export function smokeEnv(inherited: Record<string, string | undefined>, home: string): Record<string, string | undefined> {
	const env: Record<string, string | undefined> = {};
	for (const [key, value] of Object.entries(inherited)) {
		if (key === "GIT_CONFIG_COUNT" || key === "GIT_CONFIG_PARAMETERS" || /^GIT_CONFIG_(KEY|VALUE)_\d+$/.test(key)) continue;
		env[key] = value;
	}
	env.GH_CONFIG_DIR = join(inherited.XDG_CONFIG_HOME || join(home, ".config"), "gh");
	return env;
}

/** Whether something on this computer already accepts connections on `port` at the dashboard's host. */
export async function portInUse(port: number): Promise<boolean> {
	try {
		const socket = await Bun.connect({ hostname: HOSTNAME, port, socket: { data() {} } });
		socket.end();
		return true;
	} catch {
		return false;
	}
}

async function main(): Promise<void> {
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

	// Before the fixture build, which would rebuild the fixture of a smoke server already on that port under it.
	if (await portInUse(Number(values.port))) {
		console.error(`Port ${values.port} is taken (lsof -nP -iTCP:${values.port} -sTCP:LISTEN): pick another free port.`);
		process.exit(1);
	}
	const root = join(import.meta.dir, "..");
	// Beside the checkout: outside a temp directory such as /tmp, whose sessions the page never lists, and outside the checkout, whose workspace would claim the fixture's own omp-agents repository.
	const out = join(root, "..", `oa-smoke-${values.port}`);
	// A short link to it, since a session's socket lives under the config directory and macOS caps its path at 103 bytes.
	// Windows has no such cap, and creates no link without Developer Mode, so it uses the directory itself.
	const fixture = process.platform === "win32" ? out : `/tmp/oa-f${values.port}`;
	const pass = (flag: string, list: string[] | undefined): string[] => (list ?? []).flatMap(value => [flag, value]);
	const env = smokeEnv(process.env, homedir());
	const liveConfig = join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "omp-agents");
	const build =
		values.snapshot || !existsSync(liveConfig)
			? [join(root, "scripts", "smoke-snapshot.ts"), "--restore", "--out", out]
			: [join(root, "scripts", "smoke-fixture.ts"), "--out", out, ...pass("--workspace", values.workspace), ...pass("--session", values.session)];
	const built = Bun.spawnSync(["bun", ...build], { env, stdout: "inherit", stderr: "inherit" });
	if (built.exitCode !== 0) process.exit(built.exitCode ?? 1);
	if (fixture !== out) {
		rmSync(fixture, { force: true });
		symlinkSync(out, fixture);
	}

	const server = Bun.spawn(["bun", join(root, "src", "server.ts")], {
		cwd: root,
		env: {
			...env,
			PORT: values.port,
			XDG_CONFIG_HOME: join(fixture, "config"),
			XDG_DATA_HOME: join(fixture, "data"),
			PI_CODING_AGENT_DIR: join(fixture, "agent"),
			// Empty, so the page lists only the fixture's sessions, not Claude Code's or Codex's.
			CLAUDE_CONFIG_DIR: join(fixture, "claude"),
			CODEX_HOME: join(fixture, "codex"),
			// Windows ends this script without the signal below, so there the server stops when the pipe this script holds ends.
			...(process.platform === "win32" && { OMP_AGENTS_PARENT: "stdin" }),
		},
		stdio: [process.platform === "win32" ? "pipe" : "inherit", "inherit", "inherit"],
	});
	for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => server.kill(signal));
	process.exit(await server.exited);
}

if (import.meta.main) await main();
