/**
 * The Pull requests page's pull requests, per GitHub repository, live from `gh`: the viewer's open and recently
 * merged PRs and the open PRs that ask the viewer for a review.
 */
import { createCache } from "./cache";
import { AVATAR, authorOf, CHANGE, checkContexts, contextState, currentContexts, dataOf, ghGraphql, ghPolledGraphql, ghRest, mergeStateOf, nodesOf, parsePerson, REVIEW, REVIEW_EVENT, REVIEWER, isCheckout, repoOf, rollupState } from "./github";
import { GithubQuotaPaused } from "./github-quota";
import { GitHubQuotaError } from "../templates/omp/agent/extensions/github/access";
import { errorText, isObject, num, str } from "./json";
import { directoryOf } from "./paths";
import { type CheckRunState, type CheckState, isBotAuthor, type PullRequestList, type PullRequestSummary, type PullRequestRole, type PullRequest, type PullRequestCheck, type PullRequestComment, type PullRequestCommit, type PullRequestDetail, type PullRequestEvent, type PullRequestFile, type PullRequestReaction, type PullRequestThread, prKey, pullRequestName, REACTION_CONTENTS, type Repo, type RepoPullRequests, type Reviewer, type ReviewDecision, repoKey, unresolvedOf, type WithdrawnApproval } from "./shared/github";
import { MERGE_METHODS, type MergeMethod } from "./shared/source-control";
import { type SourceSize, sourceSize } from "./shared/file-tiers";

export { repoOf } from "./github";

const MERGED_DAYS = 7;

/** The most review threads one page lists; a PR with more counts its unresolved threads as a floor. */
const THREADS = 100;

/** The head commit's first `first` checks with each one's link; `reasons` adds what each check reported, so a failure says why, and when a check run finished, for its duration. */
const CONTEXTS = (first: number, reasons = false): string =>
	checkContexts(first, `detailsUrl ${reasons ? "completedAt title summary annotations(first: 5) { nodes { annotationLevel title message } }" : ""}`, `targetUrl ${reasons ? "description" : ""}`);

/** The pull request's author, its requested reviewers, and its latest reviews, which its row in the list and its details both show. */
const REVIEW_FIELDS = `author { login ${AVATAR} }
	reviewRequests(first: 10) { nodes { requestedReviewer {
		... on User { login ${AVATAR} } ... on Bot { login ${AVATAR} } ... on Mannequin { login ${AVATAR} } ... on Team { slug ${AVATAR} }
	} } }
	latestReviews(first: 10) { nodes { state author { login ${AVATAR} } } }
	viewerLatestReview { state }`;

/**
 * The dismissed reviews, and who approves now: `latestReviews` shows a comment written after an approval in its place.
 * With the commits {@link withdrawnApprovals} reads beside them, they cost an open search one point more, 5 against 4.
 */
const DISMISSAL_FIELDS = `latestOpinionatedReviews(first: 10) { nodes { state author { login } } }
	timelineItems(last: 10, itemTypes: [REVIEW_DISMISSED_EVENT]) { nodes { ... on ReviewDismissedEvent {
		createdAt previousReviewState pullRequestCommit { commit { abbreviatedOid } } review { author { __typename login ${AVATAR} } commit { abbreviatedOid } }
	} } }`;

/** A row's fields; a merged pull request's skip its dismissed reviews, its checks list, mergeability, and thread ids, which cost most of the search's time and a merged row does not use. */
const prFields = (merged: boolean): string => `... on PullRequest {
	number title isDraft state reviewDecision ${merged ? "" : "mergeable mergeStateStatus headRefOid baseRef { target { oid } }"} viewerCanUpdateBranch headRefName baseRefName createdAt updatedAt mergedAt additions deletions
	changedFiles files(first: 100) { nodes { path additions deletions } }
	labels(first: 20) { nodes { name } }
	${REVIEW_FIELDS}
	${merged ? "" : `${DISMISSAL_FIELDS} history: commits(last: 50) { nodes { commit { abbreviatedOid committedDate } } }`}
	repository { defaultBranchRef { name } }
	commits(last: 1) { nodes { commit { statusCheckRollup { state ${merged ? "" : CONTEXTS(100)} } } } }
	comments { totalCount }
	reviewThreads(first: ${merged ? 0 : THREADS}) { totalCount ${merged ? "" : "nodes { id isResolved }"} }
}`;

/**
 * One of the list's searches. GitHub runs the searches inside one query one after another, so each is its own call, and
 * the three run in parallel: the list takes as long as the slowest rather than their sum.
 */
const searchQuery = (alias: string, first: number, merged = false): string =>
	`query($q: String!) { ${alias}: search(type: ISSUE, query: $q, first: ${first}) { nodes { ${prFields(merged)} } } }`;

