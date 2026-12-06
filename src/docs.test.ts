import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { CONTROLS } from "./shared/activity";
import { checkDecisions } from "../templates/omp/agent/skills/decision-records/check";

const root = join(import.meta.dir, "..");
const scan = (patterns: string[]) => patterns.flatMap(pattern => [...new Bun.Glob(pattern).scanSync({ cwd: root })]).sort();
const docs = scan(["*.md", "docs/**/*.md", "templates/omp/**/*.md", ".agents/**/*.md"]);
/** The repository's own docs; the starter kit's name paths on the user's machine. */
const repoDocs = scan(["*.md", "docs/**/*.md"]);

/**
 * Agents read a whole doc or grep across one, so a large file costs every reader that opens it.
 * Split a doc that grows past this into one file per feature, as `docs/usage/` and `docs/architecture/` are.
 */
const MAX_BYTES = 32 * 1024;

describe("docs stay small enough to read whole", () => {
	test.each(docs)("%s", file => {
		const bytes = Bun.file(join(root, file)).size;
		const fix = file === "CHANGELOG.md" ? "run bun scripts/trim-changelog.ts to drop its oldest days" : `split it into files under ${MAX_BYTES} bytes`;
		expect(bytes > MAX_BYTES ? `${bytes} bytes; ${fix}` : null).toBeNull();
	});
});

/** A backticked path from the repository root, such as `web/app.tsx`; spaces, globs, and `<placeholders>` never match. */
const REPO_PATH = /`((?:src|web|desktop|scripts|templates|docs)\/[^`\s*<>{}]*)`/g;
/** Build output the checkout does not hold until a build. */
const BUILD_OUTPUT = ["desktop/dist", "desktop/release", "desktop/node_modules"];
/** A relative Markdown link outside a code span: its file, else the current file, and its anchor; a link with a scheme is not relative. */
const LINK = /\]\((?![a-z][a-z0-9+.-]*:)([^)#\s]*)(?:#([^)\s]+))?\)/g;
const CODE_SPAN = /(`+)[^`].*?\1/g;

/** `lines` with each line of a fenced code block, fences included, blanked, so a shell comment is no heading and an example no claim. */
function prose(lines: string[]): string[] {
	let fenced = false;
	return lines.map(line => {
		if (/^\s*```/.test(line)) {
			fenced = !fenced;
			return "";
		}
		return fenced ? "" : line;
	});
}

/** GitHub's heading anchors: lowercase, punctuation dropped, spaces to hyphens, repeats numbered. */
function anchorsOf(text: string): Set<string> {
	const anchors = new Set<string>();
	const seen = new Map<string, number>();
	for (const [, heading] of prose(text.split("\n")).join("\n").matchAll(/^#{1,6} (.+)$/gm)) {
		const slug = heading.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, "").replaceAll(" ", "-");
		const count = seen.get(slug) ?? 0;
		seen.set(slug, count + 1);
		anchors.add(count ? `${slug}-${count}` : slug);
	}
	return anchors;
}

const anchorCache = new Map<string, Set<string>>();
function anchorsIn(file: string): Set<string> {
	let anchors = anchorCache.get(file);
	if (!anchors) {
		anchors = anchorsOf(readFileSync(join(root, file), "utf8"));
		anchorCache.set(file, anchors);
	}
	return anchors;
}

describe("docs name files and headings that exist", () => {
	test.each(repoDocs)("%s", file => {
		const text = readFileSync(join(root, file), "utf8");
		// A deprecated decision record covers code deleted with no replacement, so its paths name files that are gone.
		const deprecated = file.startsWith("docs/decisions/") && /^---\n(?:.*\n)*?status: deprecated\n/.test(text);
		const lines = prose(text.split("\n"));
		const problems = lines.flatMap((line, i) => {
			const found: string[] = [];
			for (const [, path] of deprecated ? [] : line.matchAll(REPO_PATH)) {
				const bare = path.replace(/:\d+(?:-\d+)?$/, "");
				if (BUILD_OUTPUT.some(dir => bare === dir || bare.startsWith(`${dir}/`))) continue;
				if (!existsSync(join(root, bare))) found.push(`line ${i + 1}: \`${path}\` does not exist`);
			}
			for (const [, target, anchor] of line.replace(CODE_SPAN, "").matchAll(LINK)) {
				const linked = target ? join(dirname(file), target) : file;
				if (!existsSync(join(root, linked))) found.push(`line ${i + 1}: link to ${linked}, which does not exist`);
				else if (anchor && linked.endsWith(".md") && !anchorsIn(linked).has(anchor)) found.push(`line ${i + 1}: link to ${linked}#${anchor}, which has no such heading`);
			}
			return found;
		});
		expect(problems).toEqual([]);
	});
});

/** The index page that links each file of a docs folder; every page in the folder must appear there. */
const INDEXES: Record<string, string> = {
	"docs/usage": "docs/usage.md",
	"docs/architecture": "docs/architecture.md",
};

describe("every doc page is linked from its folder's index", () => {
	test.each(Object.entries(INDEXES))("%s", (folder, index) => {
		const linked = new Set<string>();
		for (const [, target] of readFileSync(join(root, index), "utf8").matchAll(LINK)) {
			if (target) linked.add(join(dirname(index), target));
		}
		const unlinked = scan([`${folder}/*.md`]).filter(file => !linked.has(file));
		expect(unlinked.map(file => `${file} is not linked; add a bullet for it to ${index}`)).toEqual([]);
	});
});

test("every control id has a row in docs/architecture/activity.md", () => {
	const text = readFileSync(join(root, "docs/architecture/activity.md"), "utf8");
	const missing = CONTROLS.map(control => control.id).filter(id => !text.includes(`\`${id}\``));
	expect(missing.map(id => `control \`${id}\` is not in docs/architecture/activity.md; add it to the row of the part it belongs to`)).toEqual([]);
});

/** "`Name` in `path/to/file.ext`": the name must still occur in that file; for `A.b`, its last segment. */
const NAMED_IN = /`([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)` in `((?:src|web|desktop|scripts|templates|docs)\/[^`\s*<>{}]*)`/g;

describe("docs name identifiers that still exist in the file they cite", () => {
	test.each(repoDocs)("%s", file => {
		const lines = prose(readFileSync(join(root, file), "utf8").split("\n"));
		const problems = lines.flatMap((line, i) => {
			const found: string[] = [];
			for (const [, name, path] of line.matchAll(NAMED_IN)) {
				const bare = path.replace(/:\d+(?:-\d+)?$/, "");
				const full = join(root, bare);
				if (!existsSync(full) || statSync(full).isDirectory()) continue;
				const word = name.split(".").pop() as string;
				if (!new RegExp(`(?<![\\w$])${word.replaceAll("$", "\\$")}(?![\\w$])`).test(readFileSync(full, "utf8"))) found.push(`line ${i + 1}: \`${name}\` is not in ${bare}`);
			}
			return found;
		});
		expect(problems).toEqual([]);
	});
});

test("decision records follow the decision-records skill", () => {
	expect(checkDecisions(join(root, "docs/decisions"))).toEqual([]);
});

