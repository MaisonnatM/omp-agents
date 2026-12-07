/** What **Check out** and **Rebase on main** read of a pull request on GitHub, and the workspace both refuse. */
import { dataOf, ghGraphql, ghRest, repoOf } from "./github";
import { isObject, str } from "./json";
import type { PullRequest } from "./shared/github";

export interface PullRequestHead {
	title: string;
	/** The head branch's name in the repository it lives in. */
	ref: string;
	oid: string;
	/** The branch it merges into. */
	base: string;
	/** The head branch lives in a fork. */
	fork: boolean;
}

export async function headOf(pr: PullRequest): Promise<PullRequestHead> {
	const answer = await ghRest(`repos/${pr.owner}/${pr.repo}/pulls/${pr.number}`);
	const head = isObject(answer) && isObject(answer.head) ? answer.head : null;
	const base = isObject(answer) && isObject(answer.base) ? answer.base : null;
	const title = isObject(answer) ? str(answer.title) : undefined;
	const baseRef = base ? str(base.ref) : undefined;
	if (title === undefined || !head || !base || !baseRef) throw new Error(`GitHub answered incomplete pull request data for ${pr.owner}/${pr.repo}#${pr.number}.`);
	const ref = str(head.ref);
	const oid = str(head.sha);
	if (!ref || !oid) throw new Error(`GitHub answered no head branch for ${pr.owner}/${pr.repo}#${pr.number}.`);
	const fullName = (side: Record<string, unknown>) => (isObject(side.repo) ? str(side.repo.full_name) : undefined);
	return { title, ref, oid, base: baseRef, fork: fullName(head) !== fullName(base) };
}

const BASES_QUERY = `query($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      baseRefName
      timelineItems(itemTypes: [BASE_REF_CHANGED_EVENT], last: 20) { nodes { ... on BaseRefChangedEvent { previousRefName } } }
    }
  }
}`;

/** One alias per branch name `$h<i>`: the pull requests that branch heads, with their head and each head it had before a force-push. */
const tipsQuery = (count: number): string => {
	const vars = Array.from({ length: count }, (_, i) => `, $h${i}: String!`).join("");
	const fields = Array.from(
		{ length: count },
		(_, i) => `b${i}: pullRequests(headRefName: $h${i}, last: 5) { nodes { headRefOid timelineItems(itemTypes: [HEAD_REF_FORCE_PUSHED_EVENT], last: 50) { nodes { ... on HeadRefForcePushedEvent { beforeCommit { oid } } } } } }`,
	).join("\n    ");
	return `query($owner: String!, $repo: String!${vars}) {\n  repository(owner: $owner, name: $repo) {\n    ${fields}\n  }\n}`;
};

const nodesOf = (connection: unknown): unknown[] => (isObject(connection) && Array.isArray(connection.nodes) ? connection.nodes : []);

/**
 * Every commit GitHub knows `pr`'s base branch pointed at: the head of each pull request its base branch, current or
 * former, heads, and that head before each force-push. A branch stacked on one that was since rebased or squash-merged
 * holds one of them, where its own commits start.
 */
export async function formerBaseTips(pr: PullRequest): Promise<string[]> {
	const found = dataOf(await ghGraphql(BASES_QUERY, { owner: pr.owner, repo: pr.repo, number: pr.number }));
	const node = isObject(found.repository) && isObject(found.repository.pullRequest) ? found.repository.pullRequest : null;
	const current = node ? str(node.baseRefName) : undefined;
	const previous = nodesOf(node?.timelineItems).map(event => (isObject(event) ? str(event.previousRefName) : undefined));
	const bases = [...new Set([current, ...previous].filter((name): name is string => Boolean(name)))];
	if (bases.length === 0) return [];
	const vars = Object.fromEntries(bases.map((name, i) => [`h${i}`, name]));
	const heads = dataOf(await ghGraphql(tipsQuery(bases.length), { owner: pr.owner, repo: pr.repo, ...vars }));
	const repository = isObject(heads.repository) ? heads.repository : {};
	const tips = bases.flatMap((_, i) =>
		nodesOf(repository[`b${i}`]).flatMap(head => {
			if (!isObject(head)) return [];
			const pushed = nodesOf(head.timelineItems).map(event => (isObject(event) && isObject(event.beforeCommit) ? str(event.beforeCommit.oid) : undefined));
			return [str(head.headRefOid), ...pushed];
		}),
	);
	return [...new Set(tips.filter((oid): oid is string => Boolean(oid)))];
}

/** Refuses a `cwd` whose `origin` is not `pr`'s repository. */
export async function assertWorkspaceOf(cwd: string, pr: PullRequest): Promise<void> {
	const repo = await repoOf(cwd);
	if (!repo || repo.owner.toLowerCase() !== pr.owner.toLowerCase() || repo.repo.toLowerCase() !== pr.repo.toLowerCase()) throw new Error("The selected workspace is not this pull request's repository.");
}
