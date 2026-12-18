import { describe, expect, test } from "bun:test";
import { createRequire } from "node:module";
import { join } from "node:path";
import { packageDir } from "../../src/omp/install";
import { SHIP_STAGES, SHIP_WORK } from "../../src/shared/sessions";
import { commands } from "./agent/extensions/shell/commands";

type Review = { label: string; box: string; pathsFile: string; withoutPaths: boolean };
type Reviews = Record<string, { needed: boolean; done: boolean; fastPath?: true }>;
// Imported by path, not statically: a static import pulls the extension into `tsc`, where its `@oh-my-pi/pi-coding-agent` import does not resolve.
type FixWork = "fix_ci" | "fix_comments";
type Fixes = Partial<Record<FixWork, { rounds: number; defects: string[][] }>>;
type Contract = { goal: string; constraints: string[]; files_to_change: string[]; test_first: string | null; done_when: string[] };
type PrStatus = { botThreads: number; botDefects?: string[]; humanThreads: number; changesRequested: boolean; bugbot: string; head: string };
const extension: {
	ghPr(words: string[], sub: "create" | "ready"): string[] | undefined;
	prSelector(args: string[]): string[];
	selectorOwner(selector: string[]): string | undefined;
	otherOwner(owner: string | undefined, repo: string | undefined): boolean;
	publishBlocker(body: string, reviews: Reviews): string | undefined;
	reviewsOf(body: string, files: string[], changedFiles: number, read: (pathsFile: string) => string | undefined, changedLines?: number): Reviews;
	reviewNeeded(review: Review, paths: string | undefined, files: string[], changedFiles: number): boolean;
	authDiagnosis(credentials: { host: string; state: string; active: boolean; login: string; tokenSource: string }[], dotenvFiles: Record<string, string>): string | undefined;
	REVIEWS: Record<string, Review>;
	PROOF_BOX: string;
	renderLines(state: { stage: string; issue?: string; updatedAt: string }): string[];
	STAGES: readonly string[];
	LIVE_WORK: readonly string[];
	FIX_BUDGET: number;
	startFix(fixes: Fixes | undefined, work: FixWork, defects: string[] | undefined): { fixes: Fixes; round: number } | { round: number; refusal: string };
	settleFixes(fixes: Fixes | undefined, status: object | undefined): Fixes | undefined;
	repoRelative(path: string): boolean;
	plannedTestEdits(contract: Contract): string[];
	withRejected(rejected: string[] | undefined, approach: string): string[];
	planBrief(state: { contract?: Contract; rejected?: string[] }): string | undefined;
	FAST_PATH: { lines: number; files: number };
	withFastPath(stage: string, outputs: object, reviews: Reviews | undefined): object;
	missingOutput(stage: string, from: string, outputs: object | undefined): { stage: string; argument: string } | undefined;
	nextAction(state: { stage: string; autopilot?: true; work?: string }): string;
	parsePr(pr: object, read: (pathsFile: string) => string | undefined): PrStatus;
	liveNeeds(status: PrStatus): { kind: string; detail: string }[];
	bugbotRefusal(status: PrStatus): string | undefined;
	bugbotAskDue(status: PrStatus & { draft: boolean; state: string }, asked: string | undefined): boolean;
	NEXT: Record<string, string>;
	seenOnScreen(entries: object[], paths: string): boolean;
	unseenRefusal(action: string, uiFiles: string[]): string | undefined;
	uiFilesOf(paths: string | undefined, files: string[]): string[];
	remoteRepositories(stdout: string): string[];
	prSchemaOf(zod: unknown): { parse(value: unknown): object };
} = await import(join(import.meta.dir, "agent/extensions/ship.ts"));
const { ghPr, prSelector, selectorOwner, otherOwner, publishBlocker, reviewsOf, reviewNeeded, authDiagnosis, REVIEWS, PROOF_BOX, renderLines } = extension;
const THERMONUCLEAR = REVIEWS.thermonuclear.box;
const INTERFACE = REVIEWS.interface_review.box;

describe("remote repositories", () => {
	test("a fork checkout counts as a checkout of the fork and of upstream, over SSH and HTTPS", () => {
		const remotes = [
			"fork\tgit@github.com:MaisonnatM/hey-api.git (fetch)",
			"fork\tgit@github.com:MaisonnatM/hey-api.git (push)",
			"origin\thttps://github.com/hey-api/hey-api.git (fetch)",
			"mirror\tssh://git@gitlab.example.com:2222/team/app (fetch)",
		].join("\n");
		expect(extension.remoteRepositories(remotes)).toEqual(["github.com/maisonnatm/hey-api", "github.com/hey-api/hey-api", "gitlab.example.com/team/app"]);
	});
});