/**
 * Who wrote each listed open thread's first comment and its latest one. GitHub bills a connection inside the search's for
 * every node the search may return: reading each thread's comments in a search cost 125 points a call, against 5 without
 * them, so the list reads them here, a point for each 100 threads.
 */
const turnsQuery = (ids: readonly string[]): string =>
	`query { nodes(ids: ${JSON.stringify(ids)}) { ... on PullRequestReviewThread { id comments(first: 1) { nodes { author { __typename login } } } latest: comments(last: 1) { nodes { author { __typename login } } } } } }`;

/** The most thread ids one {@link turnsQuery} asks for, GitHub's limit for `nodes`. */
const TURNS_PAGE = 100;

/** Each search's alias in {@link searchQuery}, with the viewer's role in what it finds. */
const SEARCHES: [alias: string, role: PullRequestRole][] = [
	["authored", "author"],
	["reviewing", "reviewer"],
	["merged", "author"],
];

/** Pending requests first, then latest reviews, each person once; the author's own comments are left out. */
function parseReviewers(node: Record<string, unknown>, author: string): Reviewer[] {
	const reviewers = new Map<string, Reviewer>();
	for (const request of nodesOf(node.reviewRequests)) {
		const person = isObject(request) ? parsePerson(request.requestedReviewer) : null;
		if (person) reviewers.set(person.login, { ...person, state: "requested" });
	}
	for (const review of nodesOf(node.latestReviews)) {
		const person = isObject(review) ? parsePerson(review.author) : null;
		const state = isObject(review) ? REVIEWER[str(review.state) ?? ""] : undefined;
		if (person && state && person.login !== author && !reviewers.has(person.login)) reviewers.set(person.login, { ...person, state });
	}
	return [...reviewers.values()];
}

/** A commit's short hash in a `{ commit }` node. */
const shaOf = (node: unknown): string | undefined => (isObject(node) && isObject(node.commit) ? str(node.commit.abbreviatedOid) : undefined);

/** The newest commit made before `at`, unless it is the one reviewed: then no push came between the review and `at`. */
function pushBefore(history: readonly unknown[], at: number, reviewed: string | undefined): string | null {
	const sha = shaOf(history.findLast(entry => isObject(entry) && isObject(entry.commit) && Date.parse(str(entry.commit.committedDate) ?? "") <= at));
	return sha === undefined || sha === reviewed ? null : sha;
}

/**
 * The dismissed approvals of each reviewer who has not approved since, latest first. GitHub names the commit when a push
 * dismissed the approval itself, but not when a person or a bot did after one, so the last commit before stands for it.
 */
function withdrawnApprovals(node: Record<string, unknown>): WithdrawnApproval[] {
	const events = nodesOf(node.timelineItems);
	if (events.length === 0) return [];
	const approving = new Set(nodesOf(node.latestOpinionatedReviews).flatMap(review => (isObject(review) && review.state === "APPROVED" && isObject(review.author) ? [review.author.login] : [])));
	const withdrawn = new Map<string, WithdrawnApproval>();
	for (const event of events.toReversed()) {
		if (!isObject(event) || event.previousReviewState !== "APPROVED" || !isObject(event.review)) continue;
		const reviewer = parsePerson(event.review.author);
		if (!reviewer || approving.has(reviewer.login) || withdrawn.has(reviewer.login)) continue;
		const sha = shaOf(event.pullRequestCommit) ?? pushBefore(nodesOf(node.history), Date.parse(str(event.createdAt) ?? ""), shaOf(event.review));
		withdrawn.set(reviewer.login, { reviewer, sha });
	}
	return [...withdrawn.values()];
}

/**
 * GitHub's review decision, except that a change request waits on the reviewers again once the author asked each of
 * them for a new review: GitHub keeps reporting `CHANGES_REQUESTED` until they review.
 */
function reviewOf(decision: string | undefined, reviewers: Reviewer[]): ReviewDecision {
	const review = REVIEW[decision ?? ""] ?? "none";
	const reRequested = reviewers.some(({ state }) => state === "requested") && !reviewers.some(({ state }) => state === "changes-requested");
	return review === "changes-requested" && reRequested ? "review-required" : review;
}

/** The unresolved threads among those GitHub listed: how many a bot started, and how many a person started whose latest comment `author` wrote, by each thread's id in `turns`. */
function parseUnresolved(threads: unknown, turns: ReadonlyMap<string, ThreadTurn>, author: string): PullRequestSummary["unresolved"] {
	const nodes = nodesOf(threads);
	const total = isObject(threads) && typeof threads.totalCount === "number" ? threads.totalCount : nodes.length;
	const open = nodes.flatMap(thread => (isObject(thread) && thread.isResolved === false ? [typeof thread.id === "string" ? turns.get(thread.id) : undefined] : []));
	return {
		count: open.length,
		exact: total <= nodes.length,
		bots: open.filter(turn => turn?.bot === true).length,
		answered: open.filter(turn => turn !== undefined && !turn.bot && turn.latest === author).length,
	};
}

