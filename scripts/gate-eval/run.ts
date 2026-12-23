/**
 * Scores the harness gates on labeled past tool calls: each case in `cases.json` goes through the real rule function,
 * and the run prints precision and recall per gate plus every case whose verdict differs from its label.
 * `bun scripts/gate-eval/run.ts`
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkBash, checkRead } from "../../templates/omp/agent/extensions/bash-guard/rules";
import { located } from "../../templates/omp/agent/extensions/shell/commands";
import { untrustedFetch } from "../../templates/omp/agent/extensions/untrusted-reader/rules";
import { staleStatusRefusal } from "../../templates/omp/agent/extensions/ship/status-source";
import { RULES } from "../lint/rules";

type Stage = string;
type ToolRun = { name: string; input: Record<string, unknown>; ok: boolean; checkout?: string; fingerprint?: string };
type BranchCommit = { sha: string; files: string[] };
type TestFirst = { test_first: string | null };
type Planned = TestFirst & { files_to_change: string[]; constraints: string[] };
// Imported by path, not statically: a static import pulls the extension into `tsc`, where its `@oh-my-pi/pi-coding-agent` import does not resolve.
const { opensLivePr, verificationRefusal, formatChecks, seenOnScreen, unseenRefusal, uiFilesOf, testFirstCheck, proofFilesOf, proofMixRefusal, checkedContract, scopeRefusal }: {
	opensLivePr(words: string[]): boolean;
	verificationRefusal(stage: Stage, runs: ToolRun[], declared: string[][], fingerprint?: string, targeted?: string[], formats?: string[]): string | undefined;
	formatChecks(ciLocalJson: string | undefined): string[];
	seenOnScreen(entries: object[], paths: string): boolean;
	unseenRefusal(action: string, uiFiles: string[]): string | undefined;
	uiFilesOf(paths: string | undefined, files: string[]): string[];
	testFirstCheck(contract: TestFirst, commits: BranchCommit[], base: string, changedSince: (sha: string, paths: string[]) => Promise<string[] | undefined>): Promise<string | undefined>;
	proofFilesOf(changed: string[], read: (path: string) => string | undefined): string[];
	proofMixRefusal(refused: string, changed: string[], proof: string[]): string | undefined;
	checkedContract(passed: Planned | undefined, recorded: Planned | undefined): Planned | undefined;
	scopeRefusal(stage: Stage, contract: Planned, changed: string[], base: string): string | undefined;
} = await import(join(import.meta.dir, "../../templates/omp/agent/extensions/ship.ts"));

/** A recorded tool call inside a ship_stage case: the tool runs since the session's last edit, or the session's tool calls for the `unseen` rule. */
interface Run {
	name: string;
	ok: boolean;
	command?: string;
	async?: boolean;
	path?: string;
	/** For a `task` call: the agent each of its tasks names. */
	agents?: string[];
	/** For a passing check: its checkout's content fingerprint while it ran. */
	fingerprint?: string;
}

/** The input `Run` stands for. */
function runInput(run: Run): Record<string, unknown> {
	return {
		...(run.command === undefined ? {} : { command: run.command, async: run.async ?? false }),
		...(run.path === undefined ? {} : { path: run.path }),
		...(run.agents === undefined ? {} : { tasks: run.agents.map(agent => ({ agent, task: "review" })) }),
	};
}

/** A session branch holding `runs`, each a tool call and its result. */
function branchOf(runs: Run[]): object[] {
	return runs.flatMap((run, i) => [
		{ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: `r${i}`, name: run.name, arguments: runInput(run) }] } },
		{ type: "message", message: { role: "toolResult", toolCallId: `r${i}`, toolName: run.name, isError: !run.ok } },
	]);
}

