/**
 * The pull request actions: which listed pull request each applies to, and the prompt that starts its session.
 * The Pull requests page's quick actions read them, so the server and the page share one prompt.
 */
import { type PullRequestSummary, pullRequestUrl } from "./shared/github";
import { REVIEW_DRAFT_TOOL } from "./shared/review-drafts";

export type PullRequestActionId = "fix-ci-and-conflicts" | "fix-ci" | "resolve-conflicts" | "address-comments" | "ship" | "babysit" | "review" | "thermonuclear-review";

/** A failing check of a pull request that also fails on `pullRequests` open pull requests of its repository, so it most likely broke on the default branch. */
export interface SharedCheck {
	name: string;
	pullRequests: number;
}

/** An action that starts a session on a `Subject`, such as a pull request. */
export interface QuickAction<Subject> {
	label: string;
	/** One sentence, for the tooltip and the menu. */
	description: string;
	applies: (subject: Subject) => boolean;
	/** `shared`: the subject's failing checks red on the default branch too, which a Fix CI session leaves alone. */
	prompt: (subject: Subject, shared?: readonly SharedCheck[]) => string;
	/** The branch its session starts on, in that branch's worktree, `null` to start in the workspace as it is. */
	branch: (subject: Subject) => string | null;
	/** The prompt goes to the session that already owns the pull request, resuming it if it ended, and starts a new one only when none does. */
	reachesOwner: boolean;
	/** Its session works alone and the sidebar lists it under **Repairs** until it needs you. */
	repair: boolean;
}

/** What every pull request prompt opens with: which pull request, and its branch. */
function pullRequestContext(pr: PullRequestSummary): string {
	const stacked = pr.stackedOn ? `, stacked on \`${pr.stackedOn}\`` : "";
	return `Pull request ${pullRequestUrl(pr)} ("${pr.title}"), branch \`${pr.head}\`${stacked}.`;
}

const ownOpen = (pr: PullRequestSummary): boolean => pr.role === "author" && pr.state !== "merged";

/** The branch that `pr` merges into, as a prompt names it. */
const baseOf = (pr: PullRequestSummary): string => (pr.stackedOn ? `\`${pr.stackedOn}\`` : "the repository's default branch");

/** The commands that list the failing checks of `pr` and print their logs. */
const checkLogs = (pr: PullRequestSummary): string => `(\`gh pr checks ${pr.number} -R ${pr.owner}/${pr.repo}\`, \`gh run view <run> --log-failed\`)`;

/**
 * What a Fix CI prompt says of the failing checks of `pr` that also fail on many open pull requests of its repository:
 * they broke on the default branch, so the session neither fixes nor reruns them, and changes nothing when no other check fails.
 */
function leaveShared(pr: PullRequestSummary, shared: readonly SharedCheck[]): string {
	if (shared.length === 0) return "";
	const one = shared.length === 1;
	const names = shared.map(check => `\`${check.name}\` (red on ${check.pullRequests} open PRs)`).join(", ");
	const only = (pr.failingChecks ?? []).every(check => shared.some(red => red.name === check));
	const rest = only
		? " Every failing check of this PR is one of those, so change no code: say so in your final reply and end."
		: ` Fix only the other failing ${(pr.failingChecks?.length ?? 0) - shared.length === 1 ? "check" : "checks"}.`;
	return ` Leave ${one ? "this check" : "these checks"} alone: ${names}. ${one ? "It fails" : "They fail"} on many open pull requests of this repository at once, so ${one ? "it" : "they"} most likely broke on the default branch, not here, and a session on the default branch fixes ${one ? "it" : "them"}: do not change code for ${one ? "it" : "them"} and do not rerun ${one ? "it" : "them"}.${rest}`;
}

/** Where every prompt of an action that changes the PR's branch says the session works: a new one starts in the worktree the dashboard checked out, an owner reached keeps its own. */
const ON_BRANCH = "Work in a git worktree on the PR's branch: a new session runs in the one the dashboard checked out for it, and a session that already worked on this PR keeps its own.";

/**
 * How a session works through a rebase that stops at conflicts, commit after commit. A repository's post-checkout hook
 * (pre-commit's, for one) fails `git checkout --ours <file>` with `Unmerged files` after it took that side.
 */
