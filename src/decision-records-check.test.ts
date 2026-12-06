import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkDecisions } from "../templates/omp/agent/skills/decision-records/check";

/** A repository holding `src/kept.ts` with `keptName`, and one record per `[file, frontmatter lines, body]` in `docs/decisions/`. */
function repo(records: [file: string, front: string, body: string][]): { root: string; dir: string } {
	const root = mkdtempSync(join(tmpdir(), "decision-check-"));
	const dir = join(root, "docs/decisions");
	mkdirSync(dir, { recursive: true });
	mkdirSync(join(root, "src"));
	writeFileSync(join(root, "src/kept.ts"), "export const keptName = 1;\n");
	for (const [file, front, body] of records) writeFileSync(join(dir, file), `---\n${front}\ndate: ${file.slice(0, 10)}\ndecision-makers: [Ada]\n---\n\n# Title\n\n${body}\n`);
	return { root, dir };
}

describe("decision records name code that exists", () => {
	test("a current record naming a missing path or a missing name in a file fails", () => {
		const { root, dir } = repo([["2026-01-01-current.md", "status: accepted", "Lives in `src/gone.ts`; `goneName` in `src/kept.ts` and `keptName` in `src/kept.ts:1`."]]);
		expect(checkDecisions(dir, root)).toEqual([
			"2026-01-01-current.md: line 9: `src/gone.ts` does not exist; name what replaced it, or supersede or deprecate the record",
			"2026-01-01-current.md: line 9: `goneName` is not in src/kept.ts; name what replaced it, or supersede or deprecate the record",
		]);
	});

	test("a superseded or deprecated record may name code that is gone, and a fenced example is no claim", () => {
		const { root, dir } = repo([
			["2026-01-01-older.md", "status: superseded\nsuperseded-by: 2026-01-02-newer", "Lives in `src/gone.ts`."],
			["2026-01-02-newer.md", "status: accepted\nsupersedes: 2026-01-01-older", "```\n`src/example.ts`\n```"],
			["2026-01-03-removed.md", "status: deprecated", "`goneName` in `src/kept.ts`."],
		]);
		expect(checkDecisions(dir, root)).toEqual([]);
	});
});