export interface Case {
	id: string;
	gate: "bash-guard" | "untrusted-reader" | "ship" | "lint";
	/** The rule the case exercises: `secret`, `hooks`, `port`, `kill`, `push`, `local-main` for bash-guard, `gh` for the reader, `draft`, `verify`, `stale`, `unseen`, `approved-test`, `proof-mix`, or `same-call-contract` for ship, a rule id of `scripts/lint/rules.ts` for lint. */
	rule: string;
	tool: "bash" | "read" | "ship_stage" | "write";
	/**
	 * For `unseen`: the session's tool calls, the files the branch changes, and the repository's `.omp/ui-paths`. For `verify`: the runs, `fingerprint`, the checkout's content fingerprint now, and `ciLocal`, whose format checks write no file.
	 * For `approved-test`: the contract's `testFirst`, the branch's `commits` oldest first, and `edited`, the tests whose content at the tip differs from the commit that approved them.
	 * For `same-call-contract`: the contract the call `passed`, the one `recorded` before it, and the branch's `commits` and `edited` tests as above.
	 * For `proof-mix`: the files the branch `changed` and the base's `landJson`, `ciLocal`, and `proofPaths`. For lint: the file's `path` and the `content` written to it.
	 */
	input: {
		command?: string;
		path?: string;
		content?: string;
		stage?: Stage;
		runs?: Run[];
		changed?: string[];
		uiPaths?: string;
		failure?: string;
		readAgeMs?: number;
		fingerprint?: string;
		testFirst?: string;
		commits?: BranchCommit[];
		edited?: string[];
		landJson?: string;
		ciLocal?: string;
		proofPaths?: string;
		passed?: Planned;
		recorded?: Planned;
	};
	/** `block` for bash-guard, ship, and lint, `nudge` for the reader; `allow` when the gate should stay silent. */
	expected: "allow" | "block" | "nudge";
	why: string;
	source: string;
}

export interface GateScore {
	gate: string;
	cases: number;
	truePositives: number;
	falsePositives: number;
	falseNegatives: number;
	precision: number;
	recall: number;
	accuracy: number;
	/** The share of the calls labeled `allow` that the gate blocked or nudged. */
	falseRejection: number;
}

export interface Mismatch {
	id: string;
	gate: string;
	expected: string;
	actual: string;
	why: string;
	detail: string;
}

/** Runs one case through its gate. `repo` replaces `{repo}` in commands: a scratch git repository with a `main`, on a feature branch. */
async function verdict(c: Case, repo: string): Promise<{ fired: boolean; detail: string }> {
	if (c.gate === "bash-guard") {
		// The scratch repository sits in the temporary directory, which a script may rewrite, so a script-edit case names a repository outside it.
		const at = c.rule === "script-edit" ? "/repo" : repo;
		const v = c.tool === "read" ? checkRead(c.input.path ?? "") : checkBash((c.input.command ?? "").replaceAll("{repo}", at), at);
		return { fired: v !== undefined, detail: v?.reason ?? "" };
	}
	if (c.gate === "lint") {
		const rule = RULES.find(r => r.id === c.rule);
		if (!rule) throw new Error(`gate-eval case ${c.id} names ${c.rule}, which is no rule in scripts/lint/rules.ts`);
		const path = c.input.path ?? "";
		const found = rule.appliesTo(path) ? rule.check(c.input.content ?? "", path) : [];
		return { fired: found.length > 0, detail: found.map(f => `line ${f.line}: ${f.message}`).join("; ") };
	}
	if (c.gate === "untrusted-reader") {
		const fetch = untrustedFetch(c.input.command ?? "");
		return { fired: fetch !== undefined, detail: fetch ?? "" };
	}
	if (c.rule === "draft") {
		const live = located((c.input.command ?? "").replaceAll("{repo}", repo), repo).some(({ words }) => opensLivePr(words));
		return { fired: live, detail: live ? "opens a PR that is not a draft" : "" };
	}
	if (c.rule === "stale") {
		const refusal = staleStatusRefusal(c.input.failure, c.input.readAgeMs);
		return { fired: refusal !== undefined, detail: refusal ?? "" };
	}
	if (c.rule === "approved-test") {
		const edited = new Set(c.input.edited ?? []);
		const refusal = await testFirstCheck({ test_first: c.input.testFirst ?? null }, c.input.commits ?? [], "base", async (_, paths) => paths.filter(path => edited.has(path)));
		return { fired: refusal !== undefined, detail: refusal ?? "" };
	}
	if (c.rule === "same-call-contract") {
		const { commits = [], passed, recorded } = c.input;
		const edited = new Set(c.input.edited ?? []);
		const contract = checkedContract(passed, recorded);
		const refusal = contract && (scopeRefusal("draft_pr", contract, [...new Set(commits.flatMap(({ files }) => files))], "main")
			?? await testFirstCheck(contract, commits, "main", async (_, paths) => paths.filter(path => edited.has(path))));
		return { fired: refusal !== undefined, detail: refusal ?? "" };
	}
	if (c.rule === "proof-mix") {
		const changed = c.input.changed ?? [];
		const atBase: Record<string, string | undefined> = { ".omp/land.json": c.input.landJson, ".omp/ci-local.json": c.input.ciLocal, ".omp/proof-paths": c.input.proofPaths };
		const refusal = proofMixRefusal("draft_pr is not recorded", changed, proofFilesOf(changed, path => atBase[path]));
		return { fired: refusal !== undefined, detail: refusal ?? "" };
	}
	if (c.rule === "unseen") {
		const { uiPaths } = c.input;
		const refusal = uiPaths === undefined || seenOnScreen(branchOf(c.input.runs ?? []), uiPaths) ? undefined : unseenRefusal(`${c.input.stage ?? "draft_pr"} is not recorded`, uiFilesOf(uiPaths, c.input.changed ?? []));
		return { fired: refusal !== undefined, detail: refusal ?? "" };
	}
	const runs: ToolRun[] = (c.input.runs ?? []).map(run => ({ name: run.name, ok: run.ok, input: runInput(run), ...(run.fingerprint === undefined ? {} : { checkout: repo, fingerprint: run.fingerprint }) }));
	const refusal = verificationRefusal(c.input.stage ?? "draft_pr", runs, [], c.input.fingerprint, [], formatChecks(c.input.ciLocal));
	return { fired: refusal !== undefined, detail: refusal ?? "" };
}