/** The ids of the unresolved threads in the searches' merged answer, each once. */
export function openThreadIds(answer: unknown): string[] {
	const data = dataOf(answer);
	const ids = SEARCHES.flatMap(([alias]) =>
		nodesOf(data[alias]).flatMap(node => (isObject(node) ? nodesOf(node.reviewThreads) : [])).flatMap(thread => (isObject(thread) && thread.isResolved === false && typeof thread.id === "string" ? [thread.id] : [])),
	);
	return [...new Set(ids)];
}

/** Who an open review thread waits on: whether a bot started it, and the login of its latest comment's author. */
export interface ThreadTurn {
	bot: boolean;
	latest: string | null;
}

/** Each thread's {@link ThreadTurn} in `gh api graphql`'s answer to {@link turnsQuery}; a thread without a first comment is left out. */
export function parseTurnsAnswer(answer: unknown): Map<string, ThreadTurn> {
	const nodes = dataOf(answer).nodes;
	const turns = new Map<string, ThreadTurn>();
	for (const thread of Array.isArray(nodes) ? nodes : []) {
		if (!isObject(thread) || typeof thread.id !== "string") continue;
		const [first] = nodesOf(thread.comments);
		const [last] = nodesOf(thread.latest);
		const starter = isObject(first) ? parsePerson(first.author) : null;
		const latest = isObject(last) ? parsePerson(last.author) : null;
		if (starter) turns.set(thread.id, { bot: isBotAuthor(starter), latest: latest?.login ?? null });
	}
	return turns;
}

/** A connection's `totalCount`, 0 when GitHub left it out. */
const totalOf = (connection: unknown): number => (isObject(connection) ? (num(connection.totalCount) ?? 0) : 0);

/** GitHub's state of a pull request, its draft flag folded in. */
function stateOf(node: Record<string, unknown>): PullRequestDetail["state"] {
	if (node.state === "MERGED") return "merged";
	if (node.state === "CLOSED") return "closed";
	return node.isDraft === true ? "draft" : "open";
}

/** Its size over its source files, once GitHub listed every file it changes: `null` past the first 100. */
function sourceOf(node: Record<string, unknown>): SourceSize | null {
	const files = nodesOf(node.files).flatMap(file => (isObject(file) && typeof file.path === "string" ? [{ path: file.path, additions: num(file.additions) ?? 0, deletions: num(file.deletions) ?? 0 }] : []));
	return files.length >= (num(node.changedFiles) ?? Infinity) ? sourceSize(files) : null;
}

/** What a pull request's row in the list and its details share, or `null` when GitHub left out its title or branches. */
function parsePullRequestHead(node: Record<string, unknown>, turns: ReadonlyMap<string, ThreadTurn> = new Map()) {
	const title = str(node.title);
	const head = str(node.headRefName);
	const base = str(node.baseRefName);
	if (title === undefined || head === undefined || base === undefined) return null;
	const author = authorOf(node.author);
	const reviewers = parseReviewers(node, author.login);
	const commits = nodesOf(node.commits);
	const commit = isObject(commits[0]) && isObject(commits[0].commit) ? commits[0].commit : {};
	const rollup = isObject(commit.statusCheckRollup) ? commit.statusCheckRollup : {};
	const review = reviewOf(str(node.reviewDecision), reviewers);
	const state = stateOf(node);
	const withdrawn = state === "open" || state === "draft" ? withdrawnApprovals(node) : [];
	return {
		title,
		head,
		base,
		author,
		reviewers,
		state,
		review,
		...(withdrawn.length > 0 && { withdrawnApprovals: withdrawn }),
		...checksOf(rollup),
		// `UNKNOWN` means GitHub has not computed it yet; a merged or closed pull request has nothing to conflict with.
		conflicts: (state === "open" || state === "draft") && node.mergeable === "CONFLICTING",
		additions: num(node.additions) ?? 0,
		deletions: num(node.deletions) ?? 0,
		source: sourceOf(node),
		unresolved: parseUnresolved(node.reviewThreads, turns, author.login),
		viewerApproved: isObject(node.viewerLatestReview) && node.viewerLatestReview.state === "APPROVED",
		labels: nodesOf(node.labels).flatMap(label => (isObject(label) && typeof label.name === "string" ? [label.name] : [])),
	};
}

