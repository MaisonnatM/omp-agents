#!/usr/bin/env bun
// Opens any local page in headless Chromium and records what it shows: Obscura's MCP browser refuses localhost.

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright-core";
import { scriptToken, signIn, smokeTokenFile } from "./served";

// A smoke server's page signs in on its own with the token that server reads; --dashboard signs in to any other one.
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
const timeout = Number(values.timeout) * 1000;
const viewport = { width: Number(values.width), height: Number(values.height) };
const out = values.out ?? join(import.meta.dir, "..", "tmp", "browse", new Date().toISOString().replace(/[:.]/g, "-"));
await mkdir(out, { recursive: true });

const problems: string[] = [];
const browser = await chromium.launch();
try {
	const context = await browser.newContext({ viewport });
	const smokeToken = smokeTokenFile(address);
	if (values.dashboard || smokeToken) await signIn(context, scriptToken(values.token, smokeToken ?? undefined));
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
	console.log(`${await tab.title()} — ${tab.url()}`);
	console.log(`${out}/screenshot.png`);
	console.log(`${out}/text.txt (${text.length} characters)`);
	console.log(problems.length ? `${problems.length} problems:\n${problems.join("\n")}` : "no console errors or failed requests");
} finally {
	await browser.close();
}
