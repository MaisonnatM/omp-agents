import { describe, expect, test } from "bun:test";
import { join } from "node:path";

type Contract = { goal: string; constraints: string[]; files_to_change: string[]; test_first: string | null; done_when: string[] };
type ToolRun = { name: string; input: Record<string, unknown>; ok: boolean };
type BranchCommit = { sha: string; files: string[] };
type CiLocal = { failing: string[]; commands: string[]; unmapped: string[] };
// Imported by path, not statically: a static import pulls the extension into `tsc`, where its `@oh-my-pi/pi-coding-agent` import does not resolve.
const extension: {
	toolRuns(entries: readonly { type: string; message?: object }[]): ToolRun[];
	declaredChecks(landJson: string | undefined): string[][];
	isCheckCommand(words: string[], declared: string[][]): boolean;
	verificationRefusal(stage: string, runs: ToolRun[], declared: string[][]): string | undefined;
	parseBranchLog(stdout: string): BranchCommit[];
	testFirstRefusal(contract: Contract, commits: BranchCommit[], base: string): string | undefined;
	batchRefusal(stage: string, batched: string[]): string | undefined;
	ciLocal(ciLocalJson: string | undefined, failing: string[]): CiLocal;
	pushRefusal(runs: ToolRun[], declared: string[][], ci: CiLocal): string | undefined;
} = await import(join(import.meta.dir, "agent/extensions/ship.ts"));
const { toolRuns, declaredChecks, isCheckCommand, verificationRefusal, parseBranchLog, testFirstRefusal, batchRefusal, ciLocal, pushRefusal } = extension;

const bash = (command: string, ok = true, input: Record<string, unknown> = {}): ToolRun => ({ name: "bash", input: { command, ...input }, ok });
const edit: ToolRun = { name: "edit", input: {}, ok: true };
const LAND = JSON.stringify({ checks: ["git diff --quiet \"$LAND_BASE\" HEAD -- CHANGELOG.md && { echo x; exit 1; } || true", "bun scripts/check-test-edits.ts", ["bun test", "bun run typecheck"]] });

describe("verified stages", () => {
	test("refuses draft_pr and ready_gate with no passing check after the last edit", () => {
		for (const stage of ["draft_pr", "ready_gate"]) {
			expect(verificationRefusal(stage, [], [])).toContain(`${stage} is not recorded`);
			expect(verificationRefusal(stage, [bash("bun test"), edit], [])).toContain("since the last `edit` call");
		}
	});

	test("allows a stage once a check exits 0 after the last edit", () => {
		expect(verificationRefusal("draft_pr", [edit, bash("bun test")], [])).toBeUndefined();
		expect(verificationRefusal("ready_gate", [edit, bash("cd /repo && bun run typecheck")], [])).toBeUndefined();
	});

	test("a failing, backgrounded, or unrelated command does not count", () => {
		expect(verificationRefusal("draft_pr", [edit, bash("bun test", false)], [])).toBeDefined();
		expect(verificationRefusal("draft_pr", [edit, bash("bun test", true, { async: true })], [])).toBeDefined();
		expect(verificationRefusal("draft_pr", [edit, bash("cat foo.test.ts")], [])).toBeDefined();
	});

	test("a task call, even a failed one, counts as an edit", () => {
		expect(verificationRefusal("draft_pr", [bash("bun test"), { name: "task", input: {}, ok: false }], [])).toContain("`task`");
	});

	const run = (name: string, input: Record<string, unknown>): ToolRun => ({ name, input, ok: true });
	const reviewers = { tasks: [{ agent: "thermonuclear-reviewer", task: "review" }, { agent: "interface-reviewer", task: "review" }] };

	test("a call that cannot change the checkout keeps the passing check: a temp or internal-URL write, a job kill, a read-only review", () => {
		for (const call of [run("write", { path: "/tmp/pr-body.md", content: "x" }), run("write", { path: "local://pr-body.md", content: "x" }), run("write", { path: "proc://sh-3/kill", content: "" }), run("edit", { input: "@@:open /tmp/notes.md\n@@:find\na\n@@:rep\nb" }), run("task", reviewers), { name: "task", input: reviewers, ok: false }]) {
			expect(verificationRefusal("ready_gate", [edit, bash("bun test"), call], [])).toBeUndefined();
		}
	});

	test("a write in the checkout, a patch naming a checkout file, or a task with an editing agent voids the check", () => {
		for (const call of [run("write", { path: ".changeset/fix.md", content: "x" }), run("edit", { input: "@@:open /tmp/a.md\n@@:find\na\n@@:rep\nb\n@@:open src/a.ts\n@@:find\na\n@@:rep\nb" }), run("edit", { input: "[~/code/yampa-wt/x/GLOSSARY.md#932F]\nPUT >36:\n+x" }), run("task", { tasks: [{ agent: "thermonuclear-reviewer" }, { agent: "poteto-agent-codex" }] }), run("task", { tasks: [{ task: "fix it" }] })]) {
			expect(verificationRefusal("ready_gate", [bash("bun test"), call], [])).toContain(`since the last \`${call.name}\` call`);
		}
	});

	test("the refusal names the repository's declared checks", () => {
		expect(verificationRefusal("draft_pr", [edit], declaredChecks(LAND))).toContain("`bun test`, `bun run typecheck`");
	});
});