function parsePullRequest(node: unknown, { owner, repo }: Repo, role: PullRequestRole, turns: ReadonlyMap<string, ThreadTurn>): PullRequestSummary | null {
	if (!isObject(node) || typeof node.number !== "number") return null;
	const parsed = parsePullRequestHead(node, turns);
	const updatedAt = Date.parse(str(node.mergedAt) ?? str(node.updatedAt) ?? "");
	if (!parsed || Number.isNaN(updatedAt)) return null;
	const { state, ...head } = parsed;
	// GitHub's search index lags a close by up to a minute, so `is:open` can still return a pull request whose own state says closed.
	if (state === "closed") return null;
	const repository = isObject(node.repository) ? node.repository : {};
	const defaultBranch = isObject(repository.defaultBranchRef) ? str(repository.defaultBranchRef.name) : undefined;
	return {
		owner,
		repo,
		number: node.number,
		...head,
		state,
		role,
		stackedOn: defaultBranch !== undefined && head.base !== defaultBranch ? head.base : null,
		behind: state !== "merged" && node.viewerCanUpdateBranch === true,
		...(state === "merged" ? {} : { mergeState: mergeStateOf(node.mergeStateStatus) }),
		createdAt: Date.parse(str(node.createdAt) ?? "") || updatedAt,
		updatedAt,
		conversations: totalOf(node.comments) + totalOf(node.reviewThreads),
		...commitsOf(node),
	};
}

/** The head commit and its base branch's commit, which **Keep rebased** remembers a stop by, when GitHub gave both: an open pull request's row asks for them. */
function commitsOf(node: Record<string, unknown>): { headOid: string; baseOid: string } | null {
	const headOid = str(node.headRefOid);
	const target = isObject(node.baseRef) && isObject(node.baseRef.target) ? node.baseRef.target : null;
	const baseOid = target ? str(target.oid) : undefined;
	return headOid && baseOid ? { headOid, baseOid } : null;
}

/** The pull requests in the searches' merged answer, each once, in search order; `turns` says who each open thread waits on, by id. */
export function parseListAnswer(answer: unknown, repo: Repo, turns: ReadonlyMap<string, ThreadTurn>): PullRequestSummary[] {
	const data = dataOf(answer);
	const found = new Map<number, PullRequestSummary>();
	for (const [alias, role] of SEARCHES) {
		for (const node of nodesOf(data[alias])) {
			const pr = parsePullRequest(node, repo, role, turns);
			if (pr && !found.has(pr.number)) found.set(pr.number, pr);
		}
	}
	return [...found.values()];
}

/** Who each of the open threads `ids` waits on, read on every list, since a thread's latest comment changes as people answer. */
async function readThreadTurns(ids: readonly string[]): Promise<ReadonlyMap<string, ThreadTurn>> {
	const turns = new Map<string, ThreadTurn>();
	for (let start = 0; start < ids.length; start += TURNS_PAGE) {
		for (const [id, turn] of parseTurnsAnswer(await ghPolledGraphql(turnsQuery(ids.slice(start, start + TURNS_PAGE)), {}))) turns.set(id, turn);
	}
	return turns;
}

async function queryRepo(repo: Repo): Promise<PullRequestSummary[]> {
	const scope = `repo:${repo.owner}/${repo.repo} is:pr`;
	const since = new Date(Date.now() - MERGED_DAYS * 86_400_000).toISOString().slice(0, 10);
	const answers = await Promise.all([
		ghPolledGraphql(searchQuery("authored", 50), { q: `${scope} is:open author:@me sort:updated-desc` }),
		ghPolledGraphql(searchQuery("reviewing", 50), { q: `${scope} is:open review-requested:@me sort:updated-desc` }),
		ghPolledGraphql(searchQuery("merged", 20, true), { q: `${scope} is:merged author:@me merged:>=${since} sort:updated-desc` }),
	]);
	const answer = { data: Object.assign({}, ...answers.map(dataOf)) };
	return parseListAnswer(answer, repo, await readThreadTurns(openThreadIds(answer)));
}

/**
 * Each repository's pull request list for 90 seconds, longer than the page's one-minute poll, so the polls of several tabs and the activity check share one read; a write reads again with `fresh`.
 * For ten minutes after that a read answers with the list it kept while GitHub refreshes it, so a poll never waits seconds on GitHub.
 */
const loaded = createCache<PullRequestSummary[]>(90_000, 10 * 60_000);

const REACTION_FIELDS = `reactionGroups { content viewerHasReacted users { totalCount } }`;

const COMMENT_FIELDS = `author { __typename login ${AVATAR} } body createdAt url ${REACTION_FIELDS}`;

/** The repository permissions that may still comment once a pull request's conversation is locked. */
const LOCKED_COMMENTERS: Record<string, true> = { ADMIN: true, MAINTAIN: true, WRITE: true };

