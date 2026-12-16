/**
 * The checks red on several open pull requests of one repository at once: a check that fails on three pull requests based
 * on the default branch most likely broke there, not on any of them, so the page shows it once and Fix CI leaves it alone.
 */
import type { SharedCheck } from "../src/pull-request-actions";
import { type PullRequestSummary, type RepoPullRequests, repoKey } from "../src/shared/github";

/** How many open pull requests a check fails on before the page calls it red on the default branch. */
export const SHARED_RED_MIN = 3;

/** A check red on {@link SHARED_RED_MIN} or more open pull requests of one repository. */
export interface SharedRedCheck {
	/** The repository's `repoKey`. */
	repo: string;
	/** The repository as GitHub writes it, `owner/repo`. */
	name: string;
	/** The repository's first workspace, where the session that fixes it starts. */
	cwd: string;
	check: string;
	/** The default branch the pull requests merge into, where the check most likely broke. */
	base: string;
	/** The open pull requests based on the default branch that it fails on, in the list's order. */
	pullRequests: PullRequestSummary[];
}

/**
 * The checks red on `min` or more open pull requests of a repository, most pull requests first. Only pull requests based
 * on the default branch count: a stacked one inherits the failures of the one below it.
 */
export function sharedRedChecks(repos: readonly RepoPullRequests[], min = SHARED_RED_MIN): SharedRedCheck[] {
	return repos.flatMap(repo => {
		const cwd = repo.cwds[0];
		if ("error" in repo || cwd === undefined) return [];
		const byCheck = new Map<string, PullRequestSummary[]>();
		for (const pr of repo.pullRequests) {
			if (pr.state === "merged" || pr.stackedOn !== null || pr.checks !== "failing") continue;
			for (const check of pr.failingChecks ?? []) {
				const prs = byCheck.get(check);
				if (prs) prs.push(pr);
				else byCheck.set(check, [pr]);
			}
		}
		const shared: SharedRedCheck[] = [];
		for (const [check, pullRequests] of byCheck)
			if (pullRequests.length >= min) shared.push({ repo: repoKey(repo), name: `${repo.owner}/${repo.repo}`, cwd, check, base: pullRequests[0]!.base, pullRequests });
		return shared.sort((a, b) => b.pullRequests.length - a.pullRequests.length || a.check.localeCompare(b.check));
	});
}

/** The failing checks of `pr` that are red on the default branch too, as a Fix CI prompt names them. */
export function sharedChecksOf(shared: readonly SharedRedCheck[], pr: PullRequestSummary): SharedCheck[] {
	const failing = pr.failingChecks ?? [];
	if (failing.length === 0) return [];
	const repo = repoKey(pr);
	return shared.filter(red => red.repo === repo && failing.includes(red.check)).map(red => ({ name: red.check, pullRequests: red.pullRequests.length }));
}

/** Whether every failing check of `pr` is red on the default branch too, so Fix CI has nothing of its own to fix. */
export const onlySharedFailures = (shared: readonly SharedCheck[], pr: PullRequestSummary): boolean =>
	shared.length > 0 && (pr.failingChecks ?? []).every(check => shared.some(red => red.name === check));

/** A Fix CI row's reason that sets apart its own failing checks from those red on the default branch: `failing: lint · red on main: e2e`. */
export function fixCiReason(pr: PullRequestSummary, shared: readonly SharedCheck[], base: string): string {
	const own = (pr.failingChecks ?? []).filter(check => !shared.some(red => red.name === check));
	return [own.length > 0 && `failing: ${own.join(", ")}`, `red on ${base}: ${shared.map(red => red.name).join(", ")}`].filter(Boolean).join(" · ");
}

/** The prompt of the session that fixes `red` on the default branch, which every pull request it fails on waits for. */
export function fixOnBasePrompt({ name, check, base, pullRequests }: SharedRedCheck): string {
	const numbers = pullRequests.map(pr => `#${pr.number}`).join(", ");
	return `In ${name}, the check \`${check}\` fails on ${pullRequests.length} open pull requests at once (${numbers}), so it most likely broke on \`${base}\`, not on any of them. Work in a git worktree on a new branch from the latest \`${base}\`. First confirm it fails there: read its latest runs on \`${base}\` (\`gh run list -R ${name} --branch ${base}\`, \`gh run view <run> --log-failed\`) and compare them with the failure on one of those pull requests (\`gh pr checks <number> -R ${name}\`). If it is flaky, or an outside service is down rather than code, say so and change nothing. Otherwise fix the root cause, run the check locally when you can, and open a pull request with the fix. Those pull requests turn green once it merges and they rebase or rerun the check.`;
}

/** The branch the session of {@link fixOnBasePrompt} works on. */
export const fixOnBaseBranch = ({ check, base }: SharedRedCheck): string => `fix/${check.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-on-${base}`;