describe("the ship widget", () => {
	test("the dashboard reads the same stages and live work the extension records", () => {
		expect([...extension.STAGES]).toEqual([...SHIP_STAGES]);
		expect([...extension.LIVE_WORK]).toEqual([...SHIP_WORK]);
	});

	test("plans after the ticket and before implementing, with the PR stages on the second row", () => {
		expect(renderLines({ stage: "plan", issue: "ENG-1", updatedAt: "" })).toEqual([
			"ship ENG-1",
			"✓ Ticket  ▶ Plan  ○ Implement  ○ Draft PR",
			"○ Interface review  ○ Thermonuclear  ○ Ready gate  ○ Live for review  ○ Merged",
		]);
	});

	test("a run past the ticket step without an issue says it has no ticket, not that one is still coming", () => {
		expect(renderLines({ stage: "ticket", updatedAt: "" })[0]).toBe("ship (no ticket yet)");
		expect(renderLines({ stage: "plan", updatedAt: "" })[0]).toBe("ship (no ticket)");
	});
});

/** The `gh pr view` selector of each `gh pr ready` a bash line runs. */
function readySelectors(line: string): string[][] {
	return commands(line).flatMap(words => {
		const ready = ghPr(words, "ready");
		return ready ? [prSelector(ready)] : [];
	});
}

describe("ship command parsing", () => {
	test.each([
		["gh pr ready 23 >/dev/null", [["23"]]],
		["gh pr ready 314 2>&1", [["314"]]],
		["gh pr ready 5 -R a/b", [["5", "--repo", "a/b"]]],
		["gh pr -R a/b ready 5", [["5", "--repo", "a/b"]]],
		["gh pr --repo=a/b ready 5 -R c/d", [["5", "--repo", "c/d"]]],
		['rg "gh pr ready" f', []],
		["cd x && gh pr ready 4", [["4"]]],
		["gh pr ready 6 > out.txt 2> err.txt", [["6"]]],
		["gh pr ready --repo=a/b feature-branch &>/dev/null", [["feature-branch", "--repo", "a/b"]]],
		["GH_DEBUG=1 gh pr ready 8 | cat; echo 'gh pr ready 9'", [["8"]]],
		["(cd x; gh pr ready)", [[]]],
		["env -u GITHUB_TOKEN gh pr ready 51", [["51"]]],
		["A=1 env -i --unset GH_TOKEN -C /tmp B=2 gh pr ready 6", [["6"]]],
	])("%s", (line, selectors) => {
		expect(readySelectors(line)).toEqual(selectors);
	});

	test("separators inside quotes stay in their word", () => {
		expect(commands(`gh pr create --draft --title "a; b && c | d" --body 'x & y'`)).toEqual([
			["gh", "pr", "create", "--draft", "--title", "a; b && c | d", "--body", "x & y"],
		]);
	});

	test.each([
		[["5", "--repo", "a/b"], "a"],
		[["5", "--repo", "github.com/a/b"], "a"],
		[["https://github.com/dustinspecker/awesome-eslint/pull/12"], "dustinspecker"],
		[["12"], undefined],
	])("the owner of %j", (selector, owner) => {
		expect(selectorOwner(selector)).toBe(owner);
	});

	test.each([
		["dustinspecker", "maxence/omp-agents", true],
		["Maxence", "maxence/omp-agents", false],
		["dustinspecker", undefined, false],
		[undefined, "maxence/omp-agents", false],
	])("%s against %s differs: %s", (owner, repo, differs) => {
		expect(otherOwner(owner, repo)).toBe(differs);
	});
});

