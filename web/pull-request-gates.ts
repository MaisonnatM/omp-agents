/**
 * A pull request's merge checklist: each gate that stands between it and its merge, read from its details, and the
 * verdict line those gates make, worded here with no model call.
 */
import type { PullRequestCheck, PullRequestDetail, PullRequestThread, Reviewer, StackedPullRequest } from "../src/shared/github";

/** One file of the pull request and whether you marked it viewed, after the marks made since the list was read. */
export interface ViewedFile {
	path: string;
	viewed: boolean;
}

interface GateBase {
	passed: boolean;
	/** One line that says where the gate stands, which never repeats its rows. */
	summary: string;
}

export type Gate = GateBase &
	(
		| { kind: "draft" }
		| { kind: "reviews"; reviewers: Reviewer[]; changesRequested: Reviewer[]; waiting: Reviewer[] }
		| { kind: "checks"; failing: PullRequestCheck[]; running: PullRequestCheck[]; total: number }
		/** `waitingOnYou` holds the ids of the open threads whose last comment answers you. */
		| { kind: "conversations"; open: PullRequestThread[]; waitingOnYou: ReadonlySet<string>; exact: boolean }
		/** `below` is the open pull request of the stack this one merges into, which merges first. */
		| { kind: "branch"; conflicts: boolean; behindBy: number; below: StackedPullRequest | null }
		| { kind: "files"; unviewed: ViewedFile[]; total: number }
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

/** Something broke, a failing check or a conflict, rather than waits on a person. */
export const isBroken = (gate: Gate): boolean => !gate.passed && ((gate.kind === "checks" && gate.failing.length > 0) || (gate.kind === "branch" && gate.conflicts));

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** `["a", "b", "c"]` as "a, b and c". */
const listed = (words: readonly string[]): string => (words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

const logins = (people: readonly Reviewer[]): string => listed(people.map(person => person.login));

const capitalized = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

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

function checksGate(runs: readonly PullRequestCheck[]): Gate {
	const failing = runs.filter(run => run.state === "failing");
	const running = runs.filter(run => run.state === "pending");
	const total = runs.length;
	const summary =
		total === 0
			? "No checks reported"
			: failing.length > 0
				? `${failing.length} of ${plural(total, "check")} failing`
				: running.length > 0
					? `${running.length} of ${plural(total, "check")} running`
					: total === 1
						? "The one check passed"
						: `All ${total} checks passed`;
	return { kind: "checks", passed: failing.length === 0 && running.length === 0, summary, failing, running, total };
}

/**
 * The open threads, and among them the ones that wait on you: on your own pull request, a thread whose last comment
 * someone else wrote. GitHub does not say who you are on someone else's, so nothing waits on you there.
 */
function conversationsGate({ threads, unresolved, author, byViewer }: Pick<PullRequestDetail, "threads" | "unresolved" | "author" | "byViewer">): Gate {
	const open = threads.filter(thread => !thread.resolved);
	const waitingOnYou = new Set(byViewer ? open.filter(thread => thread.comments.at(-1)?.author.login !== author.login).map(thread => thread.id) : []);
	const count = `${unresolved.exact ? "" : "at least "}${plural(Math.max(open.length, unresolved.count), "open thread")}`;
	const summary = open.length === 0 && unresolved.exact ? (threads.length === 0 ? "No review threads" : `${plural(threads.length, "thread")} resolved`) : waitingOnYou.size > 0 ? `${count}, ${waitingOnYou.size} waiting on you` : count;
	return { kind: "conversations", passed: open.length === 0 && unresolved.exact, summary, open, waitingOnYou, exact: unresolved.exact };
}

function branchGate({ conflicts, mergeState, behindBy, base }: Pick<PullRequestDetail, "conflicts" | "mergeState" | "behindBy" | "base">, below: StackedPullRequest | null): Gate {
	const behind = behindBy ?? 0;
	const isBehind = mergeState === "behind" || behind > 0;
	const summary = conflicts
		? `Conflicts with ${base}`
		: isBehind
			? behind > 0
				? `${plural(behind, "commit")} behind ${base}`
				: `Behind ${base}`
			: below
				? `Stacked on #${below.number}, which merges first`
				: `Up to date with ${base}`;
	return { kind: "branch", passed: !conflicts && !isBehind && below === null, summary, conflicts, behindBy: behind, below };
}

function filesGate(files: readonly ViewedFile[]): Gate {
	const unviewed = files.filter(file => !file.viewed);
	const total = files.length;
	const summary = unviewed.length === 0 ? (total === 1 ? "The one file viewed" : `All ${total} files viewed`) : `${total - unviewed.length} of ${plural(total, "file")} viewed`;
	return { kind: "files", passed: unviewed.length === 0, summary, unviewed, total };
}

/**
 * Every gate `detail` must pass to merge, in the order a person clears them. `below` is the pull request of its stack
 * that merges first; `files` the changed files with their viewed state, without which the Files gate is left out.
 */
export function gatesOf(detail: PullRequestDetail, { below = null, files }: { below?: StackedPullRequest | null; files?: readonly ViewedFile[] } = {}): Gate[] {
	const draft = detail.state === "draft";
	return [
		{ kind: "draft", passed: !draft, summary: draft ? "Nobody is asked to review a draft" : "Open for review" },
		reviewsGate(detail),
		checksGate(detail.checkRuns),
		conversationsGate(detail),
		branchGate(detail, below),
		...(files ? [filesGate(files)] : []),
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
			return gate.failing.length > 0 ? `fix ${plural(gate.failing.length, "failing check")}` : `wait for ${plural(gate.running.length, "running check")}`;
		case "conversations":
			return `resolve ${gate.exact ? "" : "at least "}${plural(gate.open.length, "thread")}`;
		case "branch":
			return gate.conflicts ? "resolve the conflicts" : gate.behindBy > 0 || !gate.below ? "update the branch" : `merge #${gate.below.number} first`;
		case "files":
			return `view ${plural(gate.unviewed.length, "more file")}`;
		default: {
			const unhandled: never = gate;
			return unhandled;
		}
	}
}

/** How many gates still fail, and one line that says what clears them, or that nothing is left. */
export function verdictOf(gates: readonly Gate[]): { left: number; line: string } {
	const steps = gates.flatMap(gate => nextStep(gate) ?? []);
	return { left: steps.length, line: steps.length === 0 ? "Nothing left to do but merge." : `${capitalized(listed(steps))}.` };
}
