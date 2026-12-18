import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

type ToolRun = { name: string; input: Record<string, unknown>; ok: boolean; fingerprint?: string };
// Imported by path, not statically: a static import pulls the extension into `tsc`, where its `@oh-my-pi/pi-coding-agent` import does not resolve.
const extension: {
	targetedChecks(targetedJson: string | undefined, files: string[]): string[];
	missingTargeted(runs: ToolRun[], targeted: string[], fingerprint?: string): string[];
	targetedNote(targeted: string[], missing: string[], unread?: boolean): string;
	verificationRefusal(stage: string, runs: ToolRun[], declared: string[][], fingerprint?: string, targeted?: string[]): string | undefined;
	declaredChecks(landJson: string | undefined): string[][];
} = await import(join(import.meta.dir, "agent/extensions/ship.ts"));
const { targetedChecks, missingTargeted, targetedNote, verificationRefusal, declaredChecks } = extension;

const bash = (command: string, ok = true, fingerprint?: string): ToolRun => ({ name: "bash", input: { command }, ok, ...(fingerprint === undefined ? {} : { fingerprint }) });
const edit: ToolRun = { name: "edit", input: { path: "src/server/wire.ts" }, ok: true };
const review: ToolRun = { name: "task", input: { tasks: [{ agent: "poteto-agent-codex" }] }, ok: true };
const AGENTS_MD = ["bun run test:agent", "bun run typecheck", "bun run lint"];

describe("targetedChecks", () => {
	const MAP = JSON.stringify({ "web/**": ["npm run test:web", "npm run lint"], "**/*.py": "uv run pytest", "**": ["npm run lint", "npm run typecheck"] });

	test("unions the commands of every glob a changed file matches, in the file's order, each once", () => {
		expect(targetedChecks(MAP, ["web/app.tsx"])).toEqual(["npm run test:web", "npm run lint", "npm run typecheck"]);
		expect(targetedChecks(MAP, ["api/main.py", "web/app.tsx"])).toEqual(["npm run test:web", "npm run lint", "uv run pytest", "npm run typecheck"]);
		expect(targetedChecks(MAP, ["README.md"])).toEqual(["npm run lint", "npm run typecheck"]);
	});

	test("names nothing without changed files, a matching glob, or a readable map", () => {
		expect(targetedChecks(MAP, [])).toEqual([]);
		expect(targetedChecks(JSON.stringify({ "src/**": "bun test" }), ["docs/a.md"])).toEqual([]);
		expect(targetedChecks(undefined, ["src/a.ts"])).toEqual([]);
		expect(targetedChecks("not json", ["src/a.ts"])).toEqual([]);
		expect(targetedChecks(JSON.stringify(["bun test"]), ["src/a.ts"])).toEqual([]);
		expect(targetedChecks(JSON.stringify({ "[": "bun test", "**": [" bun  run lint ", 3, ""] }), ["src/a.ts"])).toEqual(["bun run lint"]);
	});
});

describe("omp-agents targeted checks", () => {
	const declared = readFileSync(join(import.meta.dir, "../../.omp/targeted-checks.json"), "utf8");

	test("each kind of change needs the checks AGENTS.md asks before every finish", () => {
		for (const file of ["src/server/wire.ts", "web/components/app.tsx", "web/globals.css", "templates/omp/install.ts", "templates/omp/agent/skills/ship/SKILL.md", "scripts/browse.ts", "docs/decisions/2026-11-23-gate-eval-scores-the-gates-on-labeled-past-calls.md", "desktop/main.ts", "CHANGELOG.md"]) {
			expect({ file, checks: targetedChecks(declared, [file]) }).toEqual({ file, checks: AGENTS_MD });
		}
	});
});

