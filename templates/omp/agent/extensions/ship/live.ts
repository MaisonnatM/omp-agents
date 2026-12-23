import { appendFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { planBrief } from "./contract";
import { FAST_PATH, reviewsBefore, reviewsOf } from "./publish";
import { LABEL, type LiveWork, nextAction, type PrStatus, REVIEW_STAGES, REVIEWS, type ShipState, STAGES, type Stage, type StageOutputs } from "./stages";

/** Live work that repeats until GitHub shows it done, so it runs in counted rounds. */
export type FixWork = Extract<LiveWork, "fix_ci" | "fix_comments">;
export const isFixWork = (work: string | undefined): work is FixWork => work === "fix_ci" || work === "fix_comments";
/** The rounds of one fix: how many started, and the defects each round started with, failing checks' names or bot threads' fingerprints. */
export interface FixRounds {
	rounds: number;
	defects: string[][];
}
export type Fixes = Partial<Record<FixWork, FixRounds>>;
/** Rounds a PR gets for one fix before ship_stage refuses another and the agent proposes a split or a local CI run to the user. */
export const FIX_BUDGET = 3;
/** Fix rounds in a row one defect may survive before ship_stage calls the fix stalled. */
export const STALL_ROUNDS = 2;

/** Cumulative session usage, as omp's session usage statistics report it. */
export interface Spent {
	tokens: number;
	cost: number;
}

export interface Need {
	kind: LiveWork;
	detail: string;
}

export const PR_QUERY = `query($owner:String!,$name:String!,$n:Int!){repository(owner:$owner,name:$name){pullRequest(number:$n){
state isDraft mergeable mergeStateStatus reviewDecision body changedFiles additions deletions headRefOid
files(first:100){nodes{path}}
reviewThreads(first:100){nodes{isResolved path comments(first:1){nodes{author{__typename login} body}} latest:comments(last:1){nodes{viewerDidAuthor}}} pageInfo{hasNextPage}}
latestReviews(first:100){nodes{author{__typename login} state commit{oid}}}
reviewRequests(first:100){nodes{requestedReviewer{... on User{login}}}}
commits(last:1){nodes{commit{checkSuites(first:50){nodes{app{slug} checkRuns(first:20){nodes{name status}}}}
statusCheckRollup{state contexts(first:100){totalCount nodes{
... on CheckRun{name status conclusion} ... on StatusContext{context state}}}}}}}}}}`;

interface CheckContext {
	name?: string;
	status?: string;
	conclusion?: string | null;
	context?: string;
	state?: string;
}

interface CheckRollup {
	state: string;
	contexts?: { totalCount: number; nodes: CheckContext[] };
}

interface PrResponse {
	state: "OPEN" | "MERGED" | "CLOSED";
	isDraft: boolean;
	mergeable: string;
	mergeStateStatus: string;
	reviewDecision: string | null;
	body: string;
	changedFiles: number;
	additions: number;
	deletions: number;
	files: { nodes: { path: string }[] };
	headRefOid: string;
	/** `latest` is the thread's newest comment: `viewerDidAuthor` when the user wrote it, so the thread waits on the reviewer. */
	reviewThreads: { nodes: { isResolved: boolean; path?: string; comments: { nodes: { author: Author | null; body?: string }[] }; latest: { nodes: { viewerDidAuthor: boolean }[] } }[]; pageInfo: { hasNextPage: boolean } };
	latestReviews: { nodes: { author: Author | null; state?: string; commit: { oid: string } | null }[] };
	/** Reviewers asked for a review and yet to give it; a team has no `login`. */
	reviewRequests: { nodes: { requestedReviewer: { login?: string } | null }[] };
	commits: { nodes: { commit: { checkSuites: { nodes: CheckSuite[] }; statusCheckRollup: CheckRollup | null } }[] };
}

/** The account GitHub names as a comment's or review's author: `__typename` is `Bot` for an app, `User` for a person. */
interface Author {
	__typename: string;
	login: string;
}

/** A GitHub App's checks on a commit; `app` is `null` for a suite no app owns. */
interface CheckSuite {
	app: { slug: string } | null;
	checkRuns: { nodes: { name: string; status: string }[] };
}

/** Whether GitHub reports `author` as an app rather than a person: a `Bot` account, or a login ending in `[bot]` as REST writes it. A deleted account, `null`, counts as a person. */
export const isBot = (author: Author | null | undefined): boolean => author?.__typename === "Bot" || author?.login.endsWith("[bot]") === true;

/** Cursor's GitHub App, whose check suite on a commit shows the repository runs Bugbot, and Bugbot's check run in that suite. */
const BUGBOT_APP = "cursor";
const BUGBOT_RUN = "Cursor Bugbot";

/** Bugbot on the PR's head commit: `none` when Cursor's app runs no check suite there, `reviewed` once its Bugbot run completed or Bugbot reviewed that commit, else `pending`. */
function bugbotOf(pr: PrResponse): PrStatus["bugbot"] {
	if (pr.latestReviews.nodes.some(review => isBot(review.author) && review.author?.login.replace(/\[bot\]$/, "") === BUGBOT_APP && review.commit?.oid === pr.headRefOid)) return "reviewed";
	const suites = (pr.commits.nodes[0]?.commit.checkSuites.nodes ?? []).filter(suite => suite.app?.slug === BUGBOT_APP);
	if (suites.length === 0) return "none";
	return suites.some(suite => suite.checkRuns.nodes.some(run => run.name === BUGBOT_RUN && run.status === "COMPLETED")) ? "reviewed" : "pending";
}

/**
 * Whether ship comments `bugbot run` on the PR now: Bugbot skips a draft by itself, so ship asks it once per head commit of a draft it has not reviewed.
 * `asked` is the head ship last asked about, so a push to the draft asks again only when Bugbot has not reviewed the new head.
 */
export function bugbotAskDue(s: PrStatus, asked: string | undefined): boolean {
	return s.state === "OPEN" && s.draft && s.bugbot === "pending" && s.head !== asked;
}

/** The comment that starts Bugbot on a draft PR. */
export const BUGBOT_ASK = "bugbot run";

/**
 * Why the PR may not go live yet, or `undefined` when it may: where Cursor's app runs, Bugbot must have reviewed the head commit, and no unresolved thread a bot started may remain.
 * A push moves the head, so the PR waits for Bugbot again after every fix round.
 */
export function bugbotRefusal(s: PrStatus): string | undefined {
	if (s.bugbot === "pending") return `Bugbot has not reviewed the PR's head commit ${s.head.slice(0, 7)} yet. Wait until its \`${BUGBOT_RUN}\` check completes, fix what it finds, then retry.`;
	if (s.botThreads > 0) return `${s.botThreads} unresolved review thread${s.botThreads === 1 ? "" : "s"} a bot started remain on the PR. Fix or answer each, resolve it, then retry.`;
	return undefined;
}

/** Why a `git push` waits during reply_needed: a person's review thread gets a reply the user approves, never a commit the agent pushes on its own. */
export const REPLY_PUSH_REFUSAL = "Blocked: a person started an unresolved review thread on this PR, so ship is on Reply to reviewers, where a push waits for the user. Draft a reply to each thread and show the drafts to the user with `ask`; push only a change they approved, and confirm the push when asked.";

/** A check that fails until someone approves, such as a `human-review` job: it waits on review, not on a CI fix. */
const REVIEW_GATE = /review|approv/i;
const FAILED: Record<string, true> = { FAILURE: true, ERROR: true, TIMED_OUT: true, CANCELLED: true, STARTUP_FAILURE: true, ACTION_REQUIRED: true };

function contextState(c: CheckContext): PrStatus["checks"] {
	if (c.name === undefined) return c.state === "SUCCESS" ? "pass" : FAILED[c.state ?? ""] ? "fail" : "pending";
	if (c.status !== "COMPLETED") return "pending";
	return FAILED[c.conclusion ?? ""] ? "fail" : "pass";
}

/**
 * The head commit's checks, leaving out a failing review gate while the PR waits for approval, so it reads as waiting
 * for review rather than CI to fix. GitHub's rollup stands when it has more checks than the query returned.
 */
function checksOf(rollup: CheckRollup | null | undefined, approved: boolean): PrStatus["checks"] {
	if (!rollup) return "none";
	const state = rollup.state === "SUCCESS" ? "pass" : rollup.state === "FAILURE" || rollup.state === "ERROR" ? "fail" : "pending";
	const contexts = rollup.contexts;
	if (state !== "fail" || approved || !contexts || contexts.totalCount > contexts.nodes.length) return state;
	const checks = contexts.nodes.map(c => ({ name: c.name ?? c.context ?? "", state: contextState(c) }));
	const rest = checks.filter(c => !(c.state === "fail" && REVIEW_GATE.test(c.name)));
	if (rest.length === checks.length || rest.some(c => c.state === "fail")) return "fail";
	return rest.some(c => c.state === "pending") ? "pending" : "pass";
}

/** The names of the head commit's failing checks, once each, apart from review gates, which wait on review rather than a CI fix. */
function failingOf(rollup: CheckRollup | null | undefined): string[] {
	const names = (rollup?.contexts?.nodes ?? []).filter(c => contextState(c) === "fail").map(c => c.name ?? c.context ?? "");
	return [...new Set(names.filter(name => name && !REVIEW_GATE.test(name)))];
}

/** A bot thread's defect fingerprint: its file and its first comment's first line, such as Bugbot's title, so a finding posted again on a new thread reads the same. */
function threadDefect(path: string | undefined, body: string | undefined): string {
	const title = (body ?? "").split("\n").map(line => line.replace(/[#*_`>]/g, "").trim()).find(Boolean) ?? "";
	return `${path ?? ""}: ${title.slice(0, 120)}`;
}

/**
 * The PR's status; `read` returns the text of a paths file in the checkout, `undefined` when it has none.
 * A person's thread whose newest comment the user wrote, and a changes-requested review whose author was asked to review again, wait on the reviewer, so neither counts as a reply to write.
 */
export function parsePr(pr: PrResponse, read: (pathsFile: string) => string | undefined): PrStatus {
	const approved = pr.reviewDecision === "APPROVED";
	const open = pr.reviewThreads.nodes.filter(thread => !thread.isResolved);
	const bot = open.filter(thread => isBot(thread.comments.nodes[0]?.author));
	const humanThreads = open.filter(thread => !isBot(thread.comments.nodes[0]?.author) && thread.latest.nodes[0]?.viewerDidAuthor !== true).length;
	const reRequested = new Set(pr.reviewRequests.nodes.map(request => request.requestedReviewer?.login));
	return {
		state: pr.state,
		draft: pr.isDraft,
		conflicts: pr.mergeable === "CONFLICTING" || pr.mergeStateStatus === "DIRTY",
		behind: pr.mergeStateStatus === "BEHIND",
		botThreads: bot.length,
		botDefects: bot.map(thread => threadDefect(thread.path, thread.comments.nodes[0]?.body)),
		humanThreads,
		moreThreads: pr.reviewThreads.pageInfo.hasNextPage,
		changesRequested: pr.latestReviews.nodes.some(review => review.state === "CHANGES_REQUESTED" && !reRequested.has(review.author?.login)),
		approved,
		checks: checksOf(pr.commits.nodes[0]?.commit.statusCheckRollup, approved),
		failing: failingOf(pr.commits.nodes[0]?.commit.statusCheckRollup),
		reviews: reviewsOf(pr.body, pr.files.nodes.map(file => file.path), pr.changedFiles, read, pr.additions + pr.deletions),
		head: pr.headRefOid,
		bugbot: bugbotOf(pr),
	};
}

/** What a live PR needs, in the order to work it: conflicts, then threads a person started, which wait on the user, then the rest of the review, then CI. */
export function liveNeeds(s: PrStatus): Need[] {
	const needs: Need[] = [];
	if (s.conflicts) needs.push({ kind: "rebase", detail: "merge conflicts" });
	else if (s.behind) needs.push({ kind: "rebase", detail: "behind base" });
	const reply = [s.humanThreads > 0 ? `${s.humanThreads} unresolved thread${s.humanThreads === 1 ? "" : "s"} a person started` : "", s.changesRequested ? "changes requested" : ""];
	if (reply.some(Boolean)) needs.push({ kind: "reply_needed", detail: reply.filter(Boolean).join(", ") });
	if (s.moreThreads) needs.push({ kind: "fix_comments", detail: "more than 100 review threads; inspect the full thread list" });
	if (s.botThreads > 0) needs.push({ kind: "fix_comments", detail: `${s.botThreads} unresolved bot thread${s.botThreads === 1 ? "" : "s"}` });
	if (s.checks === "fail") needs.push({ kind: "fix_ci", detail: "checks failing" });
	return needs;
}

export function liveSummary(s: PrStatus): string {
	if (s.state === "MERGED") return "merged";
	if (s.state === "CLOSED") return "closed without merge";
	if (s.draft) return "draft; not live for review";
	const needs = liveNeeds(s);
	if (needs.length > 0) return needs.map(n => `${LABEL[n.kind]} (${n.detail})`).join(" · ");
	if (s.approved && s.checks !== "pending") return "approved, check forge mergeability";
	const waiting = s.bugbot === "pending" ? "waiting for Bugbot and review" : "waiting for review";
	return s.checks === "pending" ? `${waiting} · checks running` : waiting;
}

/** Whether GitHub's status shows `work` done: checks pass for fix_ci, never a new head with no checks yet; for fix_comments, no unresolved bot thread, and Bugbot reviewed the head the round pushed. */
export function fixDone(work: FixWork, s: PrStatus): boolean {
	return work === "fix_ci" ? s.checks === "pass" : s.botThreads === 0 && !s.moreThreads && s.bugbot !== "pending";
}

/** The fix rounds once `s` is GitHub's status: a fix it shows done starts over at its next round. */
export function settleFixes(fixes: Fixes | undefined, s: PrStatus | undefined): Fixes | undefined {
	if (!fixes || !s) return fixes;
	const open = Object.entries(fixes).filter(([work]) => isFixWork(work) && !fixDone(work, s));
	return open.length ? Object.fromEntries(open) : undefined;
}

/**
 * Starts the next round of `work`, whose `defects` as it starts are the failing checks' names for fix_ci or the bot threads'
 * fingerprints for fix_comments, `undefined` when GitHub's status did not say. Or says why it may not: the fix used its
 * whole budget, or one defect started this round and each of the {@link STALL_ROUNDS} before it, so those fixes left it.
 */
export function startFix(fixes: Fixes | undefined, work: FixWork, defects: readonly string[] | undefined): { fixes: Fixes; round: number } | { round: number; refusal: string } {
	const done = fixes?.[work] ?? { rounds: 0, defects: [] };
	const round = done.rounds + 1;
	const instead = work === "fix_ci"
		? "run the failing CI jobs' commands locally until they pass before the next push"
		: "settle the open threads with the reviewers before the next push";
	const ask = `Stop pushing, tell the user what you tried, and propose with \`ask\`: split the PR into smaller ones, or ${instead}. If they approve more rounds, call ship_stage({stage: '${work}', moreRounds: true}).`;
	if (done.rounds >= FIX_BUDGET) {
		return { round, refusal: `${LABEL[work]} has run ${FIX_BUDGET} rounds on this PR without GitHub showing it fixed, so round ${round} is not recorded. ${ask}` };
	}
	const seen = [...done.defects, [...(defects ?? [])]];
	const recent = seen.slice(-(STALL_ROUNDS + 1));
	const repeated = recent.length > STALL_ROUNDS ? recent[recent.length - 1]!.filter(defect => recent.every(started => started.includes(defect))) : [];
	if (repeated.length > 0) {
		const noun = work === "fix_ci" ? "failing check" : "bot thread";
		const named = repeated.map(defect => `\`${defect}\``).join(", ");
		return { round, refusal: `${LABEL[work]} stalled: the same ${noun}${repeated.length === 1 ? "" : "s"} ${named} survived ${STALL_ROUNDS} rounds in a row, so round ${round} is not recorded. ${ask}` };
	}
	return { fixes: { ...fixes, [work]: { rounds: round, defects: seen } }, round };
}

/** One `ship_stage` call as the trace records it. */
export interface TraceLine {
	ts: string;
	session: string;
	repo?: string;
	pr?: number;
	stage: Stage | LiveWork;
	model?: string;
	/** Tokens and cost the session spent since the previous traced stage, or since it started. */
	tokens: number;
	cost: number;
	/** The round of a fix stage, recorded or refused. */
	round?: number;
	/** The defects that fix round started with: failing checks' names, or bot threads' file and first line. */
	defects?: string[];
	/** For draft_pr and ready_gate in a checkout with `.omp/targeted-checks.json`: the commands it names for the branch's files, those that did not pass since the checkout last changed, and `unread` when the branch's files could not be read. */
	targeted?: { declared: string[]; missing: string[]; unread?: true };
	/**
	 * For draft_pr and ready_gate: the last passing check the call weighed, by its command's first line, and when ship recorded its proof, the
	 * checkout it read, that checkout's fingerprint then, and its fingerprint at this call, `null` when it could not be read; they differ when the proof went stale.
	 */
	proof?: { command: string; checkout?: string; fingerprint?: string; current?: string | null };
	/** GitHub's checks on the PR when the call read them: pass, fail, pending, or none. */
	checks?: PrStatus["checks"];
	recorded: boolean;
	/** Why the stage was not recorded, when the call said so. */
	refusal?: string;
	/** The stage outputs the call carried. */
	output?: StageOutputs;
	/** Whether GitHub's status put the PR's diff on the fast path, which skips both reviews; absent while the status is unknown. */
	fastPath?: boolean;
}

/** Appends `line` to the JSONL trace every `ship_stage` call naming a stage writes to, across this user's sessions and repositories, beside the kit's other GitHub state. */
export function appendTrace(line: TraceLine) {
	const file = join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "omp-agents", "ship-trace.jsonl");
	mkdirSync(dirname(file), { recursive: true });
	appendFileSync(file, `${JSON.stringify(line)}\n`);
}

export function renderLines(s: ShipState): string[] {
	const at = STAGES.indexOf(s.stage);
	const ref = [s.issue, s.pr ? `PR #${s.pr}${s.prStatus?.draft ? " (draft)" : ""}` : ""].filter(Boolean).join(" · ");
	const lines = [`ship ${ref || (at > 0 ? "(no ticket)" : "(no ticket yet)")}${s.autopilot ? " · autopilot" : ""}`];
	const mark = (stage: Stage) => {
		const i = STAGES.indexOf(stage);
		return `${i < at || s.stage === "merged" ? "✓" : i === at ? "▶" : "○"} ${LABEL[stage]}`;
	};
	const reviews = STAGES.indexOf(REVIEW_STAGES[0]);
	lines.push(STAGES.slice(0, reviews).map(mark).join("  "), STAGES.slice(reviews).map(mark).join("  "));
	if (s.stage === "live" && s.prStatus) lines.push(`Live: ${liveSummary(s.prStatus)}`);
	if (s.stage === "live" && s.work) lines.push(`Working on: ${LABEL[s.work]}`);
	for (const stage of REVIEW_STAGES) {
		const review = s.prStatus?.reviews[stage];
		const { label, pathsFile } = REVIEWS[stage];
		if (review?.needed && !review.done && reviewsBefore(s.stage).includes(stage) && at <= STAGES.indexOf("ready_gate")) lines.push(`${label} checkbox missing from the PR body`);
		if (review?.fastPath && s.stage === stage) lines.push(`${label} skipped on the fast path: the PR changes at most ${FAST_PATH.lines} lines in ${FAST_PATH.files} files, none a schema or shared-contract file`);
		else if (review && !review.needed && s.stage === stage) lines.push(`${label} not needed: \`${pathsFile}\` lists no changed file`);
	}
	if (s.note) lines.push(`Note: ${s.note}`);
	return lines;
}

export function statusText(s: ShipState): string {
	const ref = [s.issue, s.pr ? `#${s.pr}` : ""].filter(Boolean).join(" ");
	const where = s.stage === "live" ? `Live: ${s.work ? LABEL[s.work] : s.prStatus ? liveSummary(s.prStatus) : "…"}` : LABEL[s.stage];
	return `ship ${ref} › ${where}${s.autopilot ? " · autopilot" : ""}`.replace(/\s+/g, " ");
}

export function report(s: ShipState | undefined): string {
	if (!s) return "No /ship workflow in this session yet. Start with ship_stage({stage: 'ticket'}).";
	const lines = renderLines(s);
	lines.push(`Repo: ${s.repo ?? "unknown"}`);
	lines.push(`Next: ${nextAction(s)}`);
	const brief = planBrief(s);
	if (brief) lines.push(brief);
	for (const post of s.posts ?? []) lines.push(`Posted: ${post.kind} for PR #${post.pr}, ${post.ref}; do not post it again.`);
	if (s.stage === "live" && s.prStatus) {
		const needs = liveNeeds(s.prStatus);
		if (needs.length > 0) lines.push(`First need: ${LABEL[needs[0].kind]}. Record it with ship_stage({stage: '${needs[0].kind}'}).`);
	}
	return lines.join("\n");
}
