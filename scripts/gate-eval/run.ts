/**
 * Scores the harness gates on labeled past tool calls: each case in `cases.json` goes through the real rule function,
 * and the run prints precision and recall per gate plus every case whose verdict differs from its label.
 * `bun scripts/gate-eval/run.ts`
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { checkBash, checkEval, checkRead } from "../../templates/omp/agent/extensions/bash-guard/rules";
import { tickRefusal } from "../../templates/omp/agent/extensions/project/brief";
import { located } from "../../templates/omp/agent/extensions/shell/commands";
import { untrustedFetch } from "../../templates/omp/agent/extensions/untrusted-reader/rules";
import { mergeApproved } from "../../templates/omp/agent/extensions/ship/approval";
import { contentFingerprint, ProofTracker } from "../../templates/omp/agent/extensions/ship/proof";
import { ghPr, prSelector } from "../../templates/omp/agent/extensions/ship/publish";
import { staleStatusRefusal } from "../../templates/omp/agent/extensions/ship/status-source";
import { RULES } from "../lint/rules";

type Stage = string;
type ToolRun = { name: string; input: Record<string, unknown>; ok: boolean; checkout?: string; fingerprint?: string; beside?: true; written?: true; background?: "running" | "ended" };
type BranchCommit = { sha: string; files: string[] };
type TestFirst = { test_first: string | null };
type Planned = TestFirst & { files_to_change: string[]; constraints: string[] };
type Scope = { files_to_change: string[]; constraints: string[] };
type OpenPr = { number: number; headRefName: string; baseRefName: string; isCrossRepository: boolean };
// Imported by path, not statically: a static import pulls the extension into `tsc`, where its `@oh-my-pi/pi-coding-agent` import does not resolve.
const { fingerprintDir, opensLivePr, markIgnored, verificationRefusal, formatChecks, seenOnScreen, unseenRefusal, uiFilesOf, testFirstCheck, proofFilesOf, proofMixRefusal, scopeRefusal, stackBase, checkedContract }: {
	fingerprintDir(input: Record<string, unknown>, declared: string[][], cwd: string): string | undefined;
	opensLivePr(words: string[]): boolean;
	markIgnored(runs: ToolRun[], declared: string[][], cwd: string): ToolRun[];
	verificationRefusal(stage: Stage, runs: ToolRun[], declared: string[][], fingerprint?: string, targeted?: string[], formats?: string[]): string | undefined;
	formatChecks(ciLocalJson: string | undefined): string[];
	seenOnScreen(entries: object[], paths: string): boolean;
	unseenRefusal(action: string, uiFiles: string[]): string | undefined;
	uiFilesOf(paths: string | undefined, files: string[]): string[];
	testFirstCheck(contract: TestFirst, commits: BranchCommit[], base: string, changedSince: (sha: string, paths: string[]) => Promise<string[] | undefined>): Promise<string | undefined>;
	proofFilesOf(changed: string[], read: (path: string) => string | undefined): string[];
	proofMixRefusal(refused: string, changed: string[], proof: string[]): string | undefined;
	checkedContract(passed: Planned | undefined, recorded: Planned | undefined): Planned | undefined;
	scopeRefusal(stage: Stage, contract: Scope, changed: string[], base: string): string | undefined;
	stackBase<P extends OpenPr>(commits: string[], branch: string, trunk: string, prs: P[], forkOf: (pr: P) => Promise<string | undefined>): Promise<string | undefined>;
} = await import(join(import.meta.dir, "../../templates/omp/agent/extensions/ship.ts"));

type Handler = (event: object, ctx: object) => unknown;
const worktreeGuard: (pi: object) => void = (await import(join(import.meta.dir, "../../templates/omp/agent/extensions/worktree-guard.ts"))).default;

/** A recorded tool call inside a ship_stage case: the tool runs since the session's last edit, or the session's tool calls for the `unseen` rule. */
interface Run {
	name: string;
	ok: boolean;
	command?: string;
	async?: boolean;
	path?: string;
	/** For a `write` call: the text it saves. */
	content?: string;
	/** For a `task` call: the agent each of its tasks names. */
	agents?: string[];
	/** For a passing check: its checkout's content fingerprint while it ran. */
	fingerprint?: string;
	/** For a check: it ran beside another tool call. */
	beside?: true;
	/** For a bash call omp moved to the background: whether its job still runs. */
	background?: "running" | "ended";
	/** Whether it ran in one batch with the other runs so marked, which the real `ProofTracker` then watches in the scratch repository. */
	together?: true;
	/** For a run `together` with a check: the file it writes while that check runs. */
	writes?: string;
}

