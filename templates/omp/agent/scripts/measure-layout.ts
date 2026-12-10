#!/usr/bin/env bun
// Measures elements on a page in headless Chromium and flags edges and paddings that miss each other by a few pixels.
// The versioned import makes Bun install playwright-core on first run outside a project; 1.65.1 matches the Chromium the starter kit's browse script installs.

import { parseArgs } from "node:util";
import { chromium } from "playwright-core@1.65.1";

const USAGE = `Usage: bun measure-layout.ts <url> <selector>... [--near 8] [--tolerance 1] [--click <text>]... [--wait <text>]... [--width 1920] [--height 1080] [--storage-state <file>] [--timeout <seconds, default 15>]

Every element the selectors match (CSS or Playwright selectors, at most 20 each) is compared with the first one, the reference: put the element that is right first.
For each element it prints the border box, the first line of text, and the padding, then each edge's delta from the reference.
A delta over --tolerance and up to --near px is a near miss, flagged MISS: edges that far apart were meant to line up.
Larger deltas are layout, not misalignment, and print without a flag. Exits 1 when anything is flagged.`;

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		near: { type: "string", default: "8" },
		tolerance: { type: "string", default: "1" },
		click: { type: "string", multiple: true, default: [] },
		wait: { type: "string", multiple: true, default: [] },
		width: { type: "string", default: "1920" },
		height: { type: "string", default: "1080" },
		"storage-state": { type: "string" },
		timeout: { type: "string", default: "15" },
		help: { type: "boolean", short: "h", default: false },
	},
});
const [address, ...selectors] = positionals;
if (values.help || !address || selectors.length === 0) {
	console.log(USAGE);
	process.exit(values.help ? 0 : 2);
}
const near = Number(values.near);
const tolerance = Number(values.tolerance);
const timeout = Number(values.timeout) * 1000;

interface Measure {
	label: string;
	left: number;
	top: number;
	right: number;
	bottom: number;
	textLeft: number | null;
	textTop: number | null;
	padding: { top: number; right: number; bottom: number; left: number };
}

const EDGES = ["left", "right", "top", "bottom", "textLeft", "textTop"] as const;
const PADDINGS = ["top", "right", "bottom", "left"] as const;

const browser = await chromium.launch();
try {
	const context = await browser.newContext({
		viewport: { width: Number(values.width), height: Number(values.height) },
		storageState: values["storage-state"],
	});
	const page = await context.newPage();
	await page.goto(address, { waitUntil: "load", timeout });
	for (const text of values.click) await page.getByText(text, { exact: true }).first().click({ timeout });
	for (const text of values.wait) await page.getByText(text, { exact: true }).first().waitFor({ state: "visible", timeout });

	const measures: Measure[] = [];
	for (const selector of selectors) {
		const found = await page.locator(selector).evaluateAll(elements =>
			elements.slice(0, 20).map(element => {
				const box = element.getBoundingClientRect();
				const style = getComputedStyle(element);
				const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, { acceptNode: node => (node.textContent?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
				const text = walker.nextNode();
				let line: DOMRect | undefined;
				if (text) {
					const range = document.createRange();
					range.selectNodeContents(text);
					line = range.getClientRects()[0];
				}
				return {
					text: (element.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 30),
					left: box.left + scrollX,
					top: box.top + scrollY,
					right: box.right + scrollX,
					bottom: box.bottom + scrollY,
					textLeft: line ? line.left + scrollX : null,
					textTop: line ? line.top + scrollY : null,
					padding: {
						top: Number.parseFloat(style.paddingTop),
						right: Number.parseFloat(style.paddingRight),
						bottom: Number.parseFloat(style.paddingBottom),
						left: Number.parseFloat(style.paddingLeft),
					},
				};
			}),
		);
		if (found.length === 0) console.log(`no element matches ${selector}`);
		found.forEach(({ text, ...measure }, index) => {
			measures.push({ label: `${selector}${found.length > 1 ? ` [${index + 1}]` : ""}${text ? ` "${text}"` : ""}`, ...measure });
		});
	}
	if (measures.length < 2) {
		console.log("Need at least two elements to compare.");
		process.exit(2);
	}

	const px = (value: number) => String(Math.round(value * 100) / 100);
	const signed = (value: number) => `${value > 0 ? "+" : ""}${px(value)}`;
	const [reference] = measures;
	const misses: string[] = [];
	measures.forEach((measure, index) => {
		const text = measure.textLeft === null || measure.textTop === null ? "no text" : `text at ${px(measure.textLeft)},${px(measure.textTop)}`;
		const padding = PADDINGS.map(side => px(measure.padding[side])).join(" ");
		console.log(`${index + 1}${index === 0 ? " (reference)" : ""} ${measure.label}`);
		console.log(`   box left ${px(measure.left)} top ${px(measure.top)} right ${px(measure.right)} bottom ${px(measure.bottom)} (${px(measure.right - measure.left)}×${px(measure.bottom - measure.top)}), ${text}, padding ${padding}`);
		if (index === 0) return;
		const deltas: string[] = [];
		const compare = (name: string, value: number | null, base: number | null) => {
			if (value === null || base === null) return;
			const delta = value - base;
			const miss = Math.abs(delta) > tolerance && Math.abs(delta) <= near;
			deltas.push(`${name} ${signed(delta)}${miss ? " MISS" : ""}`);
			if (miss) misses.push(`${measure.label}: ${name} ${signed(delta)}px from ${reference.label}`);
		};
		for (const edge of EDGES) compare(edge === "textLeft" ? "text-left" : edge === "textTop" ? "text-top" : edge, measure[edge], reference[edge]);
		for (const side of PADDINGS) compare(`padding-${side}`, measure.padding[side], reference.padding[side]);
		console.log(`   vs 1: ${deltas.join(", ")}`);
	});
	console.log(misses.length === 0 ? `\nNo near miss over ${px(tolerance)}px.` : `\n${misses.length} near miss${misses.length === 1 ? "" : "es"} over ${px(tolerance)}px:\n${misses.map(miss => `- ${miss}`).join("\n")}`);
	process.exitCode = misses.length === 0 ? 0 : 1;
} finally {
	await browser.close();
}