describe("publish gate", () => {
	const reviewed = `## Checks\n${THERMONUCLEAR}`;
	/** Why a PR with this body changing `files` may not go live, from a checkout holding the paths files `checkout` maps by name. */
	const blocker = (body: string, files: string[], checkout: Record<string, string> = {}) =>
		publishBlocker(body, reviewsOf(body, files, files.length, paths => checkout[paths]));
	const noThermonuclear = { ".omp/review-paths": "src/shared/**\n" };
	const ui = { ".omp/ui-paths": "web/**/*.tsx\n" };

	test("a reviewed PR without a proof box goes live", () => {
		expect(blocker(reviewed, ["README.md"])).toBeUndefined();
	});

	test("an unreviewed PR is blocked on the review", () => {
		expect(blocker(PROOF_BOX, ["README.md"])).toContain(THERMONUCLEAR);
	});

	test("an unreviewed PR that needs no review goes live", () => {
		expect(blocker("## Summary", ["README.md"], noThermonuclear)).toBeUndefined();
	});

	test("an unreviewed PR that needs no review is still blocked on the box when it changes the interface", () => {
		const reason = blocker(`${INTERFACE}\n${PROOF_BOX}`, ["web/app.tsx"], { ...noThermonuclear, ...ui });
		expect(reason).toContain(PROOF_BOX);
		expect(reason).not.toContain(THERMONUCLEAR);
	});

	const interfaceReviewed = `${reviewed}\n${INTERFACE}`;

	test.each([PROOF_BOX, `  ${PROOF_BOX} (UI changes: run verify-yampa, attach screenshot)`])("a reviewed PR changing the interface with %j is blocked on the box", box => {
		const reason = blocker(`${interfaceReviewed}\n${box}`, ["web/app.tsx"], ui);
		expect(reason).toContain(PROOF_BOX);
		expect(reason).toContain(".omp/ui-paths");
		expect(reason).not.toContain(THERMONUCLEAR);
	});

	test("an unchecked box blocks when GitHub lists fewer changed files than the PR has", () => {
		expect(publishBlocker(`${interfaceReviewed}\n${PROOF_BOX}`, reviewsOf(interfaceReviewed, ["README.md"], 2, paths => ui[paths as keyof typeof ui]))).toContain(PROOF_BOX);
	});

	test.each([
		["no ui paths", ["web/app.tsx"], {}],
		["no changed file the ui paths match", ["README.md"], ui],
	] as const)("a reviewed PR with an unchecked box and %s goes live", (_, files, checkout) => {
		expect(blocker(`${reviewed}\n${PROOF_BOX}`, [...files], checkout)).toBeUndefined();
	});

	test.each(["- [x] Browser proof", "- [X] Browser proof (UI changes)"])("a reviewed PR changing the interface with %j goes live", box => {
		expect(blocker(`${interfaceReviewed}\n${box}`, ["web/app.tsx"], ui)).toBeUndefined();
	});

	test("a PR changing a file the ui paths match is blocked on the interface box, before the thermonuclear one", () => {
		expect(blocker("## Summary", ["web/app.tsx"], ui)).toBe(
			"Blocked: the PR is not live until the Interface review stage is done. Run it, apply and push its fixes, then add `- [x] Interface review` to the PR body.",
		);
		expect(blocker(reviewed, ["web/app.tsx"], ui)).toContain(INTERFACE);
	});

	test("a PR with both boxes goes live", () => {
		expect(blocker(`${reviewed}\n${INTERFACE}`, ["web/app.tsx"], ui)).toBeUndefined();
	});

	test("a repository without ui paths is never blocked on the interface box", () => {
		expect(blocker(reviewed, ["web/app.tsx"])).toBeUndefined();
	});
});

describe("review paths", () => {
	const paths = "# Shared contracts\nsrc/shared/protocol.ts\n\n  templates/omp/agent/extensions/**  # the kit's gates\n";
	const thermonuclear = REVIEWS.thermonuclear;

	test("a repository without review paths reviews every change", () => {
		expect(reviewNeeded(thermonuclear, undefined, ["README.md"], 1)).toBe(true);
	});

	test("a change that matches no glob needs no review", () => {
		expect(reviewNeeded(thermonuclear, paths, ["README.md", "src/shared/protocol.test.ts"], 2)).toBe(false);
	});

	test.each(["src/shared/protocol.ts", "templates/omp/agent/extensions/github/access.ts"])("a change to %s needs the review", file => {
		expect(reviewNeeded(thermonuclear, paths, ["README.md", file], 2)).toBe(true);
	});

	test("comments and blank lines match nothing", () => {
		expect(reviewNeeded(thermonuclear, "# src/shared/protocol.ts\n\n", ["src/shared/protocol.ts"], 1)).toBe(false);
	});

	test("a change list GitHub cut short needs the review", () => {
		expect(reviewNeeded(thermonuclear, paths, ["README.md"], 101)).toBe(true);
	});
});

describe("ui paths", () => {
	const paths = "web/**/*.tsx\nweb/**/*.css\n";
	const review = REVIEWS.interface_review;

	test.each([[["web/app.tsx"], 1], [["README.md"], 101]])("a repository without ui paths never needs the interface review (%j of %d)", (files, changedFiles) => {
		expect(reviewNeeded(review, undefined, files, changedFiles)).toBe(false);
	});

	test.each([["web/components/row.tsx", true], ["web/styles/app.css", true], ["src/server/wire.ts", false]])("a change to %s needs the interface review: %s", (file, needed) => {
		expect(reviewNeeded(review, paths, [file], 1)).toBe(needed);
	});

	test("with ui paths, a change list GitHub cut short needs the interface review", () => {
		expect(reviewNeeded(review, paths, ["README.md"], 101)).toBe(true);
	});
});

describe("GitHub auth diagnosis", () => {
	const keyring = { host: "github.com", state: "success", active: false, login: "octocat", tokenSource: "keyring" };
	const token = { host: "github.com", state: "error", active: true, login: "", tokenSource: "GITHUB_TOKEN" };

	test.each(["success", "timeout"])("an active credential in state %s is not diagnosed as rejected", state => {
		expect(authDiagnosis([{ ...keyring, active: true, state }], {})).toBeUndefined();
	});

	test("a rejected keyring login asks for a new login", () => {
		expect(authDiagnosis([{ ...keyring, active: true, state: "error" }], {})).toContain("gh auth login -h github.com");
	});

	test("a rejected token with no working login to fall back to needs a replacement or a new login", () => {
		const diagnosis = authDiagnosis([token], { GITHUB_TOKEN: "/repo/.env" });
		expect(diagnosis).toContain("/repo/.env");
		expect(diagnosis).toContain("gh auth login");
	});
});