/** The input `Run` stands for. */
function runInput(run: Run): Record<string, unknown> {
	return {
		...(run.command === undefined ? {} : { command: run.command, async: run.async ?? false }),
		...(run.path === undefined ? {} : { path: run.path }),
		...(run.content === undefined ? {} : { content: run.content }),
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

/** The tracker after the runs of `runs` marked `together` ran as one batch in `repo`, each writing the file it `writes` before any result; `undefined` when none is marked. */
async function batchTracker(runs: Run[], repo: string): Promise<ProofTracker | undefined> {
	const batch = runs.flatMap((run, i) => (run.together ? [{ run, id: `r${i}` }] : []));
	if (batch.length === 0) return undefined;
	const tracker = new ProofTracker();
	for (const { run, id } of batch) {
		const check = run.name === "bash" ? run.command : undefined;
		await tracker.called(id, check, check === undefined ? undefined : fingerprintDir(runInput(run), [], repo), run.name);
	}
	for (const { writes } of batch.map(({ run }) => run)) {
		if (writes === undefined) continue;
		mkdirSync(dirname(join(repo, writes)), { recursive: true });
		writeFileSync(join(repo, writes), "export const changed = true;\n");
	}
	for (const { run, id } of batch) await tracker.answered({ toolCallId: id, toolName: run.name, input: runInput(run), isError: !run.ok });
	return tracker;
}

export interface Case {
	id: string;
	gate: "bash-guard" | "worktree-guard" | "untrusted-reader" | "ship" | "lint" | "project";
	/** The rule the case exercises: `secret`, `hooks`, `port`, `kill`, `push`, `local-main`, `script-edit` for bash-guard, `main-checkout`, `relative-path`, `unknown-directory` for worktree-guard, `gh` for the reader, `draft`, `verify`, `stale`, `unseen`, `approved-test`, `proof-mix`, `scope`, `same-call-contract`, `live-question`, which fires when putting a PR live still asks the user, or `fingerprint`, which fires when no fingerprint can stand for a check line, for ship, a rule id of `scripts/lint/rules.ts` for lint, `tick` for project. */
	rule: string;
	tool: "bash" | "read" | "edit" | "eval" | "ship_stage" | "write" | "project_update";
	/**
	 * For `unseen`: the session's tool calls, the files the branch changes, and the repository's `.omp/ui-paths`. For `verify`: the runs, `fingerprint`, the checkout's content fingerprint now, and `ciLocal`, whose format checks write no file, and `gitignore`, the repository's ignore rules.
	 * For `approved-test`: the contract's `testFirst`, the branch's `commits` oldest first, and `edited`, the tests whose content at the tip differs from the commit that approved them.
	 * For `same-call-contract`: the contract the call `passed`, the one `recorded` before it, and the branch's `commits` and `edited` tests as above.
	 * For `proof-mix`: the files the branch `changed` and the base's `landJson`, `ciLocal`, and `proofPaths`. For lint: the file's `path` and the `content` written to it.
	 * For `scope`: the contract's `filesToChange`, the `commits` the branch `feat` has past `main`, oldest first, and the `openPrs`, each with `fork`, the one of those commits where `feat` left its branch.
	 * For `live-question`: the `gh pr ready <number> -R <owner/name>` command, and what came before it in the session: the user's `answered` question, or a `message` delivered to it.
	 * For `tick`: the `session` that ticks a step, the one that holds it (`holder`), if any, and the project's `pilot`, if any.
	 */
	input: {
		command?: string;
		/** An `eval` cell's code. */
		code?: string;
		/** An `edit` call's payload; `path` then holds what omp derives from the payload's first row in square brackets before an extension sees the call. */
		payload?: string;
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
		gitignore?: string;
		proofPaths?: string;
		passed?: Planned;
		recorded?: Planned;
		filesToChange?: string[];
		openPrs?: (OpenPr & { fork?: string })[];
		answered?: { question: string; answer: string };
		message?: string;
		session?: string;
		holder?: string;
		pilot?: string;
	};
	/** `block` for bash-guard, worktree-guard, ship, lint, and project, `nudge` for the reader; `allow` when the gate should stay silent. */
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

/** A repository whose main checkout, `repo`, is on `main` and holds an ignored image, and its linked `worktree`; both are in `root`. */
function guardedCheckouts(): { root: string; repo: string; worktree: string } {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "gate-eval-worktrees-")));
	const repo = join(root, "app");
	const worktree = join(root, "app-wt/topic");
	const examples = join(repo, ".omp/design/examples");
	const git = (...args: string[]) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { stdio: "ignore" });
	mkdirSync(join(repo, "scripts"), { recursive: true });
	git("init", "-q", "-b", "main");
	for (const file of ["project.godot", "scripts/lobby.gd"]) writeFileSync(join(repo, file), "start\n");
	writeFileSync(join(repo, ".gitignore"), ".omp/design/examples/\n");
	git("add", ".");
	git("commit", "-q", "-m", "base");
	git("worktree", "add", "-q", "-b", "topic", worktree);
	mkdirSync(examples, { recursive: true });
	writeFileSync(join(examples, "rejected-pause-pause-en.png"), "");
	return { root, repo, worktree };
}

