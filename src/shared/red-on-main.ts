/**
 * The checks red on many open pull requests of one repository at once: a check that fails on three pull requests based on
 * the default branch most likely broke there, not on any of them, so no pull request waits on you to fix it and Fix CI
 * leaves it alone.
 */
import type { PullRequestSummary } from "./github";

/** How many open pull requests a check fails on before it counts as red on the default branch. */
export const SHARED_RED_MIN = 3;

/** A failing check of a pull request that also fails on `pullRequests` open pull requests of its repository. */
export interface SharedCheck {
	name: string;
	pullRequests: number;
}

/** Checks red on the same {@link SHARED_RED_MIN} or more open pull requests of a repository, such as a test job and the check that sums it up. */
export interface RedCheck {
	/** By name; two or more when they fail on exactly the same pull requests. */
	checks: string[];
	/** The default branch the pull requests merge into, where the checks most likely broke. */
	base: string;
	/** The open pull requests based on the default branch that they fail on, in the list's order. */
	pullRequests: PullRequestSummary[];
}

/**
 * The checks red on `min` or more of `pullRequests`, one repository's, most pull requests first; checks that fail on
 * exactly the same pull requests share one entry. Only open pull requests based on the default branch count: a stacked
 * one inherits the failures of the one below it.
 */
export function redChecksOf(pullRequests: readonly PullRequestSummary[], min = SHARED_RED_MIN): RedCheck[] {
	const byCheck = new Map<string, PullRequestSummary[]>();
	for (const pr of pullRequests) {
		if (pr.state === "merged" || pr.stackedOn !== null || pr.checks !== "failing") continue;
		for (const check of pr.failingChecks ?? []) {
			const prs = byCheck.get(check);
			if (prs) prs.push(pr);
			else byCheck.set(check, [pr]);
		}
	}
	const bySet = new Map<string, RedCheck>();
	for (const [check, prs] of byCheck) {
		if (prs.length < min) continue;
		const key = prs.map(pr => pr.number).join(",");
		const same = bySet.get(key);
		if (same) same.checks.push(check);
		else bySet.set(key, { checks: [check], base: prs[0]!.base, pullRequests: prs });
	}
	const red = [...bySet.values()];
	for (const entry of red) entry.checks.sort();
	return red.sort((a, b) => b.pullRequests.length - a.pullRequests.length || a.checks[0]!.localeCompare(b.checks[0]!));
}

/** The failing checks of `pr` among `red`, its repository's, as a Fix CI prompt names them. */
export function sharedChecksIn(red: readonly RedCheck[], pr: PullRequestSummary): SharedCheck[] {
	const failing = pr.failingChecks ?? [];
	if (failing.length === 0) return [];
	return red.flatMap(entry => entry.checks.filter(check => failing.includes(check)).map(name => ({ name, pullRequests: entry.pullRequests.length })));
}

/** Whether every failing check of `pr` is among `shared`, so it waits on the default branch, not on a fix of its own. */
export const onlySharedFailures = (shared: readonly SharedCheck[], pr: PullRequestSummary): boolean =>
	shared.length > 0 && pr.checks === "failing" && (pr.failingChecks ?? []).every(check => shared.some(red => red.name === check));