const DETAIL_QUERY = `query($owner: String!, $repo: String!, $number: Int!) {
	repository(owner: $owner, name: $repo) { mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed isArchived viewerPermission pullRequest(number: $number) {
		number title body isDraft state reviewDecision mergeable mergeStateStatus headRefName headRefOid baseRefName createdAt updatedAt mergedAt closedAt additions deletions changedFiles locked viewerDidAuthor
		labels(first: 20) { nodes { name color } }
		history: commits(last: 100) { nodes { commit {
			oid abbreviatedOid messageHeadline committedDate additions deletions author { name ${AVATAR} user { login ${AVATAR} } }
			associatedPullRequests(first: 10) { nodes { number } }
		} } }
		${REVIEW_FIELDS}
		${DISMISSAL_FIELDS}
		commits(last: 1) { nodes { commit { statusCheckRollup { state ${CONTEXTS(100, true)} } } } }
		files(first: 100) { nodes { path additions deletions changeType } }
		comments(last: 50) { nodes { ${COMMENT_FIELDS} } }
		reviews(last: 50) { nodes { state submittedAt author { __typename login ${AVATAR} } body url ${REACTION_FIELDS} } }
		reviewThreads(first: ${THREADS}) { totalCount nodes {
			id isResolved isOutdated viewerCanReply viewerCanResolve viewerCanUnresolve path line comments(first: 20) { totalCount nodes { ${COMMENT_FIELDS} pullRequestReview { state } } }
		} }
	} }
}`;

/** A failing check that waits on someone's approval rather than a CI fix: a `human-review` style gate, or a run GitHub holds as `ACTION_REQUIRED`. */
const REVIEW_GATE = /review|approv/i;

function awaitsApproval(node: unknown): boolean {
	const check = parseCheck(node);
	return check !== null && check.state === "failing" && (REVIEW_GATE.test(check.name) || (isObject(node) && node.conclusion === "ACTION_REQUIRED"));
}

/**
 * The head commit's current checks, leaving out the failing ones that wait on approval, so the pull request files under **Approval** rather than CI to fix.
 * An approved gate still counts: it stays red until it reruns. GitHub's rollup stands when it has more checks than the query returned.
 */
function checksOf(rollup: Record<string, unknown>): { checks: CheckState; approvalRequired: boolean; failingChecks: string[] } {
	const state = rollupState(rollup);
	const nodes = currentContexts(nodesOf(rollup.contexts));
	const rest = nodes.filter(node => !awaitsApproval(node)).map(parseCheck).filter(check => check !== null);
	const failingChecks = [...new Set(rest.filter(check => check.state === "failing").map(check => check.name))];
	if (state !== "failing" || totalOf(rollup.contexts) > nodesOf(rollup.contexts).length || !nodes.some(awaitsApproval)) return { checks: state, approvalRequired: false, failingChecks };
	const checks = failingChecks.length > 0 ? "failing" : rest.some(check => check.state === "pending") ? "pending" : "passing";
	return { checks, approvalRequired: true, failingChecks };
}

const CHECK_ORDER: CheckRunState[] = ["failing", "pending", "passing", "skipped"];

const MERGE_ALLOWED: Record<MergeMethod, string> = { merge: "mergeCommitAllowed", squash: "squashMergeAllowed", rebase: "rebaseMergeAllowed" };

/** GitHub Actions' closing annotation on every failed job, which says nothing a reader can act on. */
const EXIT_CODE = /^Process completed with exit code/;

/** The first line of what a check reported: its first telling failure annotation (a test runner puts the error in its title), else its title or summary, else a commit status's description. */
function reasonOf(node: Record<string, unknown>): string | undefined {
	const failures = nodesOf(node.annotations).flatMap(note => (isObject(note) && note.annotationLevel === "FAILURE" ? [str(note.title)?.trim() || str(note.message)?.trim()] : []));
	const reported = [failures.find(message => message && !EXIT_CODE.test(message)), str(node.title), str(node.summary), str(node.description), failures[0]];
	return reported.map(text => text?.trim().split("\n")[0]?.trim()).find(text => text);
}

/** How long a finished check run took, from its start to its end; `undefined` while it runs or when GitHub gave no times. */
function durationOf(node: Record<string, unknown>): number | undefined {
	const started = lifecycleTime(node.startedAt);
	const completed = lifecycleTime(node.completedAt);
	return started !== null && completed !== null && completed >= started ? completed - started : undefined;
}

