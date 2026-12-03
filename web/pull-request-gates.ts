/**
 * A pull request's merge checklist: each gate that stands between it and its merge, read from its details, and the
 * verdict line those gates make, worded here with no model call.
 */
import type { PullRequestDetail, PullRequestThread, Reviewer, StackedPullRequest } from "../src/shared/github";
import { type ChecksPresentation, presentChecks } from "./pull-request-checks";
import { AND } from "./pull-requests-model";

/** One file of the pull request and whether you marked it viewed, after the marks made since the list was read. */
export interface ViewedFile {
	path: string;
	viewed: boolean;
}

/** The changed files with their viewed state once read, or the read's error, `null` while it is still on its way. */
export type FilesRead = { files: readonly ViewedFile[] } | { error: string | null };

interface GateBase {
	passed: boolean;
	/** One line that says where the gate stands, which never repeats its rows. */
	summary: string;
}

export type Gate = GateBase &
	(
		| { kind: "draft" }
		| { kind: "reviews"; reviewers: Reviewer[]; changesRequested: Reviewer[]; waiting: Reviewer[] }
		| { kind: "checks"; checks: ChecksPresentation }
		/**
		 * `count` is how many threads are open, at least the ones listed; `exact` is false while GitHub listed too few to
		 * tell. `waitingOnYou` holds the ids of the open threads whose last comment answers you.
		 */
		| { kind: "conversations"; open: PullRequestThread[]; count: number; exact: boolean; waitingOnYou: ReadonlySet<string> }
		/**
		 * `behind` is GitHub saying the base moved on, with `behindBy` commits when it counted them; `below` is the open
		 * pull request of the stack this one merges into, which merges first.
		 */
		| { kind: "branch"; conflicts: boolean; behind: boolean; behindBy: number | null; below: StackedPullRequest | null }
		/** `read` is `"files"` once the files are read, else `"reading"`, or `"error"` with `error` saying why. */
		| { kind: "files"; read: "files" | "reading" | "error"; error: string | null; unviewed: ViewedFile[]; total: number }
	);

export type GateKind = Gate["kind"];

export const GATE_LABELS: Record<GateKind, string> = {
	draft: "Draft",
	reviews: "Reviews",
	checks: "Checks",
	conversations: "Conversations",
	branch: "Branch",
	files: "Files",
};

/** Something broke, a failing check, a conflict, or a failed read, rather than waits on a person. */
export const isBroken = (gate: Gate): boolean =>
	!gate.passed && ((gate.kind === "checks" && gate.checks.state === "failing") || (gate.kind === "branch" && gate.conflicts) || (gate.kind === "files" && gate.read === "error"));

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

const logins = (people: readonly Reviewer[]): string => AND.format(people.map(person => person.login));

/** The open pull request of `stack`, top first, that `pr` merges into, if it sits on one. */
export function stackBelow(pr: Pick<PullRequestDetail, "owner" | "repo" | "number">, stack: readonly StackedPullRequest[]): StackedPullRequest | null {
	const at = stack.findIndex(member => member.owner === pr.owner && member.repo === pr.repo && member.number === pr.number);
	return at === -1 ? null : (stack[at + 1] ?? null);
}

function reviewsGate({ review, reviewers }: Pick<PullRequestDetail, "review" | "reviewers">): Gate {
	const changesRequested = reviewers.filter(r => r.state === "changes-requested");
	const approved = reviewers.filter(r => r.state === "approved");
	const commented = reviewers.filter(r => r.state === "commented");
	const waiting = reviewers.filter(r => r.state === "requested");
	const stances = [
		changesRequested.length > 0 && `Changes requested by ${logins(changesRequested)}`,
		approved.length > 0 && `Approved by ${logins(approved)}`,
		commented.length > 0 && `Comments from ${logins(commented)}`,
		waiting.length > 0 && `Waiting on ${logins(waiting)}`,
	].filter(stance => stance !== false);
	const summary = stances.length > 0 ? stances.join(" · ") : review === "none" ? "No review required" : "Nobody asked to review yet";
	return { kind: "reviews", passed: review === "approved" || review === "none", summary, reviewers, changesRequested, waiting };
}

/**
 * The open threads, and among them the ones that wait on you: on your own pull request, a thread whose last comment
 * someone else wrote. GitHub does not say who you are on someone else's, so nothing waits on you there.
 */
