import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { SHIP_STAGES, SHIP_WORK } from "../../src/shared/sessions";
import { commands } from "./agent/extensions/shell/commands";

type Review = { label: string; box: string; pathsFile: string; withoutPaths: boolean };
type Reviews = Record<string, { needed: boolean; done: boolean; fastPath?: true }>;
// Imported by path, not statically: a static import pulls the extension into `tsc`, where its `@oh-my-pi/pi-coding-agent` import does not resolve.
type FixWork = "fix_ci" | "fix_comments";
type Fixes = Partial<Record<FixWork, { rounds: number; counts: number[] }>>;
type Contract = { goal: string; constraints: string[]; files_to_change: string[]; test_first: string | null; done_when: string[] };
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
	startFix(fixes: Fixes | undefined, work: FixWork, count: number | undefined): { fixes: Fixes; round: number } | { round: number; refusal: string };
	settleFixes(fixes: Fixes | undefined, status: object | undefined): Fixes | undefined;
	repoRelative(path: string): boolean;
	plannedTestEdits(contract: Contract): string[];
	withRejected(rejected: string[] | undefined, approach: string): string[];
	planBrief(state: { contract?: Contract; rejected?: string[] }): string | undefined;
	FAST_PATH: { lines: number; files: number };
	withFastPath(stage: string, outputs: object, reviews: Reviews | undefined): object;
	missingOutput(stage: string, from: string, outputs: object | undefined): { stage: string; argument: string } | undefined;
	nextAction(state: { stage: string; autopilot?: true }): string;
	NEXT: Record<string, string>;
	notSeenLine(text: string): string | undefined;
	unseenClaim(entries: object[]): string | undefined;
	unseenRefusal(action: string, uiFiles: string[], claim: string | undefined): string | undefined;
	uiFilesOf(paths: string | undefined, files: string[]): string[];
} = await import(join(import.meta.dir, "agent/extensions/ship.ts"));
const { ghPr, prSelector, selectorOwner, otherOwner, publishBlocker, reviewsOf, reviewNeeded, authDiagnosis, REVIEWS, PROOF_BOX, renderLines } = extension;
const THERMONUCLEAR = REVIEWS.thermonuclear.box;
const INTERFACE = REVIEWS.interface_review.box;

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
	/** Starts a round of `work` for each count, carrying the rounds a started one returns; the outcome of each. */
	function rounds(counts: (number | undefined)[], work: FixWork = "fix_ci", fixes?: Fixes) {
		return counts.map(count => {
			const next = startFix(fixes, work, count);
			if ("fixes" in next) fixes = next.fixes;
			return next;
		});
	}
	const refused = (outcomes: ReturnType<typeof rounds>) => outcomes.map(outcome => "refusal" in outcome);
	/** GitHub's status of an open PR under review whose checks read `checks`, with `threads` unresolved review threads. */
	const status = (checks: string, threads = 0) => ({ state: "OPEN", draft: false, conflicts: false, behind: false, unresolvedThreads: threads, changesRequested: false, moreThreads: false, approved: false, checks, reviews: {} });

	test(`the round after ${FIX_BUDGET} is refused and has the agent propose a split or a local CI run`, () => {
		const outcomes = rounds(Array(FIX_BUDGET + 1).fill(undefined));
		expect(refused(outcomes)).toEqual([false, false, false, true]);
		expect(outcomes.at(-1)).toMatchObject({ round: 4, refusal: expect.stringContaining("split the PR into smaller ones, or run the failing CI jobs' commands locally") });
		expect(rounds(Array(FIX_BUDGET + 1).fill(undefined), "fix_comments").at(-1)).toMatchObject({ refusal: expect.stringContaining("settle the open threads") });
	});

	test("a count that did not shrink for two rounds in a row stalls the third", () => {
		expect(refused(rounds([3, 3, 4], "fix_comments"))).toEqual([false, false, true]);
		expect(rounds([3, 3, 3]).at(-1)).toMatchObject({ refusal: expect.stringContaining("3 → 3 → 3") });
		expect(refused(rounds([3, 3, 3], "fix_ci", { fix_ci: { rounds: 0, counts: [4, 4] } }))).toEqual([false, false, true]);
		expect(refused(rounds([5, 4, 3]))).toEqual([false, false, false]);
		expect(refused(rounds([3, undefined, 3]))).toEqual([false, false, false]);
	});

	test("a fix GitHub shows done starts over, and one it does not keeps its rounds", () => {
		const spent: Fixes = { fix_ci: { rounds: FIX_BUDGET, counts: [2, 2] }, fix_comments: { rounds: 2, counts: [1] } };
		expect(settleFixes(spent, status("pass", 1))).toEqual({ fix_comments: spent.fix_comments });
		expect(settleFixes(spent, status("pending", 1))).toEqual(spent);
		expect(settleFixes(spent, status("pass"))).toBeUndefined();
		expect(rounds([2], "fix_ci", settleFixes(spent, status("pass", 1)))).toEqual([{ round: 1, fixes: { ...settleFixes(spent, status("pass", 1)), fix_ci: { rounds: 1, counts: [2] } } }]);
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
	])("a diff with %s still needs its reviews and their verdicts", (_, files, lines) => {
		const reviews = reviewsFor(files, lines);
		expect(Object.values(reviews).some(review => review.fastPath)).toBe(false);
		expect(publishBlocker("## Summary", reviews)).toContain(INTERFACE);
		expect(missingPastReviews(reviews)?.stage).toBe("thermonuclear");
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
	const reply = (text: string) => ({ type: "message", message: { role: "assistant", content: [{ type: "text", text }] } });
	const call = (id: string, name: string, input: object, ok = true) => [
		{ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id, name, arguments: input }] } },
		{ type: "message", message: { role: "toolResult", toolCallId: id, toolName: name, isError: !ok } },
	];
	const unseen = "**Done:** Grouped the providers.\n**Not verified:** I didn't open the Settings page in a browser.";
	/** Why draft_pr is refused for a branch changing `files` in a repository whose ui paths match `web/**\/*.tsx`, after the session's `entries`. */
	const refusal = (files: string[], entries: object[]) => extension.unseenRefusal("draft_pr is not recorded", extension.uiFilesOf("web/**/*.tsx\n", files), extension.unseenClaim(entries));

	test("a UI change whose last reply says it was not seen on screen is refused, naming its UI files, the reply's line, and how to look", () => {
		const reason = refusal(["web/settings.tsx", "src/a.ts"], [reply(unseen)]);
		expect(reason).toContain("`web/settings.tsx`");
		expect(reason).not.toContain("src/a.ts");
		expect(reason).toContain("I didn't open the Settings page in a browser.");
		expect(reason).toContain("scripts/browse.ts");
	});

	test("a UI change is allowed once a screenshot looked at it, or when the reply says it was seen", () => {
		expect(refusal(["web/settings.tsx"], [reply(unseen), ...call("b", "bash", { command: "bun scripts/browse.ts http://localhost:24816/settings" })])).toBeUndefined();
		expect(refusal(["web/settings.tsx"], [reply(unseen), ...call("r", "read", { path: "tmp/after.png" })])).toBeUndefined();
		expect(refusal(["web/settings.tsx"], [reply(unseen), ...call("s", "mcp__obscura_browser_screenshot", {})])).toBeUndefined();
		expect(refusal(["web/settings.tsx"], [reply("**Seen on screen:** before and after screenshots, tmp/before.png and tmp/after.png.")])).toBeUndefined();
	});

	test("a failed screenshot or a message beside a tool call does not clear the reply, and a later reply replaces it", () => {
		expect(refusal(["web/settings.tsx"], [reply(unseen), ...call("b", "bash", { command: "bun scripts/browse.ts http://localhost:1" }, false)])).toBeDefined();
		const narration = { type: "message", message: { role: "assistant", content: [{ type: "text", text: "Recording draft_pr." }, { type: "toolCall", id: "s", name: "ship_stage", arguments: {} }] } };
		expect(refusal(["web/settings.tsx"], [reply(unseen), narration])).toBeDefined();
		expect(refusal(["web/settings.tsx"], [reply(unseen), reply("**Seen on screen:** tmp/after.png")])).toBeUndefined();
	});

	test("a change with no UI file, or a repository without ui paths, is allowed whatever the reply says", () => {
		expect(refusal(["src/server.ts", "docs/usage.md"], [reply(unseen)])).toBeUndefined();
		expect(extension.unseenRefusal("draft_pr is not recorded", extension.uiFilesOf(undefined, ["web/a.tsx"]), "no screenshot")).toBeUndefined();
	});

	test.each([
		"**Not verified:** I didn't screenshot the new error row in a browser.",
		"**Not verified:** I didn't look at it in a browser and took no screenshots.",
		"**Not verified:** I didn't open the app or take a screenshot.",
		"**Not verified:** I didn't open either demo in a browser, so I haven't seen the marquee scroll.",
		"**Not verified:** I didn’t open the checks popover in a running dashboard.",
		"**Not verified:** the UI was not checked.",
		"**Not verified:** not seen on screen.",
	])("%s says the UI was not seen", line => {
		expect(extension.notSeenLine(`**Done:** Shipped.\n${line}`)).toBe(line);
	});

	test.each([
		"**Not verified:** CI was still running after the push.",
		"**Not verified:** I didn't open #7676 to confirm it has no changes beyond main.",
		"**Seen on screen:** the Settings page, tmp/after.png.",
	])("%s says nothing about the screen", line => {
		expect(extension.notSeenLine(line)).toBeUndefined();
	});
});
