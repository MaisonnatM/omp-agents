import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

const WINDOWS = process.platform === "win32";
/** Whether this computer lets a test make a symlink: Windows refuses one without Developer Mode. */
const canSymlink = (() => {
	const probe = mkdtempSync(join(tmpdir(), "ship-symlink-"));
	try {
		symlinkSync(join(probe, "target"), join(probe, "link"));
		return true;
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code === "EPERM") return false;
		throw err;
	} finally {
		rmSync(probe, { recursive: true, force: true });
	}
})();
const linkTest = test.skipIf(!canSymlink);
/** The directory `cd /b` moves into: Git Bash reads `/b` as drive B. */
const B = WINDOWS ? "B:\\" : "/b";
const readable = (file: string): boolean => {
	try {
		readFileSync(file);
		return true;
	} catch {
		return false;
	}
};

type Contract = { goal: string; constraints: string[]; files_to_change: string[]; test_first: string | null; done_when: string[] };
type ToolRun = { name: string; input: Record<string, unknown>; ok: boolean; checkout?: string; fingerprint?: string; beside?: true };
type Proof = { checkout: string; fingerprint: string };
type BranchCommit = { sha: string; files: string[] };
type CiLocal = { failing: string[]; commands: string[]; unmapped: string[] };
// Imported by path, not statically: a static import pulls the extension into `tsc`, where its `@oh-my-pi/pi-coding-agent` import does not resolve.
const extension: {
	toolRuns(entries: readonly { type: string; message?: object }[], proofs?: ReadonlyMap<string, Proof>, live?: ReadonlyMap<string, ToolRun>, beside?: ReadonlySet<string>): ToolRun[];
	checkedCheckout(runs: ToolRun[], declared: string[][], cwd: string): string | undefined;
	CheckBatches: new () => { called(id: string, check?: string): void; answered(id: string): void; ended(): void; beside(id: string): string[] };
	contentFingerprint(dir: string): Promise<string | undefined>;
	checkDir(input: Record<string, unknown>, declared: string[][], cwd: string): string | undefined;
	fingerprintDir(input: Record<string, unknown>, declared: string[][], cwd: string): string | undefined;
	finishedPassing(event: { isError?: boolean; details?: unknown }): boolean;
	SoloCalls: new () => { called(id: string): void; answered(id: string): boolean; ended(): void };
	ProofTracker: new () => { live: Map<string, ToolRun>; proofs: Map<string, Proof>; beside: Set<string>; called(id: string, check?: string, dir?: string): Promise<void>; answered(event: { toolCallId: string; toolName: string; input: Record<string, unknown>; isError?: boolean }): Promise<void>; ended(): void };
	declaredChecks(landJson: string | undefined): string[][];
	isCheckCommand(words: string[], declared: string[][]): boolean;
	opensLivePr(words: string[]): boolean;
	verificationRefusal(stage: string, runs: ToolRun[], declared: string[][], fingerprint?: string, targeted?: string[], formats?: string[]): string | undefined;
	parseBranchLog(stdout: string): BranchCommit[];
	testFirstRefusal(contract: Contract, commits: BranchCommit[], base: string, refused?: string, again?: string): string | undefined;
	testFirstCheck(contract: Contract, commits: BranchCommit[], base: string, changedSince: (sha: string, paths: string[]) => Promise<string[] | undefined>, refused?: string, again?: string): Promise<string | undefined>;
	proofFilesOf(changed: string[], read: (path: string) => string | undefined): string[];
	proofMixRefusal(refused: string, changed: string[], proof: string[]): string | undefined;
	shipContract(entries: readonly { type: string; customType?: string; data?: unknown }[]): { test_first: string | null } | undefined;
	batchRefusal(stage: string, batched: string[]): string | undefined;
	ciLocal(ciLocalJson: string | undefined, failing: string[]): CiLocal;
	pushRefusal(runs: ToolRun[], declared: string[][], ci: CiLocal): string | undefined;
	formatChecks(ciLocalJson: string | undefined): string[];
	formatRefusal(stage: string, runs: ToolRun[], formats: string[]): string | undefined;
} = await import(join(import.meta.dir, "agent/extensions/ship.ts"));
const { toolRuns, checkedCheckout, CheckBatches, contentFingerprint, checkDir, fingerprintDir, finishedPassing, SoloCalls, ProofTracker, declaredChecks, isCheckCommand, opensLivePr, verificationRefusal, parseBranchLog, testFirstRefusal, testFirstCheck, proofFilesOf, proofMixRefusal, shipContract, batchRefusal, ciLocal, pushRefusal, formatChecks, formatRefusal } = extension;

const bash = (command: string, ok = true, input: Record<string, unknown> = {}): ToolRun => ({ name: "bash", input: { command, ...input }, ok });
const edit: ToolRun = { name: "edit", input: {}, ok: true };
const LAND = JSON.stringify({ checks: ["git diff --quiet \"$LAND_BASE\" HEAD -- CHANGELOG.md && { echo x; exit 1; } || true", "bun scripts/check-test-edits.ts", ["bun test", "bun run typecheck"]] });