describe("same batch", () => {
	test("refuses a stage called in the same batch as a check, naming it", () => {
		expect(batchRefusal("ready_gate", ["bun test"])).toContain("same batch as `bun test`");
		expect(batchRefusal("draft_pr", [])).toBeUndefined();
	});
});

describe("Fix CI push", () => {
	const MAP = JSON.stringify({ "^lint$": ["bun run lint", "bun  run typecheck"], "^run-tests$": "bun run test:agent", "(": "never" });
	const failing = ["lint", "run-tests", "e2e"];
	const mapped = ciLocal(MAP, failing);

	test("maps each failing check by its case-insensitive patterns, once per command, and lists the checks no pattern matches", () => {
		expect(mapped).toEqual({ failing, commands: ["bun run lint", "bun run typecheck", "bun run test:agent"], unmapped: ["e2e"] });
		expect(ciLocal(MAP, ["LINT"]).commands).toEqual(["bun run lint", "bun run typecheck"]);
		expect(ciLocal("not json", ["lint"])).toEqual({ failing: ["lint"], commands: [], unmapped: ["lint"] });
	});

	test("with a mapping, waits for every mapped command after the last edit, and an unrelated passing test does not count", () => {
		expect(pushRefusal([edit, bash("bun test")], [], mapped)).toContain("`bun run lint`, `bun run typecheck`, `bun run test:agent` did not pass");
		expect(pushRefusal([bash("bun run lint && bun run typecheck && bun run test:agent"), edit], [], mapped)).toContain("since the last `edit` call");
		expect(pushRefusal([edit, bash("bun run lint"), bash("bun run typecheck", false), bash("bun run test:agent", true, { async: true })], [], mapped)).toContain("`bun run typecheck`, `bun run test:agent` did not pass");
		expect(pushRefusal([edit, bash("bun run lint:fix")], [], ciLocal(MAP, ["lint"]))).toContain("`bun run lint`, `bun run typecheck` did not pass");
	});

	test("the mapped commands passing unlock it, wrapped or with arguments, and the refusal names the unmapped checks", () => {
		expect(pushRefusal([edit, bash("cd web && timeout 600 bun run lint src"), bash("python3 heavy.py 'bun run typecheck'"), bash("bun run test:agent x.test.ts")], [], mapped)).toBeUndefined();
		expect(pushRefusal([edit], [], mapped)).toContain("No entry maps `e2e`");
	});

	test("without a mapping, any passing check unlocks it, and the refusal warns", () => {
		expect(pushRefusal([edit, bash("bun test")], [], ciLocal(undefined, failing))).toBeUndefined();
		expect(pushRefusal([edit], [], ciLocal(undefined, failing))).toContain("Warning: no entry of .omp/ci-local.json maps the failing checks `lint`, `run-tests`, `e2e`, so any passing check unlocks this push");
		expect(pushRefusal([edit], [], ciLocal(MAP, []))).toContain("Warning: the failing check names are unknown");
	});
});

