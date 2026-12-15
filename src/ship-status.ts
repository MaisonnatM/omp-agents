/**
 * The PR status ship sessions read, which the server reads from GitHub for all of them: each PR once per
 * {@link SHIP_STATUS_TTL_MS} however many sessions poll it, and again only when a session asks for a fresh read.
 */
import { PR_QUERY } from "../templates/omp/agent/extensions/ship/live";
import { DASHBOARD_ANSWER_MS, pullRequestOf } from "../templates/omp/agent/extensions/ship/status-source";
import { createCache } from "./cache";
import { dataOf, ghGraphql } from "./github";
import { prKey, type PullRequest } from "./shared/github";

/** How long a PR's status is kept, as long as one ship session's poll, so every session's polls and turns within it share one read. */
export const SHIP_STATUS_TTL_MS = 60_000;

/** How long the last status read of a PR is remembered, to tell a session how old it is when gh is too busy to read it again. */
const LAST_READ_KEPT_MS = 60 * 60_000;

/** PR `pr`'s `pullRequest` as `PR_QUERY` reads it; `fresh` reads GitHub again rather than the kept answer. */
export type ShipStatusRead = (pr: PullRequest, fresh: boolean) => Promise<unknown>;

/** A read gh did not answer within the time the server waits, with no status read recently enough to answer instead. */
export class GhBusyError extends Error {}

function ageText(ms: number): string {
	return ms < 120_000 ? `${Math.round(ms / 1000)}s` : `${Math.round(ms / 60_000)} min`;
}

/**
 * {@link ShipStatusRead} over `read`, which asks GitHub, keeping each PR's answer for `ttlMs`. It answers within `waitMs` however long gh's queue is:
 * a poll then takes the PR's last status if it is younger than `ttlMs`, as the kept answer would be, and otherwise it throws {@link GhBusyError} naming that status's age.
 * The read it stopped waiting on goes on, and keeps its answer for the reads after it.
 */
export function shipStatusReader(read: (pr: PullRequest) => Promise<unknown>, ttlMs = SHIP_STATUS_TTL_MS, waitMs = DASHBOARD_ANSWER_MS): ShipStatusRead {
	const kept = createCache<unknown>(ttlMs);
	const last = new Map<string, { at: number; pullRequest: unknown }>();
	const remember = (key: string, pullRequest: unknown): void => {
		const entry = { at: Date.now(), pullRequest };
		last.set(key, entry);
		setTimeout(() => last.get(key) === entry && last.delete(key), LAST_READ_KEPT_MS).unref();
	};
	return async (pr, fresh) => {
		const key = prKey(pr);
		const loading = kept.get(
			key,
			async () => {
				const pullRequest = await read(pr);
				remember(key, pullRequest);
				return pullRequest;
			},
			fresh,
		);
		const timedOut = Promise.withResolvers<typeof GhBusyError>();
		const timer = setTimeout(() => timedOut.resolve(GhBusyError), waitMs);
		const answer = await Promise.race([loading, timedOut.promise]).finally(() => clearTimeout(timer));
		if (answer !== GhBusyError) return answer;
		const seen = last.get(key);
		const age = seen ? Date.now() - seen.at : undefined;
		if (!fresh && seen && age !== undefined && age < ttlMs) return seen.pullRequest;
		const lastRead = age === undefined ? "the dashboard has not read this PR yet" : `the last status the dashboard read for this PR is ${ageText(age)} old`;
		throw new GhBusyError(`gh is busy: GitHub did not answer within ${waitMs / 1000}s, and ${lastRead}.`);
	};
}

async function readShipStatus(pr: PullRequest): Promise<unknown> {
	const answer = await ghGraphql(PR_QUERY, { owner: pr.owner, name: pr.repo, n: pr.number });
	dataOf(answer);
	const pullRequest = pullRequestOf(answer);
	if (!pullRequest) throw new Error(`GitHub found no pull request ${pr.owner}/${pr.repo}#${pr.number}.`);
	return pullRequest;
}

export const loadShipStatus = shipStatusReader(readShipStatus);
