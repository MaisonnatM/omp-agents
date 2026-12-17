/** The checks red on many open pull requests of the repositories the page shows: which ones, how a row names them, and the session that fixes them on the default branch. */
import { type PullRequestList, type PullRequestSummary, type RepoPullRequests, repoKey } from "../src/shared/github";
import { type RedCheck, redChecksOf, type SharedCheck, sharedChecksIn } from "../src/shared/red-on-main";

/** A {@link RedCheck} of a repository the page shows. */
export interface SharedRedCheck extends RedCheck {
	/** The repository's `repoKey`. */
	repo: string;
	/** The repository as GitHub writes it, `owner/repo`. */
	name: string;
	/** The repository's first workspace, where the session that fixes it starts. */
	cwd: string;
}

/** The checks red on `min` or more open pull requests of each of `repos`, most pull requests first within a repository. */
export function sharedRedChecks(repos: readonly RepoPullRequests[], min?: number): SharedRedCheck[] {
	return repos.flatMap(repo => {
		const cwd = repo.cwds[0];
		if ("error" in repo || cwd === undefined) return [];
		const key = repoKey(repo);
		return redChecksOf(repo.pullRequests, min).map(red => ({ ...red, repo: key, name: `${repo.owner}/${repo.repo}`, cwd }));
	});
}

/** The failing checks of `pr` red on the default branch too, among `shared`. */
export const sharedChecksOf = (shared: readonly SharedRedCheck[], pr: PullRequestSummary): SharedCheck[] => {
	const repo = repoKey(pr);
	return sharedChecksIn(shared.filter(red => red.repo === repo), pr);
};

/** The failing checks of `pr` red on the default branch too, read from `list`, the pull request list that holds its repository. */
export function sharedChecksInList(list: PullRequestList, pr: PullRequestSummary): SharedCheck[] {
	const key = repoKey(pr);
	const repo = list.repos.find(other => repoKey(other) === key);
	return !repo || "error" in repo ? [] : sharedChecksIn(redChecksOf(repo.pullRequests), pr);
}

const AND = new Intl.ListFormat("en", { type: "conjunction" });

/** `lint`, `e2e and lint`: the checks of `red`, as a sentence names them. */
export const checksText = ({ checks }: Pick<RedCheck, "checks">): string => AND.format(checks);

/** A Fix CI row's reason that sets apart its own failing checks from those red on the default branch: `failing: lint · red on main: e2e`. */
export function fixCiReason(pr: PullRequestSummary, shared: readonly SharedCheck[]): string {
	const own = (pr.failingChecks ?? []).filter(check => !shared.some(red => red.name === check));
	return [own.length > 0 && `failing: ${own.join(", ")}`, `red on ${pr.stackedOn ? "its base" : pr.base}: ${shared.map(red => red.name).join(", ")}`].filter(Boolean).join(" · ");
}

/** The prompt of the session that fixes `red` on the default branch, which every pull request it fails on waits for. */
export function fixOnBasePrompt(red: SharedRedCheck): string {
	const { name, base, pullRequests } = red;
	const one = red.checks.length === 1;
	const checks = AND.format(red.checks.map(check => `\`${check}\``));
	const numbers = pullRequests.map(pr => `#${pr.number}`).join(", ");
	return `In ${name}, the ${one ? "check" : "checks"} ${checks} ${one ? "fails" : "fail"} on ${pullRequests.length} open pull requests at once (${numbers}), so ${one ? "it" : "they"} most likely broke on \`${base}\`, not on any of them. Work in a git worktree on a new branch from the latest \`${base}\`. First confirm ${one ? "it fails" : "they fail"} there: read the latest runs on \`${base}\` (\`gh run list -R ${name} --branch ${base}\`, \`gh run view <run> --log-failed\`) and compare them with the failure on one of those pull requests (\`gh pr checks <number> -R ${name}\`). If it is flaky, or an outside service is down rather than code, say so and change nothing. Otherwise fix the root cause, run the ${one ? "check" : "checks"} locally when you can, and open a pull request with the fix. Those pull requests turn green once it merges and they rebase or rerun their checks.`;
}

/** The branch the session of {@link fixOnBasePrompt} works on. */
export const fixOnBaseBranch = ({ checks, base }: SharedRedCheck): string => `fix/${checks[0]!.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-on-${base}`;