describe("fix rounds", () => {
	const { startFix, settleFixes, FIX_BUDGET } = extension;
	/** Starts a round of `work` for each list of defects it starts with, carrying the rounds a started one returns; the outcome of each. */
	function rounds(defects: (string[] | undefined)[], work: FixWork = "fix_ci", fixes?: Fixes) {
		return defects.map(started => {
			const next = startFix(fixes, work, started);
			if ("fixes" in next) fixes = next.fixes;
			return next;
		});
	}
	const refused = (outcomes: ReturnType<typeof rounds>) => outcomes.map(outcome => "refusal" in outcome);
	/** GitHub's status of an open PR under review whose checks read `checks`, with `threads` unresolved review threads. */
	const status = (checks: string, threads = 0) => ({ state: "OPEN", draft: false, conflicts: false, behind: false, botThreads: threads, humanThreads: 0, changesRequested: false, moreThreads: false, approved: false, checks, reviews: {}, head: "abc1234", bugbot: "none" });

	test(`the round after ${FIX_BUDGET} is refused and has the agent propose a split or a local CI run`, () => {
		const outcomes = rounds(Array(FIX_BUDGET + 1).fill(undefined));
		expect(refused(outcomes)).toEqual([false, false, false, true]);
		expect(outcomes.at(-1)).toMatchObject({ round: 4, refusal: expect.stringContaining("split the PR into smaller ones, or run the failing CI jobs' commands locally") });
		expect(rounds(Array(FIX_BUDGET + 1).fill(undefined), "fix_comments").at(-1)).toMatchObject({ refusal: expect.stringContaining("settle the open threads") });
	});

	test("a defect that survived two rounds in a row stalls the third, however many others came and went", () => {
		expect(refused(rounds([["lint", "test"], ["lint"], ["lint", "e2e"]]))).toEqual([false, false, true]);
		const thread = "src/a.ts: Bug: Missing null check";
		expect(rounds([[thread, "src/b.ts: Bug: Leak"], [thread], [thread]], "fix_comments").at(-1)).toMatchObject({ refusal: expect.stringContaining(`the same bot thread \`${thread}\` survived 2 rounds in a row`) });
		// The count stays at one, but each round fixed its defect and the reviewer found a new one: progress, not a stall.
		expect(refused(rounds([["a.ts: X"], ["a.ts: Y"], ["b.ts: Z"]], "fix_comments"))).toEqual([false, false, false]);
		expect(refused(rounds([["lint"], ["lint", "test"], ["test"]]))).toEqual([false, false, false]);
		expect(refused(rounds([["lint"], undefined, ["lint"]]))).toEqual([false, false, false]);
	});

	test("a fix GitHub shows done starts over, and one it does not keeps its rounds", () => {
		const spent: Fixes = { fix_ci: { rounds: FIX_BUDGET, defects: [["lint"], ["lint"]] }, fix_comments: { rounds: 2, defects: [["a.ts: X"]] } };
		expect(settleFixes(spent, status("pass", 1))).toEqual({ fix_comments: spent.fix_comments });
		expect(settleFixes(spent, status("pending", 1))).toEqual(spent);
		expect(settleFixes(spent, status("pass"))).toBeUndefined();
		expect(settleFixes(spent, status("none"))).toEqual({ fix_ci: spent.fix_ci });
		expect(rounds([["lint"]], "fix_ci", settleFixes(spent, status("pass", 1)))).toEqual([{ round: 1, fixes: { ...settleFixes(spent, status("pass", 1)), fix_ci: { rounds: 1, defects: [["lint"]] } } }]);
	});
});