const CONFLICT_STEPS =
	"At each stop, list the conflicted files with `git diff --name-only --diff-filter=U`, `read` a file's `:conflicts` before writing `conflict://`, and `git add` each file once it is resolved and formatted. During a rebase `--ours` is the base and `--theirs` is the branch's commit; take a whole side with `git -c core.hooksPath=/dev/null checkout --theirs -- <file>`, since a post-checkout hook can fail the plain command after it took that side. Then continue with `GIT_EDITOR=true git rebase --continue` until no commit stops.";
/** How a session that repairs the PR's branch ends: by itself once the repair is pushed, open while something waits on the user. */
const END_WHEN_DONE = "Once that is done, end this session with the `end_session` tool, then give your final reply. If anything is left for the user, such as a failure you could not fix or a push that failed, leave the session open and say what.";

/** How a repair session works alone: it settles what it can and names those choices once it is done, so it stops for the user only on what it cannot decide. */
const DECIDE_ALONE = "Decide whatever you can decide yourself: never call `ask` for a choice you can make, and list each such decision in your final reply.";

/**
 * How a session that repairs the PR's branch records each kind of work with the ship workflow, in the order it does them.
 * `ship_stage` refuses live work on a draft, so a draft's prompt asks for no call: it cost 100 refusals in one week.
 */
const shipWork = (pr: PullRequestSummary, ...work: ("rebase" | "fix_comments" | "fix_ci" | "reply_needed")[]): string =>
	pr.state === "draft"
		? "The PR is a draft, so do not call `ship_stage`: it records no live work on a draft."
		: `Record the work with the ship workflow: call \`ship_stage({repo:"${pr.owner}/${pr.repo}", pr:${pr.number}, stage:"${work[0]}"})\` before you start${work.slice(1).map(stage => `, \`ship_stage({stage:"${stage}"})\` before that next step`).join("")}, and \`ship_stage({stage:"live"})\` after you push.`;

/** How a session runs the thermo-nuclear review of `pr`: on the `plan` role, through the kit's reviewer agent. */
const thermonuclear = (pr: PullRequestSummary): string =>
	`Run a thermo-nuclear code quality review of its diff: spawn \`task\` with \`agent: "thermonuclear-reviewer"\` on \`pr://${pr.owner}/${pr.repo}/${pr.number}/diff\` (run the \`thermo-nuclear-code-quality-review\` skill yourself when that agent is missing).`;

