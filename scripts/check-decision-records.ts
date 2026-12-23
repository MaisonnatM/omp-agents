/**
 * Holds a landing to the decision records in `docs/decisions/`. An accepted record the range adds needs a
 * `## Confirmation` section, and may govern a file another accepted record governs only when it supersedes that record
 * or one of the two lists the other in `coexists`. Every accepted record's `governs` must still match a file. The
 * `.test.ts(x)` files named in the Confirmation section of each accepted record whose files the range touches must pass;
 * `--no-tests` leaves them to a full test run in the same landing, as `.omp/land.json` does.
 *
 *   bun scripts/check-decision-records.ts [--no-tests] [base]   (default: $LAND_BASE, else origin/main)
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseRecord } from "../src/decisions";
import type { DecisionRecord } from "../src/shared/models";

const DIR = "docs/decisions";
const CONFIRMATION_TEST = /`([^`\s]+\.test\.tsx?)`/g;

function git(repo: string, args: string[]): string[] {
	const done = Bun.spawnSync(["git", "-C", repo, ...args]);
	if (done.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${done.stderr.toString().trim()}`);
	return done.stdout.toString().split("\0").filter(Boolean);
}

/** The text of a record body's `## Confirmation` section, or `null` when it has none. */
function confirmation(body: string): string | null {
	const heading = /^## Confirmation[ \t]*$/m.exec(body);
	if (!heading) return null;
	const rest = body.slice(heading.index + heading[0].length);
	const next = /^## /m.exec(rest);
	return next ? rest.slice(0, next.index) : rest;
}

export interface DecisionReview {
	/** Each rule the range breaks, one line each, naming the record. */
	problems: string[];
	/** Each accepted record whose governed files the range changes, with those files. */
	touched: { record: DecisionRecord; files: string[] }[];
	/** The existing `.test.ts(x)` files the Confirmation sections of the touched records name, from the repository root. */
	tests: string[];
}

/** What the records of `repo`, as checked out, say about the changes since its merge base with `base`. */
export function reviewDecisions(repo: string, base: string, head = "HEAD"): DecisionReview {
	const dir = join(repo, DIR);
	const records = existsSync(dir) ? readdirSync(dir).filter(file => file.endsWith(".md") && file.toLowerCase() !== "readme.md").map(file => parseRecord(file, readFileSync(join(dir, file), "utf8"))) : [];
	const accepted = records.filter(record => record.status === "accepted");
	const files = git(repo, ["ls-files", "-z"]);
	const range = `${base}...${head}`;
	const changed = git(repo, ["diff", "--name-only", "--no-renames", "-z", range]);
	const added = new Set(git(repo, ["diff", "--name-only", "--no-renames", "--diff-filter=A", "-z", range, "--", DIR]));
	const globs = new Map(accepted.map(record => [record.name, record.governs.map(glob => new Bun.Glob(glob))]));
	const governs = (record: DecisionRecord, path: string) => globs.get(record.name)!.some(glob => glob.match(path));
	const governed = new Map(accepted.map(record => [record.name, files.filter(path => governs(record, path))]));
	const problems: string[] = [];

	for (const record of accepted) {
		const say = (problem: string) => problems.push(`${record.name}.md: ${problem}`);
		if (record.governs.length === 0) say("governs names no file; list the paths or globs of the files this decision covers");
		globs.get(record.name)!.forEach((glob, i) => {
			if (!files.some(path => glob.match(path))) say(`governs \`${record.governs[i]}\` matches no file; fix governs, or deprecate the record`);
		});
		if (!added.has(`${DIR}/${record.name}.md`)) continue;
		if (confirmation(record.body) === null) say("a new accepted record needs a ## Confirmation section naming the test, lint, or review that shows the code follows it");
		const own = governed.get(record.name)!;
		for (const other of accepted) {
			if (other === record || record.supersedes.includes(other.name) || record.coexists.includes(other.name) || other.coexists.includes(record.name)) continue;
			const theirs = new Set(governed.get(other.name));
			const shared = own.find(path => theirs.has(path));
			if (shared) say(`governs ${shared}, which ${other.name}.md governs too; supersede ${other.name}, list it in coexists, or narrow governs`);
		}
	}

	const touched = accepted.flatMap(record => {
		const hit = changed.filter(path => governs(record, path));
		return hit.length > 0 ? [{ record, files: hit }] : [];
	});
	const named = touched.flatMap(({ record }) => [...(confirmation(record.body) ?? "").matchAll(CONFIRMATION_TEST)].map(match => match[1]!));
	const tests = [...new Set(named)].filter(path => existsSync(join(repo, path))).sort();
	return { problems, touched, tests };
}

if (import.meta.main) {
	const args = process.argv.slice(2);
	const runTests = !args.includes("--no-tests");
	const base = args.find(arg => arg !== "--no-tests") || process.env.LAND_BASE || "origin/main";
	const repo = process.cwd();
	const { problems, touched, tests } = reviewDecisions(repo, base);
	if (touched.length > 0) console.log("This change touches files these accepted decision records govern; follow them, or supersede them in the same change:");
	for (const { record, files } of touched) console.log(`- ${record.title} (${DIR}/${record.name}.md): ${files.join(", ")}`);
	for (const problem of problems) console.error(`ERROR: ${problem}`);
	let failed = problems.length > 0;
	if (tests.length > 0 && !runTests) console.log(`Their Confirmation tests run in this landing's full test run: ${tests.join(" ")}`);
	if (tests.length > 0 && runTests) {
		console.log(`Running their Confirmation tests: ${tests.join(" ")}`);
		const run = Bun.spawnSync([process.execPath, "test", "--timeout=120000", ...tests.map(path => `./${path}`)], { cwd: repo, stdio: ["inherit", "inherit", "inherit"] });
		if (run.exitCode !== 0) {
			console.error("ERROR: a Confirmation test of a decision record this change touches fails; make the code follow the record, or supersede the record.");
			failed = true;
		}
	}
	process.exit(failed ? 1 : 0);
}
