#!/usr/bin/env bun
// Opens a page in headless Chromium, any repository's local dev server included, and records what it shows:
// Obscura's MCP browser refuses localhost, and the chrome-devtools MCP server may be turned off.
// The versioned import makes Bun install playwright-core on first run outside a project, as measure-layout.ts does.
// omp-agents' scripts/browse.ts runs it after signing in to its dashboard and checking what a smoke server serves.

import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright-core@1.65.1";

const USAGE = `Usage: bun screenshot.ts <url> [--click <text>]... [--wait <text>]... [--width 1920] [--height 1080] [--storage-state <file>] [--timeout <seconds, default 15>] [--out <dir>]

Writes screenshot.png, text.txt, and problems.txt (console errors, page errors, failed requests, HTTP errors) to --out,
by default a new directory under the system temp directory, and prints their paths.
For a before and after pair, run it twice with the same url, --click, --wait, --width, and --height.`;

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		click: { type: "string", multiple: true, default: [] },
		wait: { type: "string", multiple: true, default: [] },
		width: { type: "string", default: "1920" },
		height: { type: "string", default: "1080" },
		"storage-state": { type: "string" },
		timeout: { type: "string", default: "15" },
		out: { type: "string" },
		help: { type: "boolean", short: "h", default: false },
	},
});
const [address] = positionals;
if (values.help || !address) {
	console.log(USAGE);
	process.exit(values.help ? 0 : 2);
}
const timeout = Number(values.timeout) * 1000;
const viewport = { width: Number(values.width), height: Number(values.height) };
const out = resolve(values.out ?? join(tmpdir(), `screenshot-${new Date().toISOString().replace(/[:.]/g, "-")}`));
await mkdir(out, { recursive: true });

const problems: string[] = [];
const browser = await chromium.launch();
try {
	const context = await browser.newContext({ viewport, storageState: values["storage-state"] });
	const tab = await context.newPage();
	tab.on("console", message => {
		if (message.type() === "error" || message.type() === "warning") problems.push(`console ${message.type()}: ${message.text()}`);
	});
	tab.on("pageerror", error => problems.push(`page error: ${error.message}`));
	tab.on("requestfailed", request => problems.push(`request failed: ${request.method()} ${request.url()} ${request.failure()?.errorText ?? ""}`));
	tab.on("response", response => {
		if (response.status() >= 400) problems.push(`HTTP ${response.status()}: ${response.request().method()} ${response.url()}`);
	});

	await tab.goto(address, { waitUntil: "load", timeout });
	for (const text of values.click) await tab.getByText(text, { exact: true }).first().click({ timeout });
	for (const text of values.wait) await tab.getByText(text, { exact: true }).first().waitFor({ state: "visible", timeout });
	await tab.screenshot({ path: join(out, "screenshot.png"), animations: "disabled", caret: "hide" });
	const text = await tab.locator("body").innerText();
	await writeFile(join(out, "text.txt"), text);
	await writeFile(join(out, "problems.txt"), problems.join("\n"));
	console.log(`${await tab.title()} — ${tab.url()} at ${viewport.width}×${viewport.height}`);
	console.log(`${out}/screenshot.png`);
	console.log(`${out}/text.txt (${text.length} characters)`);
	console.log(problems.length ? `${problems.length} problems:\n${problems.join("\n")}` : "no console errors or failed requests");
} finally {
	await browser.close();
}