/** The Pull requests page's quick actions by id, in the order they are offered. */
export const PULL_REQUEST_ACTIONS: Record<PullRequestActionId, QuickAction<PullRequestSummary>> = {
	"fix-ci-and-conflicts": {
		label: "Fix CI and conflicts",
		description: "Have the session that owns the pull request, else a new one, rebase the branch, resolve its merge conflicts, then fix the failing checks",
		applies: pr => ownOpen(pr) && pr.conflicts && pr.checks === "failing",
		prompt: (pr, shared = []) =>
			`${pullRequestContext(pr)} It has merge conflicts with its base branch (${baseOf(pr)}) and the checks on its latest commit fail.${leaveShared(pr, shared)} ${ON_BRANCH} ${shipWork(pr, "rebase", "fix_ci")} First rebase it onto the latest base and resolve every conflict keeping the intent of both sides. ${CONFLICT_STEPS} Then find the failing checks and read their logs ${checkLogs(pr)}. Fix the root cause of each failure that still applies after the rebase, and rerun a failure that is flaky or unrelated to this pull request instead of changing code, saying so. Run the project's checks, then push the branch with \`--force-with-lease\`. ${DECIDE_ALONE} ${END_WHEN_DONE}`,
		branch: pr => pr.head,
		reachesOwner: true,
		repair: true,
	},
	"fix-ci": {
		label: "Fix CI",
		description: "Have the session that owns the pull request, else a new one, fix the failing checks",
		applies: pr => ownOpen(pr) && pr.checks === "failing",
		prompt: (pr, shared = []) =>
			`${pullRequestContext(pr)} The checks on its latest commit fail.${leaveShared(pr, shared)} ${ON_BRANCH} ${shipWork(pr, "fix_ci")} Find the failing checks and read their logs ${checkLogs(pr)}. Fix the root cause, run the failing checks locally when you can, then commit and push to the PR's branch. If a failure is flaky or unrelated to this pull request, rerun it instead of changing code, and say so. ${DECIDE_ALONE} ${END_WHEN_DONE}`,
		branch: pr => pr.head,
		reachesOwner: true,
		repair: true,
	},
	"resolve-conflicts": {
		label: "Resolve conflicts",
		description: "Have the session that owns the pull request, else a new one, rebase the branch and resolve its merge conflicts",
		applies: pr => ownOpen(pr) && pr.conflicts,
		prompt: pr =>
			`${pullRequestContext(pr)} It has merge conflicts with its base branch (${baseOf(pr)}). ${ON_BRANCH} ${shipWork(pr, "rebase")} Rebase it onto the latest base and resolve every conflict keeping the intent of both sides. ${CONFLICT_STEPS} Run the project's checks, and push the branch with \`--force-with-lease\`. ${DECIDE_ALONE} ${END_WHEN_DONE}`,
		branch: pr => pr.head,
		reachesOwner: true,
		repair: true,
	},
	"address-comments": {
		label: "Address comments",
		description: "Have the session that owns the pull request, else a new one, work through the review comments",
		applies: pr => ownOpen(pr) && (pr.unresolved.count > (pr.unresolved.answered ?? 0) || !pr.unresolved.exact || pr.review === "changes-requested"),
		prompt: pr => {
			const threads = pr.unresolved.count > 0 ? `${pr.unresolved.exact ? "" : "at least "}${pr.unresolved.count} unresolved review ${pr.unresolved.count === 1 ? "thread" : "threads"}` : null;
			const requested = pr.review === "changes-requested" ? "a reviewer requested changes" : null;
			const has = [threads, requested].filter(clause => clause !== null).join(" and ");
			return `${pullRequestContext(pr)} It has ${has}. ${ON_BRANCH} Sort each thread and review by its author: a bot's (a \`Bot\` account or a \`[bot]\` login), or a person's. ${shipWork(pr, "reply_needed", "fix_comments")} For each person's thread or review, draft a reply and show the drafts to the user through \`ask\`; commit nothing for them and post nothing until the user approves, then do what they approved. When a person requested changes, once the replies they approved are posted and any change they approved is pushed, re-request their review with \`gh pr edit ${pr.number} -R ${pr.owner}/${pr.repo} --add-reviewer <login>\`. For the bots' threads, fix what is right, commit and push, then reply to each with what you changed or why you did not change it, and resolve the threads you fixed. ${DECIDE_ALONE} ${END_WHEN_DONE}`;
		},
		branch: pr => pr.head,
		reachesOwner: true,
		repair: true,
	},
	ship: {
		label: "Ship",
		description: "Have the session that owns the draft, else a new one, run the /ship workflow on it from the stage it reached",
		applies: pr => pr.role === "author" && pr.state === "draft",
		prompt: pr =>
			`${pullRequestContext(pr)} Run the /ship workflow on it.
 ${ON_BRANCH} Read \`skill://ship\`, call \`ship_stage({repo:"${pr.owner}/${pr.repo}", pr:${pr.number}})\` to read where its run stands, and resume from the stage it names rather than repeating finished work. Work through each remaining stage with \`ship_stage\`, its reviews and ready gate included, and stop where ship waits on the user, such as before putting the PR live.`,
		branch: pr => pr.head,
		reachesOwner: true,
		repair: false,
	},
	babysit: {
		label: "Babysit until merged",
		description: "Have the session that owns the pull request, else a new one, watch it, fix what breaks, and merge it once it is approved and green",
		applies: pr => pr.role === "author" && pr.state === "open",
		prompt: pr =>
			`${pullRequestContext(pr)} Babysit it until it merges. ${ON_BRANCH} Call \`watch_pull_request({url:"${pullRequestUrl(pr)}", ready:true})\` and end your turn: the dashboard wakes you when its checks fail, a review thread or a change request arrives, it is approved with passing checks, or it merges or closes. On each wake, read what it needs with \`ship_stage({repo:"${pr.owner}/${pr.repo}", pr:${pr.number}})\`, and before each kind of work call \`ship_stage\` with its stage: \`rebase\` to rebase onto ${baseOf(pr)} and resolve its conflicts (${CONFLICT_STEPS}), \`fix_ci\` to fix failing checks from their logs ${checkLogs(pr)}, rerunning a flaky or unrelated one instead of changing code, \`fix_comments\` to fix the bots' threads and reply on each, and \`reply_needed\` to draft replies to a person's threads or review, shown to the user through \`ask\`, posting only what they approve. Run the project's checks, push (\`--force-with-lease\` after a rebase), call \`ship_stage({stage:"live"})\`, and end your turn again. ${DECIDE_ALONE} Once it is approved and its checks pass, merge it with \`gh pr merge ${pr.number} -R ${pr.owner}/${pr.repo}\` and a merge method the repository allows, call \`ship_stage({stage:"merged"})\`, then end this session with the \`end_session\` tool and give your final reply. If it closes unmerged, or a failure needs the user, leave the session open and say what.`,
		branch: pr => pr.head,
		reachesOwner: true,
		repair: true,
	},
	review: {
		label: "Review",
		description: "Start a session that reviews the pull request into a draft you post",
		applies: pr => pr.role === "reviewer" && pr.state !== "merged",
		prompt: pr =>
			`${pullRequestContext(pr)} ${pr.author.login} asked you to review it. Read the description and the diff, and check it for correctness, regressions, and missing tests. Note the head commit you reviewed with \`gh pr view ${pr.number} -R ${pr.owner}/${pr.repo} --json headRefOid\`. Then save your review with the \`${REVIEW_DRAFT_TOOL}\` tool: a verdict, a summary, and one finding per issue, each with its file and the line at that commit. The user reads the draft in the dashboard, accepts or dismisses each finding, and posts it. Do not post anything on GitHub yourself.`,
		branch: () => null,
		reachesOwner: false,
		repair: false,
	},
	"thermonuclear-review": {
		label: "Thermonuclear review",
		description: "Start a session that runs a thermo-nuclear code quality review",
		applies: pr => pr.state !== "merged",
		prompt: pr =>
			pr.role === "author"
				? `${pullRequestContext(pr)} ${ON_BRANCH} ${thermonuclear(pr)} Apply the valid findings, run the project's checks, then commit and push to the PR's branch. Only once the fixes are pushed, read the PR's description with \`pr_description({repo:"${pr.owner}/${pr.repo}",pr:${pr.number},change:{kind:"read"}})\`. Unless the line \`- [x] Thermo-nuclear code quality review\` is already there, append it with the same tool and \`change:{kind:"append",text:"- [x] Thermo-nuclear code quality review"}\`. The tool preserves the original and refuses failed reads or concurrent changes; never use an unchecked body overwrite. Report each finding and what you did with it.`
				: `${pullRequestContext(pr)} ${pr.author.login} asked you to review it. ${thermonuclear(pr)} Report its findings here with file and line references. Do not change the PR's branch or post anything on GitHub.`,
		branch: pr => (pr.role === "author" ? pr.head : null),
		reachesOwner: false,
		repair: false,
	},
};

const PULL_REQUEST_IDS = Object.keys(PULL_REQUEST_ACTIONS) as PullRequestActionId[];

/** The actions that apply to `pr`, in registry order. */
export const pullRequestActions = (pr: PullRequestSummary): PullRequestActionId[] => PULL_REQUEST_IDS.filter(id => PULL_REQUEST_ACTIONS[id].applies(pr));

/** The draft that **Explain this PR** opens a new session with. */
export const explainPrompt = (pr: PullRequestSummary): string =>
	`${pullRequestContext(pr)} Explain it: read the description and the diff (\`pr://${pr.owner}/${pr.repo}/${pr.number}/diff\`), and walk through its purpose, the changes, the risks, and what I should read closely before approving. Do not change any code or post anything on GitHub.`;

/** The draft that **Ask a question** opens a new session with, ending where the question goes. */
export const askPrompt = (pr: PullRequestSummary): string =>
	`${pullRequestContext(pr)} Read it (\`pr://${pr.owner}/${pr.repo}/${pr.number}\`) and answer my question without changing any code or posting anything on GitHub.\n\n`;