describe("live review threads and Bugbot", () => {
	const { parsePr, liveNeeds, bugbotRefusal } = extension;
	const HEAD = "5fe16d53aaaa";
	const person = { __typename: "User", login: "bsaintot" };
	const bugbot = { __typename: "Bot", login: "cursor" };
	/** A review thread, unresolved unless `isResolved`, whose first comment `author` wrote; a deleted account is `null`. `repliedLast` when the user wrote its newest comment. */
	const thread = (author: object | null, isResolved = false, repliedLast = false) => ({ isResolved, comments: { nodes: [{ author }] }, latest: { nodes: [{ viewerDidAuthor: repliedLast }] } });
	const changes = { author: person, state: "CHANGES_REQUESTED", commit: { oid: HEAD } };
	/** GitHub's answer for an open PR at `HEAD` with these threads, reviews, pending review requests, and check suites on the head commit. */
	const pr = ({ threads = [] as object[], reviews = [] as object[], requested = [] as string[], suites = [] as object[], reviewDecision = null as string | null } = {}) => ({
		state: "OPEN", isDraft: false, mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", reviewDecision, body: "", changedFiles: 1, additions: 200, deletions: 0,
		headRefOid: HEAD, files: { nodes: [{ path: "README.md" }] },
		reviewThreads: { nodes: threads, pageInfo: { hasNextPage: false } },
		latestReviews: { nodes: reviews },
		reviewRequests: { nodes: requested.map(login => ({ requestedReviewer: { login } })) },
		commits: { nodes: [{ commit: { checkSuites: { nodes: suites }, statusCheckRollup: { state: "SUCCESS" } } }] },
	});
	const parse = (input: Parameters<typeof pr>[0]) => parsePr(pr(input), () => undefined);
	const cursorSuite = (status: string) => ({ app: { slug: "cursor" }, checkRuns: { nodes: status ? [{ name: "Cursor Bugbot", status }] : [] } });

	test("a bot thread's file and first comment survive the PR schema, so each finding gets its own defect", async () => {
		const finding = (path: string, body: string) => ({ isResolved: false, path, comments: { nodes: [{ author: bugbot, body }] }, latest: { nodes: [{ viewerDidAuthor: false }] } });
		// The zod omp hands extensions as `pi.zod`; this repository has no zod of its own.
		const z: unknown = await import(createRequire(join(packageDir, "package.json")).resolve("@oh-my-pi/omptype/zod"));
		const parsed = extension.prSchemaOf(z).parse(pr({ threads: [finding("src/a.ts", "### Null check missing\nThe value can be null."), finding("src/b.ts", "Leaked handle")] }));
		expect(parsePr(parsed, () => undefined).botDefects).toEqual(["src/a.ts: Null check missing", "src/b.ts: Leaked handle"]);
	});

	test("a thread a person started is reply_needed, ahead of a bot's thread, which stays fix_comments", () => {
		const status = parse({ threads: [thread(person), thread(bugbot), thread({ __typename: "User", login: "renovate[bot]" }), thread(null), thread(person, true)] });
		expect(status).toMatchObject({ botThreads: 2, humanThreads: 2 });
		expect(liveNeeds(status)).toEqual([
			{ kind: "reply_needed", detail: "2 unresolved threads a person started" },
			{ kind: "fix_comments", detail: "2 unresolved bot threads" },
		]);
	});

	test("a bot thread's fingerprint is its file and its first comment's first line, so a fix round tells a repeated finding from a new one", () => {
		const finding = (path: string, body: string, isResolved = false) => ({ isResolved, path, comments: { nodes: [{ author: bugbot, body }] }, latest: { nodes: [{ viewerDidAuthor: false }] } });
		const status = parse({ threads: [finding("src/a.ts", "### **Bug: Missing null check**\n\nThe value can be null."), finding("src/b.ts", "Bug: Leak", true), thread(person)] });
		expect(status.botDefects).toEqual(["src/a.ts: Bug: Missing null check"]);
	});

	test("a review requesting changes without a thread waits on a reply, not a fix", () => {
		expect(liveNeeds(parse({ reviews: [changes], reviewDecision: "CHANGES_REQUESTED" }))).toEqual([{ kind: "reply_needed", detail: "changes requested" }]);
	});

	test("a person's thread the user answered last, and changes re-requested from their reviewer, wait on the reviewer", () => {
		const status = parse({ threads: [thread(person, false, true)], reviews: [changes], requested: ["bsaintot"], reviewDecision: "CHANGES_REQUESTED" });
		expect(status).toMatchObject({ humanThreads: 0, changesRequested: false });
		expect(liveNeeds(status)).toEqual([]);
	});

	test.each([
		["no Cursor suite on the head", {}, "none"],
		["a Cursor suite still queued", { suites: [cursorSuite("")] }, "pending"],
		["a Bugbot run in progress", { suites: [cursorSuite("IN_PROGRESS")] }, "pending"],
		["a Bugbot review on an older commit only", { suites: [cursorSuite("QUEUED")], reviews: [{ author: bugbot, commit: { oid: "327126df" } }] }, "pending"],
		["a completed Bugbot run on the head", { suites: [cursorSuite("COMPLETED")] }, "reviewed"],
		["a Bugbot review of the head", { reviews: [{ author: { __typename: "Bot", login: "cursor[bot]" }, commit: { oid: HEAD } }] }, "reviewed"],
		["a person's review of the head", { suites: [cursorSuite("QUEUED")], reviews: [{ author: { __typename: "User", login: "cursor" }, commit: { oid: HEAD } }] }, "pending"],
	])("%s reads Bugbot as %s", (_, input, expected) => {
		expect(parse(input).bugbot).toBe(expected);
	});

	test("the PR goes live only once Bugbot reviewed its head and no bot thread is open", () => {
		const pending = bugbotRefusal(parse({ suites: [cursorSuite("QUEUED")] }));
		expect(pending).toContain(`head commit ${HEAD.slice(0, 7)}`);
		expect(pending).toContain("Wait until its `Cursor Bugbot` check completes");
		expect(pending).not.toContain("bugbot run");
		expect(bugbotRefusal(parse({ suites: [cursorSuite("COMPLETED")], threads: [thread(bugbot)] }))).toContain("1 unresolved review thread a bot started");
		expect(bugbotRefusal(parse({ suites: [cursorSuite("COMPLETED")], threads: [thread(person)] }))).toBeUndefined();
		expect(bugbotRefusal(parse({}))).toBeUndefined();
	});

	test.each<[string, Parameters<typeof pr>[0], boolean, string | undefined, boolean]>([
		["a draft Bugbot has not reviewed", { suites: [cursorSuite("QUEUED")] }, true, undefined, true],
		["a draft already asked about at this head", { suites: [cursorSuite("QUEUED")] }, true, HEAD, false],
		["a draft pushed since the last ask", { suites: [cursorSuite("QUEUED")] }, true, "327126df", true],
		["a draft Bugbot reviewed after a push", { suites: [cursorSuite("COMPLETED")] }, true, "327126df", false],
		["a draft where Cursor's app does not run", {}, true, undefined, false],
		["a PR under review, which Bugbot runs on by itself", { suites: [cursorSuite("QUEUED")] }, false, undefined, false],
	])("ship comments `bugbot run` on %s: %s", (_, input, draft, asked, due) => {
		expect(extension.bugbotAskDue({ ...parse(input), draft, state: "OPEN" }, asked)).toBe(due);
	});

	test("reply_needed tells the agent to draft replies through ask, never to commit on its own", () => {
		const next = extension.nextAction({ stage: "live", work: "reply_needed" });
		expect(next).toContain("`ask`");
		expect(next).toContain("Never edit, commit, or push in response to a person's thread on your own");
		expect(extension.nextAction({ stage: "live", work: "fix_ci" })).toBe(extension.NEXT.live);
	});
});

