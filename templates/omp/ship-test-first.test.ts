import { describe, expect, test } from "bun:test";
import { checkedContract, shipContract } from "./agent/extensions/ship/contract";
import type { Contract } from "./agent/extensions/ship/stages";
import { type BranchCommit, parseBranchLog, testFirstCheck, testFirstRefusal } from "./agent/extensions/ship/test-first";

describe("test first", () => {
	const contract = (test_first: string | null): Contract => ({ goal: "fix", constraints: [], files_to_change: [], test_first, done_when: ["passes"], source: null });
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

	describe("a test_first naming a test whose path does not look like one", () => {
		// get-demain's PR #169: its first commit changes only the test the contract names, and ship refused draft_pr.
		const named = "src/playground/essais-du-document.ts";
		const code = "src/renderer/document-google-editeur.tsx";
		const branch = parseBranchLog(`\0ac906444\n\n${named}\n\x001fa8d706\n\n${code}\n\x00939dedb7\n\n${code}\n`);

		test("allows it committed alone before the code, with or without words after its path", async () => {
			expect(await check(named, branch, [])).toBeUndefined();
			expect(await check(`${named}: the caret stays where it was put`, branch, [])).toBeUndefined();
		});

		test("refuses it committed with the code, or after it", async () => {
			expect(await check(named, [{ sha: "a", files: [named, code] }], [])).toContain(`a changes code before any commit that changes only \`${named}\``);
			expect(await check(named, [{ sha: "a", files: [code] }, { sha: "b", files: [named] }], [])).toContain(`a changes code before any commit that changes only \`${named}\``);
		});

		test("refuses it changed after the code, alone or with more code", async () => {
			for (const files of [[named], [named, code]]) {
				const refusal = await check(named, [...branch, { sha: "d", files }], [named]);
				expect(refusal).toContain(`the branch changes \`${named}\` after the commit that wrote it first`);
				expect(refusal).toContain(`\`git checkout ac906444 -- ${named}\``);
			}
		});

		test("still counts every other file as code, one the words mention or whose path ends the named one included", async () => {
			const order = "changes code before any commit that changes only";
			expect(await check(named, [{ sha: "a", files: ["src/playground/essais-du-pdf.ts"] }, ...branch], [])).toContain(`a ${order}`);
			expect(await check(named, [{ sha: "a", files: ["essais-du-document.ts"] }, ...branch], [])).toContain(`a ${order}`);
			expect(await check(`${named}: fails until ${code} keeps the caret`, [{ sha: "a", files: [code] }, ...branch], [])).toContain(`a ${order}`);
			expect(await check("src/x.test.ts: fails until src/x.ts is fixed", [{ sha: "a", files: ["src/x.ts"] }, { sha: "b", files: ["src/x.test.ts"] }], [])).toContain(`a ${order}`);
		});
	});

	test("keeps the last test_first the session's ship states named through a stop and a contract recorded again without one", () => {
		const state = (test_first: string | null) => ({ type: "custom", customType: "omp-ship.state", data: { stage: "implement", contract: contract(test_first) } });
		// The contract a call passes is the one checked, and it cannot drop the approved test.
		expect(checkedContract(undefined, contract("src/x.test.ts"))?.test_first).toBe("src/x.test.ts");
		expect(checkedContract(contract(null), contract("src/x.test.ts"))?.test_first).toBe("src/x.test.ts");
		expect(checkedContract(contract("src/y.test.ts"), contract("src/x.test.ts"))?.test_first).toBe("src/y.test.ts");
		expect(shipContract([])).toBeUndefined();
		expect(shipContract([state(null)])).toEqual({ test_first: null });
		expect(shipContract([state("src/x.test.ts"), { type: "custom", customType: "omp-ship.state", data: { stopped: true } }])).toEqual({ test_first: "src/x.test.ts" });
		expect(shipContract([state("src/x.test.ts"), state(null), { type: "custom", customType: "other", data: { contract: contract("src/y.test.ts") } }])).toEqual({ test_first: "src/x.test.ts" });
		expect(shipContract([state("src/x.test.ts"), state("src/y.test.ts")])).toEqual({ test_first: "src/y.test.ts" });
	});
});