function parseCheck(node: unknown): PullRequestCheck | null {
	if (!isObject(node)) return null;
	const reason = reasonOf(node);
	const name = str(node.name);
	const duration = durationOf(node);
	if (name !== undefined) return { name, state: contextState(node), url: str(node.detailsUrl) ?? null, ...(reason && { reason }), ...(duration !== undefined && { duration }) };
	const context = str(node.context);
	return context === undefined ? null : { name: context, state: contextState(node), url: str(node.targetUrl) ?? null, ...(reason && { reason }) };
}

function lifecycleTime(value: unknown): number | null {
	const at = Date.parse(str(value) ?? "");
	return Number.isNaN(at) ? null : at;
}

function parseComment(node: unknown, at: unknown): PullRequestComment | null {
	if (!isObject(node)) return null;
	const posted = Date.parse(str(at) ?? "");
	if (Number.isNaN(posted)) return null;
	const reactions = (Array.isArray(node.reactionGroups) ? node.reactionGroups : []).flatMap((group): PullRequestReaction[] => {
		if (!isObject(group)) return [];
		const content = REACTION_CONTENTS.find(known => known === group.content);
		const count = totalOf(group.users);
		return content && count > 0 ? [{ content, count, viewerHasReacted: group.viewerHasReacted === true }] : [];
	});
	return { author: authorOf(node.author), body: str(node.body) ?? "", at: posted, url: str(node.url) ?? null, reactions };
}

/** The pull request in `gh api graphql`'s answer to `DETAIL_QUERY`; throws when GitHub has no such PR. */
export function parseDetailAnswer(answer: unknown, pr: PullRequest): PullRequestDetail {
	const data = dataOf(answer);
	const repository = isObject(data.repository) ? data.repository : {};
	const node = repository.pullRequest;
	const name = pullRequestName(pr);
	if (!isObject(node)) throw new Error(`GitHub has no pull request ${name}`);
	const head = parsePullRequestHead(node);
	const createdAt = Date.parse(str(node.createdAt) ?? "");
	if (!head || Number.isNaN(createdAt)) throw new Error(`GitHub answered an incomplete ${name}`);
	const commits = nodesOf(node.commits);
	const commit = isObject(commits[0]) && isObject(commits[0].commit) ? commits[0].commit : {};
	const rollup = isObject(commit.statusCheckRollup) ? commit.statusCheckRollup.contexts : null;
	const checkRuns = currentContexts(nodesOf(rollup))
		.map(parseCheck)
		.filter(check => check !== null)
		.toSorted((a, b) => CHECK_ORDER.indexOf(a.state) - CHECK_ORDER.indexOf(b.state) || a.name.localeCompare(b.name));
	const files = nodesOf(node.files).flatMap((file): PullRequestFile[] =>
		isObject(file) && typeof file.path === "string"
			? [{ path: file.path, additions: num(file.additions) ?? 0, deletions: num(file.deletions) ?? 0, change: CHANGE[str(file.changeType) ?? ""] ?? "changed" }]
			: [],
	);
	const comments = nodesOf(node.comments).flatMap((comment): PullRequestEvent[] => {
		const parsed = parseComment(comment, isObject(comment) ? comment.createdAt : null);
		return parsed ? [{ ...parsed, review: null }] : [];
	});
	// A review that only comments carries its words in its review threads.
	const reviews = nodesOf(node.reviews).flatMap((review): PullRequestEvent[] => {
		if (!isObject(review)) return [];
		const state = REVIEW_EVENT[str(review.state) ?? ""];
		const parsed = parseComment(review, review.submittedAt);
		return state && parsed && (parsed.body.trim() || state !== "commented") ? [{ ...parsed, review: state }] : [];
	});
	const threads = nodesOf(node.reviewThreads).flatMap((thread): PullRequestThread[] => {
		if (!isObject(thread) || typeof thread.id !== "string" || typeof thread.isResolved !== "boolean" || typeof thread.path !== "string") return [];
		const rawComments = nodesOf(thread.comments);
		const parsed = rawComments
			.flatMap(raw => {
				const comment = parseComment(raw, isObject(raw) ? raw.createdAt : null);
				return comment && isObject(raw) ? [{ comment, dismissed: isObject(raw.pullRequestReview) && raw.pullRequestReview.state === "DISMISSED" }] : [];
			})
			.toSorted((a, b) => a.comment.at - b.comment.at);
		const can = { reply: thread.viewerCanReply === true, resolve: thread.viewerCanResolve === true, unresolve: thread.viewerCanUnresolve === true };
		return [{
			id: thread.id,
			path: thread.path,
			line: typeof thread.line === "number" ? thread.line : null,
			resolved: thread.isResolved,
			outdated: thread.isOutdated === true,
			dismissed: parsed[0]?.dismissed === true,
			can,
			commentCount: Math.max(totalOf(thread.comments), rawComments.length),
			comments: parsed.map(entry => entry.comment),
		}];
	});
	// A branch that took in its trunk lists the trunk's commits too; each belongs to another, merged pull request.
	const commitList = nodesOf(node.history).flatMap((entry): PullRequestCommit[] => {
		const commit = isObject(entry) && isObject(entry.commit) ? entry.commit : null;
		const at = Date.parse(str(commit?.committedDate) ?? "");
		if (!commit || Number.isNaN(at)) return [];
		const owners = nodesOf(commit.associatedPullRequests).map(owner => (isObject(owner) ? owner.number : null));
		if (owners.length > 0 && !owners.includes(pr.number)) return [];
		const author = isObject(commit.author) ? commit.author : {};
		const person = parsePerson(author.user) ?? { login: str(author.name) ?? "unknown", avatarUrl: str(author.avatarUrl) ?? null };
		return [{ oid: str(commit.oid) ?? "", sha: str(commit.abbreviatedOid) ?? "", headline: str(commit.messageHeadline) ?? "", author: person, at, additions: num(commit.additions) ?? 0, deletions: num(commit.deletions) ?? 0 }];
	});
	const labels = nodesOf(node.labels).flatMap(label => (isObject(label) && typeof label.name === "string" ? [{ name: label.name, color: str(label.color) ?? "888888" }] : []));
	return {
		owner: pr.owner,
		repo: pr.repo,
		number: pr.number,
		...head,
		body: str(node.body) ?? "",
		changedFiles: num(node.changedFiles) ?? 0,
		files,
		checkRuns,
		unresolved: unresolvedOf(threads, head.unresolved.exact, head.author.login),
		threads,
		conversation: [...comments, ...reviews].toSorted((a, b) => a.at - b.at),
		createdAt,
		updatedAt: Date.parse(str(node.updatedAt) ?? "") || createdAt,
		mergedAt: lifecycleTime(node.mergedAt),
		closedAt: lifecycleTime(node.closedAt),
		labels,
		commits: commitList,
		headOid: str(node.headRefOid) ?? "",
		mergeMethods: MERGE_METHODS.filter(method => repository[MERGE_ALLOWED[method]] === true),
		mergeState: mergeStateOf(node.mergeStateStatus),
		behindBy: null,
		canComment: repository.isArchived !== true && (node.locked !== true || LOCKED_COMMENTERS[str(repository.viewerPermission) ?? ""] === true),
		byViewer: node.viewerDidAuthor === true,
	};
}