describe("plan contract", () => {
	const contract: Contract = { goal: "Ship it", constraints: [], files_to_change: ["src/a.ts", "src/a.test.ts", "web/b.test.tsx"], test_first: null, done_when: ["tests pass"] };

	test.each([
		["src/a.ts", true], ["./src/a.ts", true], ["a..b.ts", true],
		["/src/a.ts", false], ["~/a.ts", false], ["C:\\a.ts", false], ["src/../../a.ts", false], ["..\\a.ts", false], [" ", false],
	])("%s is repository-relative: %p", (path, expected) => {
		expect(extension.repoRelative(path)).toBe(expected);
	});

	test("the test files a contract changes are checked unless a constraint names test-change", () => {
		expect(extension.plannedTestEdits(contract)).toEqual(["src/a.test.ts", "web/b.test.tsx"]);
		expect(extension.plannedTestEdits({ ...contract, constraints: ["test-change: the refusal changes on purpose"] })).toEqual([]);
	});

	test("a rejected approach is added once, ignoring case and spacing", () => {
		const list = extension.withRejected(undefined, " Poll GitHub ");
		expect(list).toEqual(["Poll GitHub"]);
		expect(extension.withRejected(list, "poll   github")).toBe(list);
		expect(extension.withRejected(list, "A queue")).toEqual(["Poll GitHub", "A queue"]);
	});

	test("the brief lists the contract and the rejected approaches, and is absent without either", () => {
		expect(extension.planBrief({})).toBeUndefined();
		expect(extension.planBrief({ contract, rejected: ["Poll GitHub"] })).toBe([
			"Contract goal: Ship it", "Files to change:", "- src/a.ts", "- src/a.test.ts", "- web/b.test.tsx", "Test first: none",
			"Done when:", "- tests pass", "Rejected approaches, never to propose again:", "- Poll GitHub",
		].join("\n"));
	});
});

