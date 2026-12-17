import { afterAll, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(import.meta.dir, "agent", "scripts", "dashboard-api.sh");
const dirs: string[] = [];

afterAll(() => {
	for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** Runs the script with a config directory holding `files` and a `curl` that prints each of its arguments on a line. */
function run(files: Record<string, string>, ...args: string[]): { code: number; curl: string[] } {
	const root = mkdtempSync(join(tmpdir(), "dashboard-api-"));
	dirs.push(root);
	const config = join(root, "config", "omp-agents");
	mkdirSync(config, { recursive: true });
	for (const [name, text] of Object.entries(files)) writeFileSync(join(config, name), text);
	mkdirSync(join(root, "bin"));
	writeFileSync(join(root, "bin", "curl"), '#!/bin/sh\nprintf "%s\\n" "$@"\n');
	chmodSync(join(root, "bin", "curl"), 0o755);
	const env = { ...process.env, XDG_CONFIG_HOME: join(root, "config"), PATH: `${join(root, "bin")}:${process.env.PATH}` };
	const proc = Bun.spawnSync(["sh", SCRIPT, ...args], { env, stderr: "pipe" });
	return { code: proc.exitCode, curl: proc.stdout.toString().split("\n").filter(Boolean) };
}

test.if(process.platform !== "win32")("sends the token in a header to the port the running dashboard published", () => {
	const result = run({ token: "s3cret\n", "server.lock": '{"pid":1,"port":24567}' }, "/api/projects", "-X", "PUT");
	expect(result.curl).toEqual(["-sS", "-H", "Authorization: Bearer s3cret", "-X", "PUT", "http://127.0.0.1:24567/api/projects"]);
});

test.if(process.platform !== "win32")("falls back to the default port when no dashboard published one", () => {
	expect(run({ token: "s3cret" }, "/api/projects").curl.at(-1)).toBe("http://127.0.0.1:4317/api/projects");
});

test.if(process.platform !== "win32")("calls nothing without a token or a path", () => {
	for (const result of [run({}, "/api/projects"), run({ token: "s3cret" })]) {
		expect(result.code).not.toBe(0);
		expect(result.curl).toEqual([]);
	}
});