describe("format checks before draft_pr and ready_gate", () => {
	// yampa's map: its CI `lint` job runs prettier, which failed #8260, #8263 and #8270 after only vitest and tsc passed locally.
	const YAMPA = JSON.stringify({ "^lint$": ["pre-commit run --all-files", "npm run lint", "npm run format:check", "npm run typecheck"], "^run-tests$": "npm run test" });

	test("finds only the mapped commands that check formatting", () => {
		expect(formatChecks(YAMPA)).toEqual(["npm run format:check"]);
		expect(formatChecks(JSON.stringify({ fmt: ["npx prettier --check .", "cargo fmt --check", "bun run check:format", "dprint check"], write: ["prettier --write .", "cargo fmt", "npm run format"] }))).toEqual(["npx prettier --check .", "cargo fmt --check", "bun run check:format", "dprint check"]);
		expect(formatChecks(undefined)).toEqual([]);
		expect(formatChecks("not json")).toEqual([]);
	});

	test("refuses a stage whose tests and typecheck passed until the format check passes after the last edit", () => {
		const formats = formatChecks(YAMPA);
		for (const stage of ["draft_pr", "ready_gate"]) {
			const refusal = formatRefusal(stage, [edit, bash("cd front && npx vitest run a.test.tsx"), bash("npx tsc --noEmit -p .")], formats);
			expect(refusal).toContain(`${stage} is not recorded`);
			expect(refusal).toContain("`npm run format:check`");
		}
		expect(formatRefusal("draft_pr", [bash("cd front && npm run format:check"), edit], formats)).toContain("since the last `edit` call");
	});

	test("a mapped format check after the tests keeps their pass, while a formatter that writes files voids it and names itself", () => {
		const formats = formatChecks(YAMPA);
		const tests = bash("cd front && npx vitest run __tests__/a/");
		expect(verificationRefusal("draft_pr", [edit, tests, bash("cd front && npm run format:check 2>&1 | tail -3")], [], undefined, [], formats)).toBeUndefined();
		for (const command of ["cd front && npx prettier --write .", "cd front && npm run format"]) {
			const refusal = verificationRefusal("draft_pr", [edit, tests, bash(command)], [], undefined, [], formats);
			expect(refusal).toContain(`the bash call \`${command}\` after it cancelled that pass`);
			expect(refusal).not.toContain("Run each check alone");
		}
		expect(verificationRefusal("draft_pr", [edit, { ...tests, beside: true }, bash("cd front && npm run format")], [], undefined, [], formats)).toContain("Run each check alone");
		expect(formatRefusal("draft_pr", [edit, bash("cd front && npm run format:check", false)], formats)).toContain("`npm run format:check`");
		expect(formatRefusal("draft_pr", [edit, bash("cd front && npm run format:check 2>&1 && echo ok")], formats)).toBeUndefined();
	});

	test("a check counts only where its own exit code decides the bash line's", () => {
		const formats = ["npm run format:check"];
		const refused = (command: string) => formatRefusal("draft_pr", [edit, bash(command)], formats) !== undefined;
		// The pipe's exit code is tail's, so a failing check still exits 0.
		expect(refused("cd front && npm run format:check 2>&1 | tail -3")).toBe(true);
		expect(refused("set -o pipefail; cd front && npm run format:check 2>&1 | tail -3")).toBe(false);
		expect(refused("npm run format:check || true")).toBe(true);
		expect(refused("npm run format:check; echo done")).toBe(true);
		expect(refused("npm run format:check\necho done")).toBe(true);
		expect(refused("set -e\nnpm run format:check\necho done")).toBe(false);
		// set -e skips a failure inside an && chain, so the next line still runs.
		expect(refused("set -e; npm run format:check && echo ok; echo done")).toBe(true);
		expect(refused("npm run format:check &")).toBe(true);
		expect(refused("npm run format:check &> /tmp/out")).toBe(false);
		expect(refused("npm run format:check | tail -3; npm run format:check")).toBe(false);
	});

	test("a Fix CI push waits for a mapped check that only ran piped", () => {
		const ci = ciLocal(YAMPA, ["lint"]);
		const ran = (lines: string[]) => [edit, ...lines.map(line => bash(line))];
		const piped = pushRefusal(ran(["pre-commit run --all-files", "npm run lint | tail", "npm run format:check", "npm run typecheck"]), [], ci);
		expect(piped).toContain("`npm run lint` did not pass");
		expect(piped).toContain("set -o pipefail");
		expect(pushRefusal(ran(["pre-commit run --all-files", "set -o pipefail && npm run lint | tail", "npm run format:check", "npm run typecheck"]), [], ci)).toBeUndefined();
	});

	test("a repository that maps no format check keeps the plain check gate", () => {
		expect(formatRefusal("draft_pr", [edit], formatChecks(JSON.stringify({ "^lint$": "npm run lint" })))).toBeUndefined();
	});
});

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
		expect(verificationRefusal("draft_pr", [edit, bash("bun test \\\n  --bail")], [])).toBeUndefined();
	});

	test("counts a check only where its own exit code decides the bash line's", () => {
		// tail exits 0 whatever the tests did, so the line passing shows nothing.
		expect(verificationRefusal("draft_pr", [edit, bash("bun test 2>&1 | tail -5")], [])).toContain("set -o pipefail");
		expect(verificationRefusal("draft_pr", [edit, bash("set -o pipefail; bun test 2>&1 | tail -5")], [])).toBeUndefined();
		expect(verificationRefusal("draft_pr", [edit, bash("bun run typecheck || true")], [])).toContain("is not recorded");
		expect(verificationRefusal("draft_pr", [edit, bash("bun test | tail; bun run typecheck")], [])).toBeUndefined();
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

	test("a check ship holds no fingerprint for is voided by a later bash call running more than checks, not by a check, a plain read, an eval, or a review", () => {
		for (const call of [bash("sed -i '' 's/1/2/' a.ts"), bash("cat a.ts > b.ts"), bash("git commit -m x")]) {
			expect(verificationRefusal("draft_pr", [edit, bash("bun test"), call], [])).toContain(`the bash call \`${call.input.command}\` after it cancelled that pass`);
		}
		for (const call of [bash("bun run lint"), bash("bun run typecheck", false), bash("cat a.ts | grep x 2>&1"), bash("set -o pipefail; sleep 1; ls"), run("eval", { language: "py", code: "await commit.draft()" }), run("task", reviewers)]) {
			expect(verificationRefusal("draft_pr", [edit, bash("bun test"), call], [])).toBeUndefined();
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

describe("edits that leave the checked content as it was", () => {
	/** A git checkout with a tracked and an untracked file, the passing check's fingerprint taken from it, and a ship_stage verdict on the checkout as it is now. */
	async function checkout() {
		const dir = mkdtempSync(join(tmpdir(), "ship-tree-test-"));
		execFileSync("git", ["init", "-q", dir]);
		writeFileSync(join(dir, "a.ts"), "export const a = 1;\n");
		execFileSync("git", ["-C", dir, "add", "a.ts"]);
		writeFileSync(join(dir, "b.ts"), "export const b = 1;\n");
		const checked = await contentFingerprint(dir);
		const verdict = async (calls: ToolRun[]) => verificationRefusal("draft_pr", [edit, { ...bash("bun test"), fingerprint: checked }, ...calls], [], await contentFingerprint(dir));
		return { dir, checked, verdict, [Symbol.dispose]: () => rmSync(dir, { recursive: true, force: true }) };
	}
	const write = (path: string): ToolRun => ({ name: "write", input: { path }, ok: true });

	test("a write of the content a file already holds keeps the passing check", async () => {
		using repo = await checkout();
		expect(repo.checked).toMatch(/^[0-9a-f]{40}$/);
		writeFileSync(join(repo.dir, "a.ts"), "export const a = 1;\n");
		expect(await repo.verdict([write("a.ts"), { name: "task", input: {}, ok: true }])).toBeUndefined();
	});

	test("a real edit to a tracked file that .gitignore matches voids it", async () => {
		using repo = await checkout();
		writeFileSync(join(repo.dir, ".gitignore"), "x.ts\n");
		writeFileSync(join(repo.dir, "x.ts"), "export const x = 1;\n");
		execFileSync("git", ["-C", repo.dir, "add", "-f", ".gitignore", "x.ts"]);
		const checked = await contentFingerprint(repo.dir);
		writeFileSync(join(repo.dir, "x.ts"), "export const x = 2;\n");
		expect(verificationRefusal("draft_pr", [{ ...bash("bun test"), fingerprint: checked }, write("x.ts")], [], await contentFingerprint(repo.dir))).toContain("since the last `write` call");
	});

	test("a real edit, to a tracked file, an untracked one, or a new file, voids it", async () => {
		for (const [file, content] of [["a.ts", "export const a = 2;\n"], ["b.ts", "export const b = 2;\n"], ["c.ts", "x\n"]]) {
			using repo = await checkout();
			writeFileSync(join(repo.dir, file), content);
			expect(await repo.verdict([write(file)])).toContain("since the last `write` call");
		}
	});

	test("a line-ending change either way voids it, whichever attributes file normalizes line endings and with the normalized file in the index", async () => {
		const sources: ((dir: string) => void)[] = [
			dir => writeFileSync(join(dir, ".gitattributes"), "* text=auto eol=lf\n"),
			dir => writeFileSync(join(dir, ".git/info/attributes"), "* text=auto eol=lf\n"),
			dir => {
				writeFileSync(join(dir, ".git/attributes-global"), "* text=auto eol=lf\n");
				execFileSync("git", ["-C", dir, "config", "core.attributesFile", join(dir, ".git/attributes-global")]);
			},
			dir => execFileSync("git", ["-C", dir, "config", "core.autocrlf", "true"]),
		];
		for (const normalize of sources) {
			for (const [from, to] of [["\n", "\r\n"], ["\r\n", "\n"]]) {
				using repo = await checkout();
				mkdirSync(join(repo.dir, ".git/info"), { recursive: true });
				normalize(repo.dir);
				writeFileSync(join(repo.dir, "a.ts"), `export const a = 1;${from}`);
				execFileSync("git", ["-C", repo.dir, "add", "-A"]);
				const checked = await contentFingerprint(repo.dir);
				writeFileSync(join(repo.dir, "a.ts"), `export const a = 1;${to}`);
				expect(verificationRefusal("draft_pr", [{ ...bash("bun test"), fingerprint: checked }, write("a.ts")], [], await contentFingerprint(repo.dir))).toContain("since the last `write` call");
			}
		}
	});

	test("a check run through heavy.py is fingerprinted in the checkout its script moves into", () => {
		for (const dirOf of [checkDir, fingerprintDir]) {
			expect(dirOf({ command: "python3 ~/.omp/agent/scripts/heavy.py 'cd /b && bun test' 2>&1" }, [], "/a")).toBe(B);
			expect(dirOf({ command: "cd /c && timeout 60 python3 heavy.py \"cd /b && bun run lint\"" }, [], "/a")).toBe(B);
			expect(dirOf({ command: "python3 heavy.py bun test" }, [], "/a")).toBe("/a");
			expect(dirOf({ command: "python3 heavy.py 'cd \"$WT\" && bun test'" }, [], "/a")).toBeUndefined();
		}
	});

	test("a check that may read another checkout than the one it runs in gets no fingerprint", () => {
		for (const command of [
			"uv run --directory /b pytest",
			"uv run --project=../b pytest",
			"(cd /b && true); bun test",
			"bun test $(echo /b)",
			"pushd /b && bun test",
			"bun test /b/a.test.ts",
			"bunx eslint ../b",
			"bunx tsc -p ../b",
			"bun test; cd /b && bun run lint",
			"false && cd /b; bun test",
			"cd /b | cat; bun test",
			"cd /b || true; bun test",
			"cd /b; bun test",
			"cd /b & bun test",
			"cd /b\nbun test",
			"PYTEST_ADDOPTS=/b pytest",
			"env PYTEST_ADDOPTS=/b pytest",
			"export PYTEST_ADDOPTS=/b && pytest",
			"\"env\" \"PYTEST_ADDOPTS=/b\" pytest",
			"'export' PYTEST_ADDOPTS=/b && pytest",
			"source /b/setup.sh && bun test",
			". /b/setup.sh && bun test",
			"eval 'cd /b' && bun test",
			"bash -c 'cd /b' && bun test",
			"cat good.ts > a.ts && bun test && cat bad.ts > a.ts",
			"bun test {../b,../b}/a.test.ts",
			"bun test \"`printf ../b/a.test.ts`\"",
			"bun test \"$B\"/a.test.ts",
			"bun test ../*/a.test.ts",
			"bunx tsc @args.txt",
			"cd -P link/../target && bun test",
			"cd link/../target && bun test",
		]) {
			expect(fingerprintDir({ command }, [], "/a")).toBeUndefined();
		}
		expect(fingerprintDir({ command: "cd /b && bun test src/a.test.ts && bun run lint" }, [], "/a")).toBe(B);
		expect(fingerprintDir({ command: "bun test 2>&1 | tail -3; bun run lint --flag=x" }, [], "/a")).toBe("/a");
	});

	test("real check lines with pipefail, a pipe into tail, or two directories of one checkout get a fingerprint", async () => {
		using repo = await checkout();
		mkdirSync(join(repo.dir, "front"));
		expect(fingerprintDir({ command: "cd /b && npm run typecheck 2>&1 | tail -1" }, [], "/a")).toBe(B);
		expect(fingerprintDir({ command: "set -o pipefail && bun test 2>&1 | tail -3" }, [], "/a")).toBe("/a");
		expect(fingerprintDir({ command: "set -e && cd /b && bun test" }, [], "/a")).toBe(B);
		expect(fingerprintDir({ command: `cd ${repo.dir} && bun test && cd front && bun run lint` }, [], "/a")).toBe(repo.dir);
		expect(fingerprintDir({ command: "cd /b | npm run typecheck" }, [], "/a")).toBeUndefined();
	});

	linkTest("a check run in a subdirectory reached through a link still sees an edit above that subdirectory", async () => {
		using repo = await checkout();
		mkdirSync(join(repo.dir, "apps", "app"), { recursive: true });
		const link = join(repo.dir, "..", `${basename(repo.dir)}-link`);
		symlinkSync(join(repo.dir, "apps", "app"), link);
		try {
			const before = await contentFingerprint(link);
			writeFileSync(join(repo.dir, "a.ts"), "export const a = 2;\n");
			expect(before).toBeDefined();
			expect(await contentFingerprint(link)).not.toBe(before);
		} finally {
			rmSync(link, { force: true });
		}
	});

	test("the same files in two checkouts fingerprint apart, so a check of one never stands for the other", async () => {
		using a = await checkout();
		using b = await checkout();
		expect(await contentFingerprint(a.dir)).not.toBe(await contentFingerprint(b.dir));
	});

	test("a check that overlaps another tool call, called before it, beside it, or while it runs, did not run alone", () => {
		const solo = new SoloCalls();
		solo.called("check");
		expect(solo.answered("check")).toBe(true);
		solo.called("edit");
		solo.called("check");
		expect(solo.answered("edit")).toBe(false);
		expect(solo.answered("check")).toBe(false);
		solo.called("check");
		solo.called("task");
		expect(solo.answered("check")).toBe(false);
		expect(solo.answered("task")).toBe(false);
		solo.called("check");
		expect(solo.answered("check")).toBe(true);
	});

	test("a call interrupted before its result overlaps nothing once the prompt's run ends", () => {
		const solo = new SoloCalls();
		solo.called("interrupted");
		solo.called("check");
		expect(solo.answered("check")).toBe(false);
		solo.ended();
		solo.called("check");
		expect(solo.answered("check")).toBe(true);
	});

	test("the tracker keeps a proof for a passing check that ran alone, none for one beside another call, and starts afresh after an interrupted run", async () => {
		using repo = await checkout();
		const tracker = new ProofTracker();
		const result = (id: string, command = "bun test") => ({ toolCallId: id, toolName: "bash", input: { command }, isError: false });
		await tracker.called("alone", "bun test", repo.dir);
		await tracker.answered(result("alone"));
		const proof = { checkout: repo.dir, fingerprint: String(repo.checked) };
		expect(tracker.proofs.get("alone")).toEqual(proof);
		await tracker.called("beside", "bun test", repo.dir);
		await tracker.called("other");
		await tracker.answered(result("beside"));
		await tracker.answered(result("other", "ls"));
		expect(tracker.proofs.has("beside")).toBe(false);
		expect([...tracker.beside]).toEqual(["beside"]);
		expect([...tracker.live.keys()]).toEqual(["alone", "beside", "other"]);
		await tracker.called("interrupted");
		tracker.ended();
		await tracker.called("next", "bun test", repo.dir);
		await tracker.answered(result("next"));
		expect(tracker.proofs.get("next")).toEqual(proof);
	});

	test("a check still running in the background has not passed yet", () => {
		expect(finishedPassing({ isError: false, details: { async: { state: "running", jobId: "j" } } })).toBe(false);
		expect(finishedPassing({ isError: false, details: { async: { state: "completed", jobId: "j" } } })).toBe(true);
		expect(finishedPassing({ isError: false })).toBe(true);
		expect(finishedPassing({ isError: true })).toBe(false);
	});

	linkTest("a link that leads outside the checkout's files, or nowhere, gets no fingerprint", async () => {
		using repo = await checkout();
		using other = await checkout();
		// Windows keeps names in UTF-16, so it writes a link target that is not UTF-8 as U+FFFD and no link can lead there.
		const notUtf8 = WINDOWS ? [] : [Buffer.from([0x61, 0xff]) as unknown as string];
		mkdirSync(join(other.dir, "d"));
		for (const target of [join(other.dir, "a.ts"), join(other.dir, "d"), "missing.ts", ...notUtf8]) {
			rmSync(join(repo.dir, "l"), { force: true });
			symlinkSync(target, join(repo.dir, "l"));
			expect(await contentFingerprint(repo.dir)).toBeUndefined();
		}
	});

	linkTest("a tracked link to a directory of the checkout counts as its target, and a change to a file still changes the fingerprint", async () => {
		using repo = await checkout();
		mkdirSync(join(repo.dir, ".agents", "skills"), { recursive: true });
		writeFileSync(join(repo.dir, ".agents", "skills", "s.md"), "one\n");
		mkdirSync(join(repo.dir, ".claude"));
		symlinkSync(join("..", ".agents", "skills"), join(repo.dir, ".claude", "skills"), "dir");
		mkdirSync(join(repo.dir, "front"));
		writeFileSync(join(repo.dir, "front", "x.ts"), "export const x = 1;\n");
		execFileSync("git", ["-C", repo.dir, "add", "-A"]);
		// A check run in a subdirectory, as yampa's in front/, fingerprints the whole checkout, its links included.
		for (const dir of [repo.dir, join(repo.dir, "front")]) {
			const before = await contentFingerprint(dir);
			expect(before).toBeDefined();
			writeFileSync(join(repo.dir, ".agents", "skills", "s.md"), `${before}\n`);
			const afterSkill = await contentFingerprint(dir);
			expect(afterSkill).toBeDefined();
			expect(afterSkill).not.toBe(before);
			writeFileSync(join(repo.dir, "front", "x.ts"), `export const x = "${before}";\n`);
			expect(await contentFingerprint(dir)).not.toBe(afterSkill);
		}
	});

	test("a file it cannot read gets no fingerprint", async () => {
		using repo = await checkout();
		const file = join(repo.dir, "a.ts");
		// Windows ignores a mode's read bits; an access list that denies everyone reading refuses it there.
		if (WINDOWS) execFileSync("icacls", [file, "/deny", "*S-1-1-0:(R)"], { stdio: "pipe" });
		else chmodSync(file, 0o000);
		// Root reads any file, as does a Windows account whose privileges pass over access lists, so only another account sees the refusal.
		const refused = WINDOWS ? !readable(file) : process.getuid?.() !== 0;
		if (refused) expect(await contentFingerprint(repo.dir)).toBeUndefined();
		if (WINDOWS) execFileSync("icacls", [file, "/remove:d", "*S-1-1-0"], { stdio: "pipe" });
		else chmodSync(file, 0o644);
	});

	test("a file whose name starts with a byte order mark never merges with the file of the name without it", async () => {
		using repo = await checkout();
		writeFileSync(join(repo.dir, "\uFEFFa.ts"), "x\n");
		// Tracked while a.ts is not, git lists it first, where a decoder that drops a leading byte order mark would read it as a.ts.
		execFileSync("git", ["-C", repo.dir, "rm", "-q", "--cached", "a.ts"]);
		execFileSync("git", ["-C", repo.dir, "add", "\uFEFFa.ts"]);
		const checked = await contentFingerprint(repo.dir);
		writeFileSync(join(repo.dir, "\uFEFFa.ts"), "y\n");
		expect(await contentFingerprint(repo.dir)).not.toBe(checked);
	});

	// Windows keeps names in UTF-16 and writes the stray byte as U+FFFD, so no checkout there can hold a name that is not UTF-8.
	test.skipIf(WINDOWS)("a path that is not UTF-8 gets no fingerprint", async () => {
		using repo = await checkout();
		let named = true;
		try {
			writeFileSync(Buffer.concat([Buffer.from(`${repo.dir}/`), Buffer.from([0x62, 0xff])]), "x\n");
		} catch {
			// The file system, such as APFS, refuses a name that is not UTF-8, so no checkout can hold one.
			named = false;
		}
		if (named) expect(await contentFingerprint(repo.dir)).toBeUndefined();
	});

	test("an edit to a file whose name git would quote, beside the file of the unquoted name, voids it", async () => {
		using repo = await checkout();
		// Windows refuses `"` and line breaks in a file name; git quotes a name that is not ASCII too, so that one stands in there.
		const files = WINDOWS ? ["é.ts"] : ['"a.ts"', "new\nline.ts"];
		for (const file of files) writeFileSync(join(repo.dir, file), "x\n");
		const checked = await contentFingerprint(repo.dir);
		for (const file of files) {
			writeFileSync(join(repo.dir, file), "y\n");
			expect(verificationRefusal("draft_pr", [{ ...bash("bun test"), fingerprint: checked }, write(file)], [], await contentFingerprint(repo.dir))).toBeDefined();
			writeFileSync(join(repo.dir, file), "x\n");
		}
		expect(await contentFingerprint(repo.dir)).toBe(checked);
	});

	linkTest("a changed executable bit or symbolic link target voids it, and a deleted tracked file too", async () => {
		const changes: ((dir: string) => void)[] = [dir => rmSync(join(dir, "a.ts")), dir => {
			rmSync(join(dir, "l"));
			symlinkSync("b.ts", join(dir, "l"));
		}];
		// Windows keeps no executable bit, so a chmod there changes nothing a check could read.
		if (!WINDOWS) changes.unshift(dir => chmodSync(join(dir, "a.ts"), 0o755));
		for (const change of changes) {
			using repo = await checkout();
			symlinkSync("a.ts", join(repo.dir, "l"));
			const checked = await contentFingerprint(repo.dir);
			change(repo.dir);
			expect(verificationRefusal("draft_pr", [{ ...bash("bun test"), fingerprint: checked }, write("a.ts")], [], await contentFingerprint(repo.dir))).toBeDefined();
		}
	});

	test("an edit then its revert to the same content keeps it", async () => {
		using repo = await checkout();
		writeFileSync(join(repo.dir, "a.ts"), "export const a = 2;\n");
		expect(await repo.verdict([write("a.ts")])).toBeDefined();
		writeFileSync(join(repo.dir, "a.ts"), "export const a = 1;\n");
		expect(await repo.verdict([write("a.ts"), write("a.ts")])).toBeUndefined();
	});

	test("a check with no recorded fingerprint, or no fingerprint now, is voided by any edit", () => {
		expect(verificationRefusal("draft_pr", [bash("bun test"), edit], [], "t")).toBeDefined();
		expect(verificationRefusal("draft_pr", [{ ...bash("bun test"), fingerprint: "t" }, edit], [], undefined)).toBeDefined();
	});

	test("a change no edit, write, or task call shows voids a proven check, and putting the files back restores it", async () => {
		using repo = await checkout();
		const proven: ToolRun = { ...bash("bun test"), checkout: repo.dir, fingerprint: repo.checked };
		// eval and bash write files without an edit-tool call, and a read-only review agent's task is no edit either.
		const unseen: ToolRun[] = [bash("sed -i '' 's/1/2/' a.ts"), { name: "eval", input: { language: "py", code: "open('a.ts', 'w').write('x')" }, ok: true }, { name: "task", input: { tasks: [{ agent: "reviewer", task: "review" }] }, ok: true }];
		writeFileSync(join(repo.dir, "a.ts"), "export const a = 2;\n");
		for (const call of unseen) {
			const refusal = verificationRefusal("draft_pr", [edit, proven, call], [], await contentFingerprint(repo.dir)) ?? "";
			expect(refusal).toContain(`\`bun test\` passed in ${repo.dir}`);
			expect(refusal).toContain("a bash or eval command, or a subagent's changes, wrote them");
		}
		expect(checkedCheckout([edit, proven, unseen[0]], [], "/elsewhere")).toBe(repo.dir);
		writeFileSync(join(repo.dir, "a.ts"), "export const a = 1;\n");
		for (const call of unseen) expect(verificationRefusal("draft_pr", [edit, proven, call], [], await contentFingerprint(repo.dir))).toBeUndefined();
		expect(verificationRefusal("draft_pr", [edit, proven], [], undefined)).toContain("ship cannot read that checkout again");
	});

	test("session tool runs carry the proof recorded for their call", () => {
		const runs = toolRuns([
			{ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: "a", name: "bash", arguments: { command: "bun test" } }] } },
			{ type: "message", message: { role: "toolResult", toolCallId: "a", toolName: "bash", isError: false } },
		], new Map([["a", { checkout: "/r", fingerprint: "t" }]]));
		expect(runs).toEqual([{ name: "bash", input: { command: "bun test" }, ok: true, checkout: "/r", fingerprint: "t" }]);
	});

	test("the calls the branch does not hold yet, as during a Cursor turn, follow it in the order they finished, with their proofs", () => {
		const branch = [
			{ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: "a", name: "bash", arguments: { command: "bun test" } }] } },
			{ type: "message", message: { role: "toolResult", toolCallId: "a", toolName: "bash", isError: false } },
		];
		const live = new Map<string, ToolRun>([["a", bash("bun test")], ["b", { name: "edit", input: { path: "a.ts" }, ok: true }], ["c", bash("bun run lint")]]);
		const runs = toolRuns(branch, new Map([["c", { checkout: "/r", fingerprint: "t" }]]), live);
		expect(runs).toEqual([bash("bun test"), { name: "edit", input: { path: "a.ts" }, ok: true }, { ...bash("bun run lint"), checkout: "/r", fingerprint: "t" }]);
		expect(verificationRefusal("draft_pr", toolRuns(branch, undefined, new Map([["b", edit]])), [])).toContain("since the last `edit` call");
	});
});