const details = createCache<PullRequestDetail>();

/** One pull request in full, live from `gh`; `fresh` skips the kept answer, as after a change. */
export function loadPullRequestDetail(pr: PullRequest, fresh = false): Promise<PullRequestDetail> {
	return details.get(prKey(pr), async () => {
		const detail = parseDetailAnswer(await ghGraphql(DETAIL_QUERY, { owner: pr.owner, repo: pr.repo, number: pr.number }), pr);
		if (detail.state === "open" || detail.state === "draft") detail.behindBy = await readBehindBy(pr, detail.base, detail.headOid);
		return detail;
	}, fresh);
}

export async function readBehindBy(pr: PullRequest, base: string, head: string): Promise<number | null> {
	try {
		const comparison = await ghRest(`repos/${pr.owner}/${pr.repo}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}?per_page=1`);
		return isObject(comparison) ? num(comparison.behind_by) ?? null : null;
	} catch {
		return null;
	}
}

const titles = createCache<Pick<PullRequestDetail, "title" | "state">>();

/** A linked PR's title and state only, without reading its timeline, checks, or files. */
export function loadPullRequestTitle(pr: PullRequest): Promise<Pick<PullRequestDetail, "title" | "state">> {
	return titles.get(prKey(pr), async () => {
		const data = dataOf(await ghGraphql(
			"query($owner: String!, $repo: String!, $number: Int!) { repository(owner: $owner, name: $repo) { pullRequest(number: $number) { title state isDraft } } }",
			{ owner: pr.owner, repo: pr.repo, number: pr.number },
		));
		const node = isObject(data.repository) ? data.repository.pullRequest : null;
		const title = isObject(node) ? str(node.title) : undefined;
		if (!isObject(node) || !title) throw new Error(`Cannot read the title of ${prKey(pr)}`);
		return { title, state: stateOf(node) };
	});
}

/** A branch's newest pull request, once it merged. */
export interface MergedPullRequest {
	number: number;
	mergedAt: number;
}

