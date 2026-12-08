/**
 * The PR status ship sessions read, which the server reads from GitHub for all of them: each PR once per
 * {@link SHIP_STATUS_TTL_MS} however many sessions poll it, and again only when a session asks for a fresh read.
 */
import { PR_QUERY } from "../templates/omp/agent/extensions/ship/live";
import { pullRequestOf } from "../templates/omp/agent/extensions/ship/status-source";
import { createCache } from "./cache";
import { dataOf, ghGraphql } from "./github";
import { prKey, type PullRequest } from "./shared/github";

/** How long a PR's status is kept, as long as one ship session's poll, so every session's polls and turns within it share one read. */
export const SHIP_STATUS_TTL_MS = 60_000;

/** PR `pr`'s `pullRequest` as `PR_QUERY` reads it; `fresh` reads GitHub again rather than the kept answer. */
export type ShipStatusRead = (pr: PullRequest, fresh: boolean) => Promise<unknown>;

/** {@link ShipStatusRead} over `read`, which asks GitHub, keeping each PR's answer for `ttlMs`. */
export function shipStatusReader(read: (pr: PullRequest) => Promise<unknown>, ttlMs = SHIP_STATUS_TTL_MS): ShipStatusRead {
	const kept = createCache<unknown>(ttlMs);
	return (pr, fresh) => kept.get(prKey(pr), () => read(pr), fresh);
}

async function readShipStatus(pr: PullRequest): Promise<unknown> {
	const answer = await ghGraphql(PR_QUERY, { owner: pr.owner, name: pr.repo, n: pr.number });
	dataOf(answer);
	const pullRequest = pullRequestOf(answer);
	if (!pullRequest) throw new Error(`GitHub found no pull request ${pr.owner}/${pr.repo}#${pr.number}.`);
	return pullRequest;
}

export const loadShipStatus = shipStatusReader(readShipStatus);
