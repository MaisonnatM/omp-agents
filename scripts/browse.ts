#!/usr/bin/env bun
// Opens any local page in headless Chromium and records what it shows: Obscura's MCP browser refuses localhost.
// The starter kit's screenshot.ts takes the screenshot; this script adds the dashboard's sign-in and, on a smoke
// server, refuses one that no longer serves this checkout as it is now.

import { chmod, mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pageAccess } from "../src/server/auth";
import { checkServed, provenanceProblem, scriptToken, smokeTokenFile } from "./served";

const SCREENSHOT = join(import.meta.dir, "..", "templates", "omp", "agent", "scripts", "screenshot.ts");
// A smoke server's page signs in on its own with the token that server reads; --dashboard or --token signs in to any
// other one. The sign-in goes to storage-state.json in --out, which measure-layout.ts takes as --storage-state.
const USAGE =
	"Usage: bun scripts/browse.ts <url> [--dashboard] [--token <token>] [--click <text>]... [--wait <text>]... [--width 1920] [--height 1080] [--timeout <seconds, default 15>] [--out <dir>]";

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		dashboard: { type: "boolean", default: false },
		token: { type: "string" },
		click: { type: "string", multiple: true, default: [] },
		wait: { type: "string", multiple: true, default: [] },
		width: { type: "string", default: "1920" },
		height: { type: "string", default: "1080" },
		timeout: { type: "string", default: "15" },
		out: { type: "string" },
	},
});
const [address] = positionals;
if (!address) {
	console.error(USAGE);
	process.exit(1);
}
const out = resolve(values.out ?? join(import.meta.dir, "..", "tmp", "browse", new Date().toISOString().replace(/[:.]/g, "-")));
const { origin } = new URL(address);
const smokeToken = smokeTokenFile(address);
const token = values.dashboard || values.token || smokeToken ? scriptToken(values.token, smokeToken ?? undefined) : undefined;
// A smoke server serves the tree it started on: a screenshot of one started before the last edit shows the old page.
if (smokeToken && token) {
	const problem = await checkServed(origin, token).then(
		check => provenanceProblem(check.provenance),
		(error: Error) => `${smokeToken} is left from a smoke server on this port, and what answers there now is not one (${error.message}): pick another port, or delete that file for another app.`,
	);
	if (problem) {
		console.error(problem);
		process.exit(1);
	}
}
await mkdir(out, { recursive: true });

const flags = [...values.click.flatMap(text => ["--click", text]), ...values.wait.flatMap(text => ["--wait", text])];
flags.push("--width", values.width, "--height", values.height, "--timeout", values.timeout, "--out", out);
if (token) {
	const state = join(out, "storage-state.json");
	const localStorage = Object.entries(pageAccess(token)).map(([name, value]) => ({ name, value }));
	await writeFile(state, JSON.stringify({ cookies: [], origins: [{ origin, localStorage }] }), { mode: 0o600 });
	await chmod(state, 0o600);
	flags.push("--storage-state", state);
}
const run = Bun.spawn(["bun", SCREENSHOT, address, ...flags], { stdio: ["inherit", "inherit", "inherit"] });
process.exit(await run.exited);
