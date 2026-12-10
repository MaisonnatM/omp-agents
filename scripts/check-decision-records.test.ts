import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { reviewDecisions } from "./check-decision-records";

const repos: string[] = [];

function git(repo: string, ...args: string[]): string {
	const done = Bun.spawnSync(["git", "-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...args]);
	if (done.exitCode !== 0) throw new Error(done.stderr.toString());
	return done.stdout.toString().trim();
}

function write(repo: string, path: string, text: string): void {
	mkdirSync(dirname(join(repo, path)), { recursive: true });
	writeFileSync(join(repo, path), text);
}

/** Writes an accepted record whose extra frontmatter lines are `front`. */
function record(repo: string, name: string, front: string, body = "## Confirmation\n\nReview."): void {
	write(repo, `docs/decisions/${name}.md`, `---\nstatus: accepted\ndate: ${name.slice(0, 10)}\ndecision-makers: [Ada]\n${front}\n---\n\n# Title of ${name}\n\nIn the context of…\n\n${body}\n`);
}

function commit(repo: string): string {
	git(repo, "add", "-A");
	git(repo, "commit", "--quiet", "-m", "change");
	return git(repo, "rev-parse", "HEAD");
}

/** A repository whose first commit, returned as `base`, holds `src/a.ts`, `src/b.ts`, and a record governing `src/a.ts`. */
function repoWithRecord(): { repo: string; base: string } {
	const repo = mkdtempSync(join(tmpdir(), "check-decision-records-"));
	repos.push(repo);
	git(repo, "init", "--quiet");
	write(repo, "src/a.ts", "export const a = 1;\n");
	write(repo, "src/b.ts", "export const b = 1;\n");
	record(repo, "2026-01-01-old", "governs: [src/a.ts]");
	return { repo, base: commit(repo) };
}

afterEach(() => {
	for (const repo of repos.splice(0)) rmSync(repo, { recursive: true, force: true });
});

describe("a new accepted record", () => {
	test("needs a Confirmation section", () => {
		const { repo, base } = repoWithRecord();
		record(repo, "2026-02-01-new", "governs: [src/b.ts]", "");
		commit(repo);
		expect(reviewDecisions(repo, base).problems).toEqual(["2026-02-01-new.md: a new accepted record needs a ## Confirmation section naming the test, lint, or review that shows the code follows it"]);
	});

	test("governing a file another accepted record governs fails, naming both and the file", () => {
		const { repo, base } = repoWithRecord();
		record(repo, "2026-02-01-new", "governs: [src/*.ts]");
		commit(repo);
		expect(reviewDecisions(repo, base).problems).toEqual(["2026-02-01-new.md: governs src/a.ts, which 2026-01-01-old.md governs too; supersede 2026-01-01-old, list it in coexists, or narrow governs"]);
	});

	test("may share files with a record it lists in coexists", () => {
		const { repo, base } = repoWithRecord();
		record(repo, "2026-02-01-new", "governs: [src/*.ts]\ncoexists: [2026-01-01-old]");
		commit(repo);
		expect(reviewDecisions(repo, base).problems).toEqual([]);
	});
});

test("an accepted record whose glob no longer matches a file fails", () => {
	const { repo, base } = repoWithRecord();
	unlinkSync(join(repo, "src/a.ts"));
	commit(repo);
	expect(reviewDecisions(repo, base).problems).toEqual(["2026-01-01-old.md: governs `src/a.ts` matches no file; fix governs, or deprecate the record"]);
	const skipping = Bun.spawnSync([process.execPath, join(import.meta.dir, "check-decision-records.ts"), "--no-tests", base], { cwd: repo, env: { ...process.env, LAND_BASE: "" } });
	expect(skipping.stderr.toString()).toContain("ERROR: 2026-01-01-old.md: governs");
	expect(skipping.exitCode).toBe(1);
});

test("a change to governed files lists the record and runs its Confirmation tests, failing when they fail", () => {
	const { repo, base } = repoWithRecord();
	record(repo, "2026-01-01-old", "governs: [src/a.ts]", "## Confirmation\n\n`src/a.test.ts` and `src/missing.test.ts` check it.\n\n## Revisit when\n\n`src/b.test.ts` is unrelated.");
	write(repo, "src/a.test.ts", 'import { expect, test } from "bun:test";\ntest("a", () => expect(1).toBe(2));\n');
	write(repo, "src/b.test.ts", "");
	write(repo, "src/a.ts", "export const a = 2;\n");
	commit(repo);
	const review = reviewDecisions(repo, base);
	expect(review.touched.map(({ record, files }) => [record.name, files])).toEqual([["2026-01-01-old", ["src/a.ts"]]]);
	expect(review.tests).toEqual(["src/a.test.ts"]);

	const land = (...flags: string[]) => Bun.spawnSync([process.execPath, join(import.meta.dir, "check-decision-records.ts"), ...flags, base], { cwd: repo, env: { ...process.env, LAND_BASE: "" } });
	const failing = land();
	expect(failing.stderr.toString()).toContain("ERROR: a Confirmation test of a decision record this change touches fails");
	expect(failing.exitCode).toBe(1);
	expect(land("--no-tests").exitCode).toBe(0);
	write(repo, "src/a.test.ts", 'import { expect, test } from "bun:test";\ntest("a", () => expect(1).toBe(1));\n');
	commit(repo);
	expect(land().exitCode).toBe(0);
}, 20_000);