export async function loadCases(): Promise<Case[]> {
	return (await Bun.file(join(import.meta.dir, "cases.json")).json()) as Case[];
}

export async function evaluate(cases: Case[]): Promise<{ scores: GateScore[]; mismatches: Mismatch[] }> {
	const repo = mkdtempSync(join(tmpdir(), "gate-eval-"));
	try {
		execFileSync("git", ["init", "-q", "-b", "gate-eval", repo]);
		execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "base"]);
		execFileSync("git", ["-C", repo, "branch", "main"]);
		const tallies = new Map<string, GateScore>();
		const mismatches: Mismatch[] = [];
		for (const c of cases) {
			const { fired, detail } = await verdict(c, repo);
			const positive = c.expected !== "allow";
			const s = tallies.get(c.gate) ?? { gate: c.gate, cases: 0, truePositives: 0, falsePositives: 0, falseNegatives: 0, precision: 0, recall: 0, accuracy: 0, falseRejection: 0 };
			s.cases++;
			if (fired && positive) s.truePositives++;
			if (fired && !positive) s.falsePositives++;
			if (!fired && positive) s.falseNegatives++;
			tallies.set(c.gate, s);
			if (fired !== positive) mismatches.push({ id: c.id, gate: c.gate, expected: c.expected, actual: fired ? (c.gate === "untrusted-reader" ? "nudge" : "block") : "allow", why: c.why, detail });
		}
		const scores = [...tallies.values()].map(s => {
			const wrong = s.falsePositives + s.falseNegatives;
			const allowed = s.cases - s.truePositives - s.falseNegatives;
			return {
				...s,
				precision: s.truePositives + s.falsePositives === 0 ? 1 : s.truePositives / (s.truePositives + s.falsePositives),
				recall: s.truePositives + s.falseNegatives === 0 ? 1 : s.truePositives / (s.truePositives + s.falseNegatives),
				accuracy: (s.cases - wrong) / s.cases,
				falseRejection: allowed === 0 ? 0 : s.falsePositives / allowed,
			};
		});
		return { scores, mismatches };
	} finally {
		rmSync(repo, { recursive: true, force: true });
	}
}

if (import.meta.main) {
	const { scores, mismatches } = await evaluate(await loadCases());
	const pct = (n: number) => `${(n * 100).toFixed(0)}%`.padStart(5);
	console.log("gate              cases  precision  recall  accuracy  false-rejection");
	for (const s of scores) console.log(`${s.gate.padEnd(17)} ${String(s.cases).padStart(5)}  ${pct(s.precision).padStart(9)}  ${pct(s.recall).padStart(6)}  ${pct(s.accuracy).padStart(8)}  ${pct(s.falseRejection).padStart(15)}`);
	console.log(`\n${mismatches.length} mismatch${mismatches.length === 1 ? "" : "es"}`);
	for (const m of mismatches) console.log(`- ${m.id} (${m.gate}): expected ${m.expected}, got ${m.actual}. ${m.why}${m.detail ? `\n  gate said: ${m.detail.slice(0, 240)}` : ""}`);
}