/** The newest pull request from each of `branches`, by its alias `b<index>` in the answer to {@link mergedQuery}, kept when it merged. */
export function parseMergedAnswer(answer: unknown, branches: string[]): Map<string, MergedPullRequest> {
	const data = dataOf(answer);
	const repository = isObject(data.repository) ? data.repository : {};
	const merged = new Map<string, MergedPullRequest>();
	branches.forEach((branch, index) => {
		const node = nodesOf(repository[`b${index}`])[0];
		const mergedAt = isObject(node) ? Date.parse(str(node.mergedAt) ?? "") : Number.NaN;
		if (isObject(node) && node.state === "MERGED" && typeof node.number === "number" && !Number.isNaN(mergedAt)) merged.set(branch, { number: node.number, mergedAt });
	});
	return merged;
}

/** One query for the newest pull request from each of `count` head branches, named `$b<index>`; an older merged one does not count once a branch opens another. */
const mergedQuery = (count: number): string => {
	const indexes = Array.from({ length: count }, (_, index) => index);
	return `query($owner: String!, $repo: String!, ${indexes.map(index => `$b${index}: String!`).join(", ")}) { repository(owner: $owner, name: $repo) {
	${indexes.map(index => `b${index}: pullRequests(headRefName: $b${index}, first: 1, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { number state mergedAt } }`).join("\n\t")}
} }`;
};

/** The branches of `branches` whose newest pull request in `cwd`'s GitHub repository merged, from one `gh` call; empty when `origin` is not on GitHub. */
export async function mergedPullRequests(cwd: string, branches: string[]): Promise<Map<string, MergedPullRequest>> {
	const repo = await repoOf(cwd);
	if (!repo || branches.length === 0) return new Map();
	const vars: Record<string, string> = { owner: repo.owner, repo: repo.repo };
	branches.forEach((branch, index) => {
		vars[`b${index}`] = branch;
	});
	return parseMergedAnswer(await ghGraphql(mergedQuery(branches.length), vars), branches);
}

/**
 * The newest open or merged pull request whose head is `branch` in `repo`, read from GitHub's REST API rather than its search,
 * which indexes a new one seconds late, and outside GraphQL's budget, which the pull request list can use up.
 */
export async function branchPullRequest(repo: Repo, branch: string): Promise<PullRequest | null> {
	const answer = await ghRest(`repos/${repo.owner}/${repo.repo}/pulls?head=${encodeURIComponent(`${repo.owner}:${branch}`)}&state=all&per_page=10`);
	const numbers = (Array.isArray(answer) ? answer : []).flatMap(pr =>
		isObject(pr) && typeof pr.number === "number" && (pr.state === "open" || typeof pr.merged_at === "string") ? [pr.number] : [],
	);
	return numbers.length > 0 ? { owner: repo.owner, repo: repo.repo, number: Math.max(...numbers) } : null;
}

/**
 * The pull request list for `cwds`, one entry per GitHub repository in the order its first workspace comes. `fresh` skips the cache.
 * A repository in `skip`, by `repoKey`, which the page hides, keeps its entry with no pull requests and asks GitHub nothing.
 * A workspace removed since a session ran there is left out, as a quick action starts its session in a repository's first workspace.
 * While GitHub's quota is low, or spent, it throws {@link GithubQuotaPaused} or `GitHubQuotaError` rather than answer a repository with no list, so the page keeps the list it has.
 */
export async function loadPullRequests(cwds: string[], fresh: boolean, skip: ReadonlySet<string> = new Set()): Promise<PullRequestList> {
	const byRepo = new Map<string, Repo & { cwds: string[] }>();
	const unmatched: string[] = [];
	const present = await Promise.all(cwds.map(async cwd => ((await directoryOf(cwd)) === null ? null : cwd)));
	const resolved = await Promise.all(present.filter(cwd => cwd !== null).map(async cwd => [cwd, await repoOf(cwd)] as const));
	for (const [cwd, repo] of resolved) {
		if (!repo) {
			if (await isCheckout(cwd)) unmatched.push(cwd);
			continue;
		}
		const key = repoKey(repo);
		const entry = byRepo.get(key);
		if (entry) entry.cwds.push(cwd);
		else byRepo.set(key, { ...repo, cwds: [cwd] });
	}
	const repos = await Promise.all(
		[...byRepo.values()].map(async (entry): Promise<RepoPullRequests> => {
			try {
				if (skip.has(repoKey(entry))) return { ...entry, pullRequests: [] };
				const read = () => queryRepo(entry);
				// GitHub answers a passing 502 now and then; a second read hides it.
				const pullRequests = await loaded.get(repoKey(entry), () => read().catch(err => (err instanceof GithubQuotaPaused || err instanceof GitHubQuotaError ? Promise.reject(err) : read())), fresh);
				return { ...entry, pullRequests };
			} catch (err) {
				if (err instanceof GithubQuotaPaused || err instanceof GitHubQuotaError) throw err;
				return { ...entry, error: errorText(err) };
			}
		}),
	);
	return { repos, unmatched };
}