describe("same batch", () => {
	test("refuses a stage called in the same batch as a check, naming it", () => {
		expect(batchRefusal("ready_gate", ["bun test"])).toContain("same batch as `bun test`");
		expect(batchRefusal("draft_pr", [])).toBeUndefined();
	});

	test("a check called beside a stage counts as its batch's, before or after it in the batch and once answered, until a result ends the batch", () => {
		const batches = new CheckBatches();
		batches.called("check", "bun test");
		batches.called("stage");
		batches.called("late", "bun run lint");
		batches.answered("check");
		batches.answered("late");
		expect(batches.beside("stage")).toEqual(["bun test", "bun run lint"]);
		// One turn with no turn_end between its calls, as on Cursor: the check's result came before the next stage was called.
		batches.answered("stage");
		batches.called("next");
		expect(batches.beside("next")).toEqual([]);
	});

	test("a check of an earlier batch still awaiting its result counts, until the prompt's run ends", () => {
		const batches = new CheckBatches();
		batches.called("check", "bun test");
		batches.called("edit");
		batches.answered("edit");
		batches.called("stage");
		expect(batches.beside("stage")).toEqual(["bun test"]);
		batches.ended();
		batches.called("after");
		expect(batches.beside("after")).toEqual([]);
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

	test("looks through package runners' exec and a package manager running a checker's binary", () => {
		for (const line of ["pnpm exec vitest run a.test.ts", "pnpm vitest run", "yarn eslint .", "npm exec tsc -- --noEmit", "bun x vitest", "pnpm dlx oxlint"]) {
			expect(isCheckCommand(line.split(" "), [])).toBe(true);
		}
		for (const line of ["pnpm exec tsx scripts/a.ts", "pnpm exec prettier --write .", "pnpm install", "npm vitest", "bun build"]) {
			expect(isCheckCommand(line.split(" "), [])).toBe(false);
		}
	});

	test("recognizes linters, pre-commit, go-task checks, and uv run with options", () => {
		for (const line of ["actionlint .github/workflows/ci.yml", "pre-commit run --files a.py", "uv run pre-commit run --all-files", "task py:check -- a.py", "task lint", "uv run --group dev pytest -q tests/x.py", "uv run --frozen --with pytest-xdist pytest", "npx prettier --check src", "prettier -c src"]) {
			expect(isCheckCommand(line.split(" "), [])).toBe(true);
		}
		for (const line of ["pre-commit install", "uv run --group dev python x.py", "task build", "npx prettier --write src"]) {
			expect(isCheckCommand(line.split(" "), [])).toBe(false);
		}
	});

	test("counts terraform validate and fmt -check, not plan or a rewriting fmt", () => {
		for (const line of ["terraform validate", "terraform fmt -check -recursive"]) expect(isCheckCommand(line.split(" "), [])).toBe(true);
		for (const line of ["terraform plan", "terraform fmt -recursive", "terraform apply"]) expect(isCheckCommand(line.split(" "), [])).toBe(false);
	});

	test("gh pr create --help opens no PR, but --help as an option's value does", () => {
		for (const line of [["gh", "pr", "create", "--help"], ["gh", "pr", "create", "-h"], ["gh", "pr", "create", "--fill", "--help"], ["gh", "pr", "create", "--title=x", "-h"]]) expect(opensLivePr(line)).toBe(false);
		for (const line of [["gh", "pr", "create", "--body", "--help"], ["gh", "pr", "create", "--title", "-h"], ["gh", "pr", "create", "--title", "x"]]) expect(opensLivePr(line)).toBe(true);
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

	/** `testFirstCheck` where the tip's content differs from each approving commit for `edited`, recording what it compared. */
	const check = async (test_first: string, commits: BranchCommit[], edited: string[], compared: string[] = []) =>
		testFirstCheck(contract(test_first), commits, "base", async (sha, paths) => {
			compared.push(`${sha}:${paths.join(",")}`);
			return paths.filter(path => edited.includes(path));
		}, "ready_gate is not recorded", "record ready_gate again");

	test("refuses the approved test changed after the code, by content, naming how to put it back", async () => {
		const commits = [...parseBranchLog(log), { sha: "ccc", files: ["src/x.test.ts"] }];
		const compared: string[] = [];
		const refusal = await check("src/x.test.ts", commits, ["src/x.test.ts"], compared);
		expect(compared).toEqual(["aaa:src/x.test.ts"]);
		expect(refusal).toStartWith("ready_gate is not recorded: the branch changes `src/x.test.ts` after the commit that wrote it first");
		expect(refusal).toContain("`git checkout aaa -- src/x.test.ts`");
		expect(refusal).toContain("then record ready_gate again");
		expect(await check("a test for the empty input", commits, ["src/x.test.ts"])).toContain("`src/x.test.ts`");
	});

	test("allows the approved test put back as committed, a new test after the code, and a test rewritten before any code", async () => {
		expect(await check("src/x.test.ts", [...parseBranchLog(log), { sha: "ccc", files: ["src/x.test.ts"] }, { sha: "ddd", files: ["src/x.test.ts"] }], [])).toBeUndefined();
		expect(await check("src/x.test.ts", [...parseBranchLog(log), { sha: "ccc", files: ["src/y.test.ts"] }], ["src/y.test.ts"])).toBeUndefined();
		expect(await check("src/x.test.ts", [{ sha: "a", files: ["src/x.test.ts"] }, { sha: "b", files: ["src/x.test.ts"] }, { sha: "c", files: ["src/x.ts"] }], [])).toBeUndefined();
		expect(await check("src/x.test.ts", [{ sha: "a", files: ["src/x.test.ts"] }], ["src/x.test.ts"])).toBeUndefined();
	});

	test("compares only a test a later commit of the branch changed, so a merge of the base that changed it is not the fix's", async () => {
		const compared: string[] = [];
		expect(await check("src/x.test.ts", parseBranchLog(log), ["src/x.test.ts"], compared)).toBeUndefined();
		expect(compared).toEqual([]);
	});

	test("protects the test files committed with the named test, such as its fixtures", async () => {
		const commits = [{ sha: "a", files: ["src/x.test.ts", "src/__tests__/fixtures/input.json"] }, { sha: "b", files: ["src/x.ts"] }, { sha: "c", files: ["src/__tests__/fixtures/input.json"] }];
		expect(await check("src/x.test.ts", commits, ["src/__tests__/fixtures/input.json"])).toContain("the branch changes `src/__tests__/fixtures/input.json` after the commit that wrote it first");
		expect(await check("src/x.test.ts", [{ sha: "o", files: ["src/other.test.ts"] }, ...commits.slice(0, 2), { sha: "d", files: ["src/other.test.ts"] }], ["src/other.test.ts"])).toBeUndefined();
	});

	test("refuses when git cannot compare the approved test, and reports a wrong order before comparing", async () => {
		const unreadable = await testFirstCheck(contract("src/x.test.ts"), [...parseBranchLog(log), { sha: "ccc", files: ["src/x.test.ts"] }], "base", async () => undefined);
		expect(unreadable).toStartWith("draft_pr is not recorded: git could not compare the approved test `src/x.test.ts` with aaa");
		expect(await check("src/x.test.ts", [{ sha: "c", files: ["src/x.ts"] }, { sha: "d", files: ["src/x.test.ts"] }], [])).toContain("ready_gate is not recorded: the contract's test_first");
	});

	test("keeps the last test_first the session's ship states named through a stop and a contract recorded again without one", () => {
		const state = (test_first: string | null) => ({ type: "custom", customType: "omp-ship.state", data: { stage: "implement", contract: contract(test_first) } });
		expect(shipContract([])).toBeUndefined();
		expect(shipContract([state(null)])).toEqual({ test_first: null });
		expect(shipContract([state("src/x.test.ts"), { type: "custom", customType: "omp-ship.state", data: { stopped: true } }])).toEqual({ test_first: "src/x.test.ts" });
		expect(shipContract([state("src/x.test.ts"), state(null), { type: "custom", customType: "other", data: { contract: contract("src/y.test.ts") } }])).toEqual({ test_first: "src/x.test.ts" });
		expect(shipContract([state("src/x.test.ts"), state("src/y.test.ts")])).toEqual({ test_first: "src/y.test.ts" });
	});
});

describe("files that judge the branch", () => {
	const LAND_JSON = JSON.stringify({ setup: ["bun install", "bun scripts/trim-changelog.ts"], checks: ["git diff --quiet \"$LAND_BASE\" HEAD -- CHANGELOG.md && { echo x; exit 1; } || true", "bun ./scripts/check-test-edits.ts", ["bun test", "bun run lint"]] });
	const base: Record<string, string> = { ".omp/land.json": LAND_JSON, ".omp/ci-local.json": JSON.stringify({ "^lint$": ["sh scripts/ci/lint.sh", "npm run lint"] }), ".omp/proof-paths": "# Other judges\n.githooks/**\nscripts/gate-eval/*.json\n" };
	const judges = (changed: string[], config: Record<string, string> = base) => proofFilesOf(changed, path => config[path]);

	test("are the .omp configs, the scripts their commands run, and what .omp/proof-paths lists", () => {
		const changed = [".omp/land.json", ".omp/ci-local.json", ".omp/proof-paths", "scripts/check-test-edits.ts", "scripts/trim-changelog.ts", "scripts/ci/lint.sh", ".githooks/commit-msg", "scripts/gate-eval/cases.json"];
		expect(judges(changed)).toEqual(changed);
		expect(judges([".omp/land.json", ".omp/proof-paths", "scripts/check-test-edits.ts"], {})).toEqual([".omp/land.json", ".omp/proof-paths"]);
	});

	test("leave out files a command only reads, look-alike paths, and code", () => {
		expect(judges(["CHANGELOG.md", "src/scripts/check-test-edits.ts", "scripts/check-test-edits.test.ts", "scripts/gate-eval/run.ts", "src/a.ts", "package.json"])).toEqual([]);
		expect(judges(["scripts/check-test-edits.ts"], { ".omp/land.json": "not json", ".omp/ci-local.json": "[]" })).toEqual([]);
	});

	test("refuse a branch changing them together with code, and allow them with only tests, docs, and lockfiles", () => {
		const mixed = ["scripts/check-test-edits.ts", "src/a.ts", "src/a.test.ts", "CHANGELOG.md"];
		const refusal = proofMixRefusal("draft_pr is not recorded", mixed, judges(mixed));
		expect(refusal).toStartWith("draft_pr is not recorded: the branch changes `scripts/check-test-edits.ts`, which hold or run the checks that judge it, together with `src/a.ts`.");
		expect(refusal).toContain("land them first on a branch of their own");
		const alone = [".omp/land.json", "scripts/check-test-edits.ts", "scripts/check-test-edits.test.ts", "CHANGELOG.md", "docs/usage/x.md", "bun.lock"];
		expect(proofMixRefusal("draft_pr is not recorded", alone, judges(alone))).toBeUndefined();
		expect(proofMixRefusal("draft_pr is not recorded", ["src/a.ts"], [])).toBeUndefined();
		const many = [".omp/land.json", "a.ts", "b.ts", "c.ts", "d.ts", "e.ts", "f.ts", "g.ts"];
		expect(proofMixRefusal("x", many, judges(many))).toContain("`e.ts` and 2 more");
	});
});