describe("fast path", () => {
	const checkout: Record<string, string> = { ".omp/ui-paths": "web/**\n", ".omp/review-paths": "src/shared/**\n" };
	/** The reviews of an unreviewed PR changing `files` by `lines` lines. */
	const reviewsFor = (files: string[], lines: number) => reviewsOf("## Summary", files, files.length, path => checkout[path], lines);
	/** The output advancing from the draft PR to the ready gate still lacks, once the fast path filled in what it skips. */
	const missingPastReviews = (reviews: Reviews) => extension.missingOutput("ready_gate", "draft_pr", extension.withFastPath("ready_gate", {}, reviews));

	test("a small diff passes both review gates with no verdicts, recorded as skipped", () => {
		const reviews = reviewsFor(["web/app.tsx", "README.md"], extension.FAST_PATH.lines);
		expect(Object.values(reviews).every(review => !review.needed && review.fastPath)).toBe(true);
		expect(publishBlocker("## Summary", reviews)).toBeUndefined();
		expect(missingPastReviews(reviews)).toBeUndefined();
		expect(extension.withFastPath("ready_gate", {}, reviews)).toEqual({ interface_review: { verdicts: [], skipped: "fast-path" }, thermonuclear: { verdicts: [], skipped: "fast-path" } });
	});

	test("verdicts the agent passed are kept", () => {
		const verdicts = { verdicts: [{ finding: "typo", verdict: "fixed" }] };
		expect(extension.withFastPath("ready_gate", { thermonuclear: verdicts }, reviewsFor(["README.md"], 3))).toMatchObject({ thermonuclear: verdicts });
	});

	test.each([
		["too many lines", ["web/app.tsx"], extension.FAST_PATH.lines + 1],
		["too many files", ["web/a.tsx", "web/b.tsx", "web/c.tsx", "web/d.tsx"], 4],
		["a schema file", ["web/app.tsx", "db/schema.prisma"], 4],
		["a migration", ["web/app.tsx", "db/migrations/0001_init.sql"], 4],
		["a shared contract", ["web/app.tsx", "src/shared/protocol.ts"], 4],
		["the landing checks", ["web/app.tsx", ".omp/land.json"], 4],
	])("a diff with %s still needs its reviews and their verdicts", (_, files, lines) => {
		const reviews = reviewsFor(files, lines);
		expect(Object.values(reviews).some(review => review.fastPath)).toBe(false);
		expect(publishBlocker("## Summary", reviews)).toContain(INTERFACE);
		expect(missingPastReviews(reviews)?.stage).toBe("thermonuclear");
	});

	test("a small change to a script the landing checks run needs the thermonuclear review though .omp/review-paths lists no such file", () => {
		const read = (path: string) => ({ ".omp/review-paths": "src/shared/**\n", ".omp/land.json": JSON.stringify({ checks: ["bun scripts/check-test-edits.ts"] }) })[path];
		expect(reviewsOf("## Summary", ["scripts/check-test-edits.ts"], 1, read, 3).thermonuclear).toEqual({ needed: true, done: false });
		expect(reviewsOf("## Summary", ["scripts/other.ts"], 1, read, 3).thermonuclear).toMatchObject({ needed: false, fastPath: true });
	});

	test("a PR whose size is unknown never takes the fast path", () => {
		expect(reviewsOf("## Summary", ["README.md"], 1, () => undefined).thermonuclear).toEqual({ needed: true, done: false });
	});
});

describe("autopilot", () => {
	test("the review stages stop waiting for the user's go, and the stops are listed until the merge", () => {
		expect(extension.nextAction({ stage: "interface_review" })).toContain("wait until the user approves the direction");
		const step = extension.nextAction({ stage: "interface_review", autopilot: true });
		expect(step).not.toContain("wait until the user approves the direction");
		expect(step).toContain("Autopilot stops and asks the user on:");
		expect(extension.nextAction({ stage: "live", autopilot: true })).toContain("call `land`");
		expect(extension.nextAction({ stage: "merged", autopilot: true })).not.toContain("Autopilot stops");
	});

	test("stages autopilot leaves alone keep their own next step", () => {
		expect(extension.nextAction({ stage: "implement", autopilot: true })).toStartWith(extension.NEXT.implement!);
	});
});