/** The worktree guard's answer to the case's call from a session that starts in the main checkout and has written in its worktree. */
async function worktreeVerdict({ tool, input }: Case, { repo, worktree }: { repo: string; worktree: string }): Promise<{ fired: boolean; detail: string }> {
	const hooks: Record<string, Handler> = {};
	worktreeGuard({ on: (name: string, handler: Handler) => { hooks[name] = handler; } });
	const ctx = { cwd: repo, hasUI: false, sessionManager: { getSessionId: () => "gate-eval" }, agent: { kind: "main" }, getAsyncJobSnapshot: () => ({ running: [], recent: [] }) };
	const call = async (toolName: string, args: object) => ((await hooks.tool_call!({ toolCallId: "call", toolName, input: args }, ctx)) as { reason?: string } | undefined)?.reason;
	const at = (text: string | undefined) => text?.replaceAll("{repo}", repo).replaceAll("{worktree}", worktree);
	try {
		await call("write", { path: join(worktree, "project.godot") });
		const reason = await call(tool, { command: at(input.command), path: at(input.path), input: at(input.payload) });
		return { fired: reason !== undefined, detail: reason ?? "" };
	} finally {
		await hooks.session_shutdown!({}, ctx);
	}
}

/** Runs one case through its gate. `repo` replaces `{repo}` in commands: a scratch git repository with a `main`, on a feature branch. In a bash-guard case it also replaces `{scratch}`, a temporary directory that exists. */
async function verdict(c: Case, repo: string): Promise<{ fired: boolean; detail: string }> {
	if (c.gate === "bash-guard") {
		// The scratch repository sits in the temporary directory, which a script may rewrite, so a script-edit case names a repository outside it.
		const at = c.rule === "script-edit" ? "/repo" : repo;
		const v = c.tool === "read" ? checkRead(c.input.path ?? "") : c.tool === "eval" ? checkEval((c.input.code ?? "").replaceAll("{repo}", at)) : checkBash((c.input.command ?? "").replaceAll("{repo}", at).replaceAll("{scratch}", repo), at);
		return { fired: v !== undefined, detail: v?.reason ?? "" };
	}
	if (c.gate === "lint") {
		const rule = RULES.find(r => r.id === c.rule);
		if (!rule) throw new Error(`gate-eval case ${c.id} names ${c.rule}, which is no rule in scripts/lint/rules.ts`);
		const path = c.input.path ?? "";
		const found = rule.appliesTo(path) ? rule.check(c.input.content ?? "", path) : [];
		return { fired: found.length > 0, detail: found.map(f => `line ${f.line}: ${f.message}`).join("; ") };
	}
	if (c.gate === "project") {
		const { session = "", holder, pilot } = c.input;
		const refusal = tickRefusal(pilot === undefined ? {} : { pilot: { sessionId: pilot, paused: false, maxSessions: 1 } }, { text: "step", done: false, sessionId: holder }, session);
		return { fired: refusal !== undefined, detail: refusal ?? "" };
	}
	if (c.gate === "untrusted-reader") {
		const fetch = untrustedFetch(c.input.command ?? "");
		return { fired: fetch !== undefined, detail: fetch ?? "" };
	}
	if (c.rule === "draft") {
		const live = located((c.input.command ?? "").replaceAll("{repo}", repo), repo).some(({ words }) => opensLivePr(words));
		return { fired: live, detail: live ? "opens a PR that is not a draft" : "" };
	}
	if (c.rule === "fingerprint") {
		const dir = fingerprintDir({ command: (c.input.command ?? "").replaceAll("{repo}", repo) }, [], repo);
		return { fired: dir === undefined, detail: dir === undefined ? "no fingerprint stands for the check" : "" };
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
	if (c.rule === "scope") {
		const { commits = [], openPrs = [], filesToChange = [] } = c.input;
		const base = await stackBase(commits.map(({ sha }) => sha), "feat", "main", openPrs, async pr => pr.fork);
		const changed = new Set(commits.slice(commits.findIndex(({ sha }) => sha === base) + 1).flatMap(({ files }) => files));
		const refusal = scopeRefusal("draft_pr", { files_to_change: filesToChange, constraints: [] }, [...changed], base ?? "main");
		return { fired: refusal !== undefined, detail: refusal ?? "" };
	}
	if (c.rule === "live-question") {
		const { command = "", answered, message } = c.input;
		const entries = answered
			? [
				{ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: "ask", name: "ask", arguments: { html: `<form>${answered.question}</form>` } }] } },
				{ type: "message", message: { role: "toolResult", toolCallId: "ask", toolName: "ask", content: [{ type: "text", text: "User answers:\n{}" }], details: { answers: [{ name: "q", ...answered }] } } },
			]
			: [{ type: "message", message: { role: "user", content: [{ type: "text", text: message }] } }];
		const asks = located(command, repo).some(({ words }) => {
			const ready = ghPr(words, "ready");
			if (!ready) return false;
			const [number, , name = ""] = prSelector(ready);
			return !mergeApproved({ repo: name, number: Number(number) }, entries);
		});
		return { fired: asks, detail: asks ? "asks before putting the PR live" : "" };
	}
	if (c.rule === "unseen") {
		const { uiPaths } = c.input;
		const refusal = uiPaths === undefined || seenOnScreen(branchOf(c.input.runs ?? []), uiPaths) ? undefined : unseenRefusal(`${c.input.stage ?? "draft_pr"} is not recorded`, uiFilesOf(uiPaths, c.input.changed ?? []));
		return { fired: refusal !== undefined, detail: refusal ?? "" };
	}
	const given = (c.input.runs ?? []).map(run => ({ ...run, command: run.command?.replaceAll("{repo}", repo) }));
	const tracker = await batchTracker(given, repo);
	const runs: ToolRun[] = given.map((run, i) => ({ name: run.name, ok: run.ok, input: runInput(run), ...(run.fingerprint === undefined ? tracker?.proofs.get(`r${i}`) : { checkout: repo, fingerprint: run.fingerprint }) }));
	const fingerprint = tracker ? await contentFingerprint(repo) : c.input.fingerprint;
	for (const [i, run] of given.entries()) {
		if (run.beside || tracker?.beside.has(`r${i}`)) runs[i].beside = true;
		if (tracker?.written.has(`r${i}`)) runs[i].written = true;
		if (run.background) runs[i].background = run.background;
	}
	if (c.input.gitignore !== undefined) for (const run of c.input.runs ?? []) if (run.path) mkdirSync(dirname(join(repo, run.path)), { recursive: true });
	writeFileSync(join(repo, ".git/info/exclude"), c.input.gitignore ?? "");
	const refusal = verificationRefusal(c.input.stage ?? "draft_pr", markIgnored(runs, [], repo), [], fingerprint, [], formatChecks(c.input.ciLocal));
	return { fired: refusal !== undefined, detail: refusal ?? "" };
}

export async function loadCases(): Promise<Case[]> {
	return (await Bun.file(join(import.meta.dir, "cases.json")).json()) as Case[];
}

export async function evaluate(cases: Case[]): Promise<{ scores: GateScore[]; mismatches: Mismatch[] }> {
	const repo = mkdtempSync(join(tmpdir(), "gate-eval-"));
	const guarded = cases.some(c => c.gate === "worktree-guard") ? guardedCheckouts() : undefined;
	try {
		execFileSync("git", ["init", "-q", "-b", "gate-eval", repo]);
		execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "base"]);
		execFileSync("git", ["-C", repo, "branch", "main"]);
		const tallies = new Map<string, GateScore>();
		const mismatches: Mismatch[] = [];
		for (const c of cases) {
			const { fired, detail } = await (guarded && c.gate === "worktree-guard" ? worktreeVerdict(c, guarded) : verdict(c, repo));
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
		for (const dir of [repo, guarded?.root]) if (dir) rmSync(dir, { recursive: true, force: true });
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