function conversationsGate({ threads, unresolved, author, byViewer }: Pick<PullRequestDetail, "threads" | "unresolved" | "author" | "byViewer">): Gate {
	const open = threads.filter(thread => !thread.resolved);
	const waitingOnYou = new Set(byViewer ? open.filter(thread => thread.comments.at(-1)?.author.login !== author.login).map(thread => thread.id) : []);
	const count = Math.max(open.length, unresolved.count);
	const { exact } = unresolved;
	const counted = count === 0 ? "More threads than GitHub listed" : `${exact ? "" : "At least "}${plural(count, "open thread")}`;
	const summary = count === 0 && exact ? (threads.length === 0 ? "No review threads" : `${plural(threads.length, "thread")} resolved`) : waitingOnYou.size > 0 ? `${counted}, ${waitingOnYou.size} waiting on you` : counted;
	return { kind: "conversations", passed: count === 0 && exact, summary, open, count, exact, waitingOnYou };
}

function branchGate({ conflicts, mergeState, behindBy, base }: Pick<PullRequestDetail, "conflicts" | "mergeState" | "behindBy" | "base">, below: StackedPullRequest | null): Gate {
	const behind = mergeState === "behind" || (behindBy ?? 0) > 0;
	const summary = conflicts
		? `Conflicts with ${base}`
		: behind
			? behindBy
				? `${plural(behindBy, "commit")} behind ${base}`
				: `Behind ${base}`
			: below
				? `Stacked on #${below.number}, which merges first`
				: `Up to date with ${base}`;
	return { kind: "branch", passed: !conflicts && !behind && below === null, summary, conflicts, behind, behindBy, below };
}

function filesGate(read: FilesRead): Gate {
	if (!("files" in read)) {
		const failed = read.error !== null;
		return { kind: "files", passed: false, summary: failed ? "Could not read the files" : "Reading files…", read: failed ? "error" : "reading", error: read.error, unviewed: [], total: 0 };
	}
	const unviewed = read.files.filter(file => !file.viewed);
	const total = read.files.length;
	const summary = unviewed.length === 0 ? (total === 1 ? "The one file viewed" : `All ${total} files viewed`) : `${total - unviewed.length} of ${plural(total, "file")} viewed`;
	return { kind: "files", passed: unviewed.length === 0, summary, read: "files", error: null, unviewed, total };
}

/**
 * Every gate `detail` must pass to merge, in the order a person clears them. `below` is the pull request of its stack
 * that merges first; `files` the changed files with their viewed state, and until they are read the Files gate fails.
 */
export function gatesOf(detail: PullRequestDetail, { below = null, files }: { below?: StackedPullRequest | null; files: FilesRead }): Gate[] {
	const draft = detail.state === "draft";
	const checks = presentChecks(detail.checkRuns);
	return [
		{ kind: "draft", passed: !draft, summary: draft ? "Nobody is asked to review a draft" : "Open for review" },
		reviewsGate(detail),
		{ kind: "checks", passed: checks.state === "passing" || checks.state === "none", summary: checks.text, checks },
		conversationsGate(detail),
		branchGate(detail, below),
		filesGate(files),
	];
}

/** What a failing gate asks for, as a clause of the verdict line. */
function nextStep(gate: Gate): string | null {
	if (gate.passed) return null;
	switch (gate.kind) {
		case "draft":
			return "mark it ready for review";
		case "reviews":
			return gate.changesRequested.length > 0
				? `answer ${logins(gate.changesRequested)}'s requested changes`
				: gate.waiting.length > 0
					? `get ${logins(gate.waiting)}'s approval`
					: "ask someone for a review";
		case "checks":
			return gate.checks.attention.length > 0 ? `fix ${plural(gate.checks.attention.length, "failing check")}` : `wait for ${plural(gate.checks.running.length, "running check")}`;
		case "conversations":
			return gate.count === 0 ? "check the threads on GitHub" : `resolve ${gate.exact ? "" : "at least "}${plural(gate.count, "thread")}`;
		case "branch":
			return gate.conflicts ? "resolve the conflicts" : gate.behind || !gate.below ? "update the branch" : `merge #${gate.below.number} first`;
		case "files":
			return gate.read === "files" ? `view ${plural(gate.unviewed.length, "more file")}` : "view the changed files";
		default: {
			const unhandled: never = gate;
			return unhandled;
		}
	}
}

/** How many gates still fail, and one line that says what clears them, or that nothing is left. */
export function verdictOf(gates: readonly Gate[]): { left: number; line: string } {
	const steps = gates.flatMap(gate => nextStep(gate) ?? []);
	const line = AND.format(steps);
	return { left: steps.length, line: steps.length === 0 ? "Nothing left to do but merge." : `${line.charAt(0).toUpperCase()}${line.slice(1)}.` };
}