describe("missingTargeted", () => {
	test("a check counts only when it ran after the last change, wrapped or with test files, and its own exit decided its line", () => {
		const runs = [bash("bun run lint"), edit, bash("cd /x && python3 ~/.omp/agent/scripts/heavy.py bun run test:agent templates/omp/ship-targeted.test.ts"), bash("bun run typecheck | tail -3")];
		expect(missingTargeted(runs, AGENTS_MD)).toEqual(["bun run typecheck", "bun run lint"]);
		expect(missingTargeted([...runs, bash("set -o pipefail; bun run typecheck | tail -3"), bash("bun run lint", false)], AGENTS_MD)).toEqual(["bun run lint"]);
		expect(missingTargeted([edit, bash("python3 ~/.omp/agent/scripts/heavy.py 'bun run typecheck && bun run lint'")], AGENTS_MD)).toEqual(["bun run test:agent"]);
	});

	test("a command named only inside another command's arguments does not count", () => {
		expect(missingTargeted([edit, bash('git commit -m "Run bun run typecheck and bun run lint"'), bash("echo bun run lint")], AGENTS_MD)).toEqual(AGENTS_MD);
	});

	test("checks before a call that left the checkout as they saw it still count, as the verification gate allows", () => {
		const runs = [edit, bash("bun run test:agent x.test.ts", true, "f1"), bash("bun run typecheck", true, "f1"), bash("bun run lint", true, "f1"), review];
		expect(missingTargeted(runs, AGENTS_MD, "f1")).toEqual([]);
		expect(missingTargeted(runs, AGENTS_MD, "f2")).toEqual(AGENTS_MD);
		expect(missingTargeted(runs, AGENTS_MD)).toEqual(AGENTS_MD);
		expect(missingTargeted([edit, bash("bun run typecheck"), edit, bash("bun run lint", true, "f1"), review], AGENTS_MD, "f1")).toEqual(["bun run test:agent", "bun run typecheck"]);
		expect(missingTargeted([edit, bash("bun run test:agent x.test.ts", true, "f1"), review, bash("bun run typecheck", true, "f1"), bash("bun run lint", true, "f1")], AGENTS_MD, "f1")).toEqual([]);
	});

	test("a check whose checkout changed with no edit-tool call after it, as by a bash write, no longer counts, nor one with no fingerprint", () => {
		const runs = [edit, bash("bun run test:agent x.test.ts", true, "f1"), bash("bun run typecheck"), bash("bun run lint", true, "f1"), bash("git checkout -- src/server/wire.ts")];
		expect(missingTargeted(runs, AGENTS_MD, "f2")).toEqual(AGENTS_MD);
		expect(missingTargeted(runs, AGENTS_MD, "f1")).toEqual(["bun run typecheck"]);
		expect(missingTargeted([edit, bash("bun run typecheck"), bash("bun run lint | tail -3; cat x"), bash("bun run test:agent x.test.ts")], AGENTS_MD)).toEqual(["bun run lint"]);
	});

	test("a command run through a wrapper counts as the command", () => {
		expect(missingTargeted([edit, bash("bunx tsc --noEmit"), bash("uv run --group dev pytest -q")], ["tsc --noEmit", "pytest"])).toEqual([]);
	});
});

describe("targetedNote", () => {
	test("names the missing checks, says when all passed or the branch was unreadable, and is empty with nothing declared", () => {
		expect(targetedNote([], [])).toBe("");
		expect(targetedNote(AGENTS_MD, [])).toContain("passed after the last change");
		const note = targetedNote(AGENTS_MD, ["bun run lint"]);
		expect(note).toContain("observed and not enforced");
		expect(note).toContain("`bun run lint` did not pass");
		expect(targetedNote([], [], true)).toContain("could not be read");
	});
});

describe("verificationRefusal with targeted checks", () => {
	const declared = declaredChecks(JSON.stringify({ checks: [["bun test --parallel=6 --timeout=20000", "bun run typecheck"]] }));
	const cases: ToolRun[][] = [[], [edit], [bash("bun run typecheck"), edit], [edit, bash("bun run lint")], [edit, bash("bun run lint | tail")], [edit, bash("./scripts/ci.sh")]];

	test("keeps every verdict, and a refusal names the targeted checks the gate counts instead of the full suite", () => {
		for (const targeted of [AGENTS_MD, ["./scripts/ci.sh"]]) {
			for (const runs of cases) {
				expect(verificationRefusal("draft_pr", runs, declared, undefined, targeted) === undefined).toBe(verificationRefusal("draft_pr", runs, declared) === undefined);
			}
		}
		const refusal = verificationRefusal("draft_pr", [edit], declared, undefined, AGENTS_MD) ?? "";
		expect(refusal).toContain("`bun run test:agent`, `bun run typecheck`, `bun run lint` from .omp/targeted-checks.json");
		expect(refusal).not.toContain("bun test --parallel");
		const unrecognized = verificationRefusal("draft_pr", [edit, bash("./scripts/ci.sh")], declared, undefined, ["./scripts/ci.sh", "bun run lint"]) ?? "";
		expect(unrecognized).toContain("`bun run lint` from .omp/targeted-checks.json");
		expect(unrecognized).not.toContain("ci.sh");
		expect(verificationRefusal("draft_pr", [edit], declared, undefined, ["./scripts/ci.sh"])).toContain("bun test --parallel=6 --timeout=20000");
	});
});
