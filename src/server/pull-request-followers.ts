/**
 * What acts on the pull request list the activity check reads: the sessions' pull request watches, a project's
 * **Keep going**, and a repository's **Keep rebased**, built together so the dashboard wires them as one.
 */
import { keepRebasedFile, pullRequestWatchesFile } from "../paths";
import { rebasePullRequest } from "../pull-request-rebase";
import type { PullRequestList } from "../shared/github";
import type { ProjectChange, ProjectList } from "../shared/projects";
import type { RosterHost } from "../shared/sessions";
import { KeepGoing } from "./keep-going";
import { KeepRebased } from "./keep-rebased";
import { PullRequestWatches, PullRequestWatchesFile } from "./pull-request-watches";

export interface PullRequestFollowersDeps {
	/** The live sessions' roster rows. */
	hosts(): RosterHost[];
	/** The project list as saved now. */
	projects(): ProjectList;
	/** Applies a project change and saves it; a refused change throws. */
	applyProject(change: ProjectChange): void;
	/** Sends `text` to session `sessionId` as a follow-up, resuming it when it ended. */
	prompt(sessionId: string, text: string): Promise<void>;
	/** Whether this server acts: only the one that holds the owner lock does. */
	active(): boolean;
	/** A **Keep rebased** switch or stop changed. */
	onRebaseChange(): void;
}

export class PullRequestFollowers {
	readonly #file = new PullRequestWatchesFile(pullRequestWatchesFile);
	/** The pull requests sessions watch, which the list wakes them about. */
	readonly watches: PullRequestWatches;
	readonly keepGoing: KeepGoing;
	/** **Keep rebased**: the switch per repository, and the rebases the owner runs after each list. */
	readonly keepRebased: KeepRebased;

	constructor(deps: PullRequestFollowersDeps) {
		const { hosts, active } = deps;
		this.watches = new PullRequestWatches({ file: this.#file, hosts, wake: deps.prompt, active, now: Date.now });
		this.keepGoing = new KeepGoing({ projects: deps.projects, hosts, apply: deps.applyProject, prompt: deps.prompt, active, now: Date.now });
		this.keepRebased = new KeepRebased({ path: keepRebasedFile, rebase: request => rebasePullRequest(request, () => {}), active, now: Date.now, onChange: deps.onRebaseChange });
	}

	/** Hands the activity check's `list` to the watches and Keep going. */
	learn(list: PullRequestList): void {
		this.watches.learn(list);
		this.keepGoing.learn(list);
	}

	/** Whether any of them needs the pull request list, so the owner's activity check reads it without a page. */
	wanted(): boolean {
		return this.watches.watching() || this.keepRebased.repos.length > 0 || this.keepGoing.wanted();
	}

	/** The pull requests session `sessionId` watches, each with the checks last seen, for its scheduled check. */
	watchedBy(sessionId: string) {
		return this.#file.value.filter(watch => watch.sessionId === sessionId).map(watch => ({ pr: watch.pr, checks: watch.seen?.checks ?? null }));
	}
}