describe("check commands", () => {
	const declared = declaredChecks(LAND);
	test("land.json contributes its single commands, not shell lines", () => {
		expect(declared).toEqual([["bun", "scripts/check-test-edits.ts"], ["bun", "test"], ["bun", "run", "typecheck"]]);
		expect(isCheckCommand(["true"], declared)).toBe(false);
		expect(isCheckCommand(["bun", "scripts/check-test-edits.ts"], declared)).toBe(true);
	});

	test("recognizes common test and typecheck commands", () => {
		for (const line of ["bun test x.test.ts", "bun run test:agent x", "npm test", "pnpm lint", "npx tsc --noEmit", "cargo test", "go vet ./...", "python3 -m pytest", "time bun test"]) {
			expect(isCheckCommand(line.split(" "), [])).toBe(true);
		}
		for (const line of ["bun install", "npm run build", "git status", "bun scripts/smoke.ts"]) {
			expect(isCheckCommand(line.split(" "), [])).toBe(false);
		}
	});

	test("looks through heavy.py", () => {
		expect(isCheckCommand(["python3", "/h/.omp/agent/scripts/heavy.py", "bun run typecheck && bun run lint"], [])).toBe(true);
		expect(isCheckCommand(["python3", "/h/heavy.py", "bun", "test"], [])).toBe(true);
		expect(isCheckCommand(["python3", "/h/heavy.py", "bun run build"], [])).toBe(false);
		expect(isCheckCommand(["python3", "heavy.py", "npm run lint && npm test", "2>&1"], [])).toBe(true);
	});

	test("recognizes linters, pre-commit, go-task checks, and uv run with options", () => {
		for (const line of ["actionlint .github/workflows/ci.yml", "pre-commit run --files a.py", "uv run pre-commit run --all-files", "task py:check -- a.py", "task lint", "uv run --group dev pytest -q tests/x.py", "uv run --frozen --with pytest-xdist pytest", "npx prettier --check src", "prettier -c src"]) {
			expect(isCheckCommand(line.split(" "), [])).toBe(true);
		}
		for (const line of ["pre-commit install", "uv run --group dev python x.py", "task build", "npx prettier --write src"]) {
			expect(isCheckCommand(line.split(" "), [])).toBe(false);
		}
	});
});

describe("session tool runs", () => {
	test("pairs each result with its call's arguments in result order", () => {
		const runs = toolRuns([
			{ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: "a", name: "bash", arguments: { command: "bun test" } }, { type: "toolCall", id: "b", name: "edit", arguments: {} }] } },
			{ type: "message", message: { role: "toolResult", toolCallId: "b", toolName: "edit", isError: false } },
			{ type: "custom", message: undefined },
			{ type: "message", message: { role: "toolResult", toolCallId: "a", toolName: "bash", isError: true } },
		]);
		expect(runs).toEqual([{ name: "edit", input: {}, ok: true }, { name: "bash", input: { command: "bun test" }, ok: false }]);
	});
});

describe("test first", () => {
	const contract = (test_first: string | null): Contract => ({ goal: "fix", constraints: [], files_to_change: [], test_first, done_when: ["passes"] });
	const log = "\0aaa\n\nsrc/x.test.ts\n\0bbb\n\nsrc/x.ts\nCHANGELOG.md\n";

	test("parses git log into commits oldest first", () => {
		expect(parseBranchLog(log)).toEqual([{ sha: "aaa", files: ["src/x.test.ts"] }, { sha: "bbb", files: ["src/x.ts", "CHANGELOG.md"] }]);
	});

	test("allows a branch whose test commit comes before the code", () => {
		expect(testFirstRefusal(contract("src/x.test.ts: fails on empty input"), parseBranchLog(log), "base")).toBeUndefined();
		expect(testFirstRefusal(contract("a test for the empty input"), parseBranchLog(log), "base")).toBeUndefined();
		expect(testFirstRefusal(contract("src/x.test.ts"), [{ sha: "d", files: ["README.md"] }, ...parseBranchLog(log)], "base")).toBeUndefined();
	});

	test("skips a contract without test_first", () => {
		expect(testFirstRefusal(contract(null), [{ sha: "c", files: ["src/x.ts"] }], "base")).toBeUndefined();
	});

	test("refuses a test committed with or after the code, and says how to fix", () => {
		const together = testFirstRefusal(contract("src/x.test.ts"), [{ sha: "c", files: ["src/x.test.ts", "src/x.ts"] }], "base");
		expect(together).toContain("c changes code before any commit that changes only `src/x.test.ts`");
		expect(together).toContain("git reset --soft base");
		const after = testFirstRefusal(contract("src/x.test.ts"), [{ sha: "c", files: ["src/x.ts"] }, { sha: "d", files: ["src/x.test.ts"] }], "base");
		expect(after).toContain("draft_pr is not recorded");
	});

	test("refuses a branch with no test commit", () => {
		expect(testFirstRefusal(contract("src/x.test.ts"), [{ sha: "c", files: ["src/x.ts"] }], "base")).toContain("no commit on this branch changes a test file on its own");
		expect(testFirstRefusal(contract("src/x.test.ts"), [], "base")).toContain("no commit on this branch");
	});
});
