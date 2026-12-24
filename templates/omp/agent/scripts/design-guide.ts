#!/usr/bin/env bun
// Reads and extends a project's design guide: `.omp/design/guide.md` and the example screens beside it.
// A guide git does not track lives in the main checkout, so every worktree of the repository reads and extends the same one.

import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import { parseArgs } from "node:util";

const USAGE = `Usage: bun design-guide.ts show [--project <path>]
       bun design-guide.ts add --verdict accepted|rejected --image <file> --surface <name> --quote <the user's words> --lesson <rule> [--guess] [--project <path>]
       bun design-guide.ts source --url <address or image> --name <name> --likes <what the user likes in it> [--guess] [--project <path>]

show prints the project's guide, its sources, and the full path of each example image.
add copies the image into the guide's examples and records the user's verdict on it.
source records a site, app, or image the user named as a model, once per address.
--guess marks a lesson or a like the user did not say himself.
--project is any path inside the project, the current directory by default.`;

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		project: { type: "string", default: "." },
		verdict: { type: "string" },
		image: { type: "string" },
		surface: { type: "string" },
		quote: { type: "string" },
		lesson: { type: "string" },
		url: { type: "string" },
		name: { type: "string" },
		likes: { type: "string" },
		guess: { type: "boolean", default: false },
		help: { type: "boolean", short: "h", default: false },
	},
});

function fail(message: string): never {
	console.error(message);
	process.exit(1);
}

/** The checkout whose guide `path` reads: its own when it holds one, such as a committed guide, else the main checkout, whose untracked files its linked worktrees lack. */
function guideCheckout(path: string): string {
	const git = spawnSync("git", ["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"], { cwd: resolve(path), encoding: "utf8" });
	if (git.status !== 0) fail(`${resolve(path)} is not in a git repository, so it has no design guide.`);
	const [top, common] = git.stdout.split("\n") as [string, string];
	return existsSync(join(top, ".omp", "design", "guide.md")) ? top : dirname(common);
}

const [command] = positionals;
if (values.help || (command !== "show" && command !== "add" && command !== "source")) {
	console.log(USAGE);
	process.exit(values.help ? 0 : 2);
}

const dir = join(guideCheckout(values.project), ".omp", "design");
const guide = join(dir, "guide.md");
const examples = join(dir, "examples.md");
const sources = join(dir, "sources.md");
const line = (text: string) => text.replace(/\s+/g, " ").trim();
const guessed = values.guess ? " (guess)" : "";
/** An address as compared with another: without its protocol, `www.`, tracking parameters, or trailing slash. Other parameters stay, since a Figma link names its frame in one. */
const address = (url: string) => url.trim().replace(/^https?:\/\/(www\.)?/i, "").replace(/([?&])(?:(?:utm_\w+|ref)=[^&#]*&?)+/gi, "$1").replace(/[?&]$/, "").replace(/\/+(?=$|\?)/, "");

if (command === "show") {
	if (!existsSync(guide)) fail(`No design guide at ${guide}. Write one with the user before you judge or design by it.`);
	console.log(`# ${guide}\n\n${readFileSync(guide, "utf8").trim()}`);
	if (existsSync(sources)) console.log(`\n${readFileSync(sources, "utf8").trim()}`);
	if (existsSync(examples)) console.log(`\n${readFileSync(examples, "utf8").trim().replaceAll("](examples/", `](${dir.replaceAll(sep, "/")}/examples/`)}`);
} else if (command === "source") {
	const { url, name, likes } = values;
	if (!url || !name || !likes) fail(USAGE);
	const before = existsSync(sources) ? readFileSync(sources, "utf8").trimEnd() : "# Sources\n\nWhat the user named as a model, and what he likes in it.\n";
	const known = before.split("\n").find(entry => address(/<([^>]+)>/.exec(entry)?.[1] ?? "") === address(url));
	if (known) {
		console.log(`Already there: ${known}`);
	} else {
		mkdirSync(dir, { recursive: true });
		writeFileSync(sources, `${before}\n- ${line(name)} <${url.trim()}>: ${line(likes)}${guessed}\n`);
		console.log(sources);
	}
} else {
	const { verdict, image, surface, quote, lesson } = values;
	if (!verdict || !image || !surface || !quote || !lesson) fail(USAGE);
	if (verdict !== "accepted" && verdict !== "rejected") fail(`--verdict is accepted or rejected, not ${verdict}.`);
	const source = resolve(image);
	if (!existsSync(source)) fail(`No image at ${source}.`);
	const slug = `${surface}-${basename(source, extname(source))}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
	let name = `${verdict}-${slug}${extname(source)}`;
	for (let copy = 2; existsSync(join(dir, "examples", name)); copy++) name = `${verdict}-${slug}-${copy}${extname(source)}`;
	mkdirSync(join(dir, "examples"), { recursive: true });
	copyFileSync(source, join(dir, "examples", name));
	const before = existsSync(examples) ? readFileSync(examples, "utf8").trimEnd() : "# Examples\n\nThe user's own verdicts, newest last.";
	writeFileSync(examples, `${before}\n\n## ${verdict === "accepted" ? "Accepted" : "Rejected"}: ${line(surface)}\n\n- Image: [${name}](examples/${name})\n- He said: "${line(quote)}"\n- Lesson${guessed}: ${line(lesson)}\n`);
	console.log(join(dir, "examples", name));
}
