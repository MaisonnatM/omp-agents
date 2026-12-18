/**
 * What acts on the pull request list the activity check reads: the sessions' pull request watches and a repository's
 * **Keep rebased**, built together so the dashboard wires them as one.
 */
import { keepRebasedFile, pullRequestWatchesFile } from "../paths";
import { PULL_REQUEST_ACTIONS } from "../pull-request-actions";
import { loadPullRequestDetail } from "../pull-requests";
import { rebasePullRequest } from "../pull-request-rebase";
import type { PullRequest, PullRequestList } from "../shared/github";
import { newSessionRequest, type RosterHost, type StartRequest, type StartResult } from "../shared/sessions";
import { KeepRebased } from "./keep-rebased";
import { PullRequestWatches, PullRequestWatchesFile } from "./pull-request-watches";

export interface PullRequestFollowersDeps {
	/** The live sessions' roster rows. */
	hosts(): RosterHost[];
	/** Sends `text` to session `sessionId` as a follow-up, resuming it when it ended. */
	prompt(sessionId: string, text: string): Promise<void>;
	/** Whether this server acts: only the one that holds the owner lock does. */
	active(): boolean;
	/** Starts a session as the socket's quick actions do, handing a request that reaches its owner to the session that owns it. */
	start(request: StartRequest): Promise<StartResult>;
	/** Why unattended work waits now, or `null` when it may start. */
	holdsUnattended(): string | null;
	/** Whether the dashboard's merge queue holds `pr`, which **Keep rebased** then leaves to it. */
	queued(pr: PullRequest): boolean;
	/** A **Keep rebased** switch or stop changed. */
	onRebaseChange(): void;
}

export class PullRequestFollowers {
	readonly #file = new PullRequestWatchesFile(pullRequestWatchesFile);
	/** The pull requests sessions watch, which the list wakes them about. */
	readonly watches: PullRequestWatches;
	/** **Keep rebased**: the switch per repository, and the rebases the owner runs after each list. */
	readonly keepRebased: KeepRebased;

	constructor(deps: PullRequestFollowersDeps) {
		const { hosts, active } = deps;
		this.watches = new PullRequestWatches({
			file: this.#file,
			hosts,
			wake: deps.prompt,
			active,
			now: Date.now,
			readChecks: async pr => (await loadPullRequestDetail(pr, true)).checks,
		});
		this.keepRebased = new KeepRebased({
			path: keepRebasedFile,
			rebase: request => rebasePullRequest(request, () => {}),
			queued: deps.queued,
			active,
			holdsUnattended: deps.holdsUnattended,
			// A repair session on the pull request's branch, or a follow-up to the session that owns it.
			resolveConflicts: async (pr, cwd) => {
				const result = await deps.start(
					newSessionRequest(cwd, PULL_REQUEST_ACTIONS["resolve-conflicts"].prompt(pr), {
						branch: { kind: "work", name: pr.head },
						subject: { kind: "pull-request", pr: { owner: pr.owner, repo: pr.repo, number: pr.number } },
						reachOwner: true,
						repair: true,
					}),
				);
				if (!result.ok) throw new Error(result.error);
			},
			now: Date.now,
			onChange: deps.onRebaseChange,
		});
	}

	/** Hands the activity check's `list` to the watches. */
	learn(list: PullRequestList): void {
		void this.watches.learn(list);
	}

	/** Whether any of them needs the pull request list, so the owner's activity check reads it without a page. */
	wanted(): boolean {
		return this.watches.watching() || this.keepRebased.repos.length > 0;
	}

	/** The pull requests session `sessionId` watches, each with the checks last seen, for its scheduled check. */
	watchedBy(sessionId: string) {
		return this.#file.value.filter(watch => watch.sessionId === sessionId).map(watch => ({ pr: watch.pr, checks: watch.seen?.checks ?? null }));
	}
}