describe("the not-seen-on-screen gate", () => {
	const PATHS = "web/**/*.tsx\n";
	const call = (id: string, name: string, input: object, ok = true) => [
		{ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id, name, arguments: input }] } },
		{ type: "message", message: { role: "toolResult", toolCallId: id, toolName: name, isError: !ok } },
	];
	const uiEdit = call("e", "edit", { input: "[web/settings.tsx#1A2B]\nPUT 3.=3:\n+<Row />" });
	const browsed = call("b", "bash", { command: "bun scripts/browse.ts http://localhost:24816/settings" });
	/** Why draft_pr is refused for a branch changing `files` in a repository whose ui paths match `web/**\/*.tsx`, after the session's `entries`. */
	const refusal = (files: string[], entries: object[]) => (extension.seenOnScreen(entries, PATHS) ? undefined : extension.unseenRefusal("draft_pr is not recorded", extension.uiFilesOf(PATHS, files)));

	test("a UI change with no look on screen is refused, naming its UI files and how to lift the gate", () => {
		const reason = refusal(["web/settings.tsx", "src/a.ts"], uiEdit);
		expect(reason).toContain("`web/settings.tsx`");
		expect(reason).not.toContain("src/a.ts");
		expect(reason).toContain("bun scripts/browse.ts <url>");
		expect(refusal(["web/settings.tsx"], [])).toBeDefined();
	});

	test("a screenshot tool, an image read, or a browse.ts run after the last UI edit lifts the gate", () => {
		expect(refusal(["web/settings.tsx"], [...uiEdit, ...browsed])).toBeUndefined();
		expect(refusal(["web/settings.tsx"], [...uiEdit, ...call("r", "read", { path: "tmp/after.png" })])).toBeUndefined();
		expect(refusal(["web/settings.tsx"], [...uiEdit, ...call("s", "mcp__obscura_browser_screenshot", {})])).toBeUndefined();
	});

	test("reading again a screenshot read before the last UI edit does not lift the gate until a later call takes it again", () => {
		const look = call("r", "read", { path: "/tmp/runs-after.png" });
		const reread = (id: string, path = "/tmp/runs-after.png") => call(id, "read", { path });
		expect(refusal(["web/settings.tsx"], [...look, ...uiEdit, ...reread("r2")])).toBeDefined();
		expect(refusal(["web/settings.tsx"], [...look, ...uiEdit, ...reread("r2", "/tmp/runs-after.png:raw")])).toBeDefined();
		expect(refusal(["web/settings.tsx"], [...look, ...uiEdit, ...call("s", "bash", { command: "node shoot.mjs http://localhost:24816/settings /tmp/runs-after.png" }), ...reread("r2")])).toBeUndefined();
		expect(refusal(["web/settings.tsx"], [...look, ...uiEdit, ...reread("r2", "/tmp/runs-new.png")])).toBeUndefined();
	});

	test.each([
		["an edit", call("e2", "edit", { input: "[web/settings.tsx#3C4D]\nPUT 4.=4:\n+<Row />" })],
		["a write by absolute path", call("w", "write", { path: "/Users/me/wt/web/settings.tsx", content: "export {};" })],
		["a task naming the file", call("t", "task", { assignment: "Fix the spacing in web/settings.tsx." })],
	])("%s of a UI file after the look refuses again", (_, edit) => {
		expect(refusal(["web/settings.tsx"], [...uiEdit, ...browsed, ...edit])).toBeDefined();
	});

	test("a failed look does not lift the gate, and a non-UI edit or a failed UI edit does not set it back", () => {
		expect(refusal(["web/settings.tsx"], [...uiEdit, ...call("b2", "bash", { command: "bun scripts/browse.ts http://localhost:1" }, false)])).toBeDefined();
		expect(refusal(["web/settings.tsx"], [...uiEdit, ...browsed, ...call("w", "write", { path: "src/a.ts", content: "export {};" })])).toBeUndefined();
		expect(refusal(["web/settings.tsx"], [...uiEdit, ...browsed, ...call("f", "edit", { input: "[web/settings.tsx#1A2B]\nPUT 9.=9:\n+x" }, false)])).toBeUndefined();
	});

	test("tests and mock handlers never count as UI files, but a component changed beside its test still needs a look", () => {
		const tests = ["web/__tests__/runs-list.tsx", "web/runs-list.test.tsx", "web/runs-list.spec.tsx", "web/e2e/runs.tsx", "web/mocks/handlers.tsx", "web/api.msw.tsx"];
		expect(refusal(tests, call("t", "write", { path: "web/runs-list.test.tsx", content: "test();" }))).toBeUndefined();
		expect(refusal(["web/runs-list.tsx", "web/runs-list.test.tsx"], uiEdit)).toContain("`web/runs-list.tsx`");
		expect(refusal(["web/runs-list.tsx"], [...uiEdit, ...browsed, ...call("t", "write", { path: "/Users/me/wt/web/runs-list.test.tsx", content: "test();" })])).toBeUndefined();
	});

	test("a change with no UI file, or a repository without ui paths, is never gated", () => {
		expect(refusal(["src/server.ts", "docs/usage.md"], uiEdit)).toBeUndefined();
		expect(extension.unseenRefusal("draft_pr is not recorded", extension.uiFilesOf(undefined, ["web/a.tsx"]))).toBeUndefined();
	});
});

describe("ship gate bypasses", async () => {
	const { gateBypass }: { gateBypass(words: string[]): string | undefined } = await import(join(import.meta.dir, "agent/extensions/ship/publish.ts"));
	const bypass = (line: string): (string | undefined)[] => commands(line).map(gateBypass);

	test("an admin merge and the GraphQL ready mutation are refused, a plain or auto merge is not", () => {
		expect(bypass("cd x && gh pr merge 7 -R me/app --squash --admin")[1]).toContain("--admin");
		expect(bypass(`gh api graphql -f query='mutation{markPullRequestReadyForReview(input:{pullRequestId:"X"}){clientMutationId}}'`)[0]).toContain("ship gate");
		expect(bypass("gh pr merge 7 -R me/app --squash --auto")).toEqual([undefined]);
		expect(bypass("rg markPullRequestReadyForReview src")).toEqual([undefined]);
	});
});
