import { expect, test } from "bun:test";
import { type Case, evaluate, loadCases } from "./run";

/** Cases each gate gets right today. Raise a floor when a fix lands; a drop means a rule change broke a labeled past call. */
const FLOOR: Record<string, number> = { "bash-guard": 43, "worktree-guard": 16, "untrusted-reader": 14, ship: 132, lint: 4, project: 4 };

test("each gate keeps its accuracy on the labeled past calls", async () => {
	const cases = await loadCases();
	expect(cases).toHaveLength(219);
	expect(new Set(cases.map(c => c.id)).size).toBe(cases.length);
	const { scores, mismatches } = await evaluate(cases);
	for (const s of scores) {
		const wrong = mismatches.filter(m => m.gate === s.gate).map(m => m.id);
		expect(s.cases - wrong.length, `${s.gate} mismatches: ${wrong.join(", ")}`).toBeGreaterThanOrEqual(FLOOR[s.gate] ?? s.cases);
	}
});

test("a gate's false-rejection rate is the share of the calls labeled allow that it fired on", async () => {
	const changelog = (id: string, line: string, expected: "allow" | "block"): Case => ({
		id, gate: "lint", rule: "changelog-format", tool: "write", input: { path: "CHANGELOG.md", content: `## 2026-12-14\n${line}\n` }, expected, why: "", source: "",
	});
	const { scores } = await evaluate([changelog("plain", "- A plain line.", "allow"), changelog("code", "- A `code` line.", "allow"), changelog("period", "- No period", "block")]);
	expect(scores).toEqual([expect.objectContaining({ gate: "lint", truePositives: 1, falsePositives: 1, falseNegatives: 0, falseRejection: 0.5 })]);
});
