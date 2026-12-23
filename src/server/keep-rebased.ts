/**
 * **Keep rebased**: after each read of the pull requests, the server that holds the owner lock rebases your pull
 * requests that fell behind their base, in the repositories with it on, one at a time and bottom of each stack first,
 * through the same rebase as **Rebase on**. `keep-rebased.json` keeps the switch, its mode, and each rebase that
 * stopped, by the commits it stopped on, so a restart neither forgets a stop nor tries it again until the pull request's
 * head or its base moves. A rebase whose command was killed is no stop: the next read tries it again. Every pass starts from GitHub's read, so one a crash cut short is taken up by the next.
 */
import { ReducerFile } from "../fs";
import { errorText } from "../json";
import type { PullRequest, PullRequestList, PullRequestRebase, PullRequestSummary, RebasedPullRequest } from "../shared/github";
import { prKey, pullRequestName, repoKey } from "../shared/github";
import {
	applyKeepRebased,
	EMPTY_KEEP_REBASED,
	type KeepRebasedAnswer,
	type KeepRebasedChange,
	type KeepRebasedEdit,
	keepRebasedRuns,
	type KeepRebasedState,
	parseKeepRebased,
	type RebaseStop,
	repairsDue,
} from "../shared/keep-rebased";
import { KilledError } from "../proc";
import { SerialLane } from "../serial-lane";

export interface KeepRebasedDeps {
	/** `keep-rebased.json`, which the servers beside each other share. */
	path: string;
	/** The rebase **Rebase on** runs; rejects with why it failed. */
	rebase(request: PullRequestRebase): Promise<RebasedPullRequest>;
	/** Whether the dashboard's merge queue holds `pr`, merging it or about to, which updates its branch itself. */
	queued(pr: PullRequest): boolean;
	/** Whether this server rebases: the one that holds the owner lock, so only one server pushes. */
	active(): boolean;
	/** Why unattended work waits now, such as memory running short, or `null` when it may start. */
	holdsUnattended(): string | null;
	/** Starts **Resolve conflicts** on `pr` as a repair session in workspace `cwd`, or hands it to the session that owns `pr`; rejects with why it did not start. */
	resolveConflicts(pr: PullRequestSummary, cwd: string): Promise<void>;
	now(): number;
	/** The switch or the stops changed. */
	onChange(): void;
}

/** How many rebases in a row may be killed on the same commits before **Keep rebased** stops on them. */
const MAX_KILLED = 3;

export class KeepRebased {
	readonly #deps: KeepRebasedDeps;
	readonly #file: ReducerFile<KeepRebasedState, [KeepRebasedEdit]>;
	/** One pass at a time; a read while one runs, whose rebases may run a repository's pre-push hook for minutes, starts none. */
	readonly #lane = new SerialLane();
	/**
	 * The head and base commits each pull request was last rebased from, by `prKey`, so a read GitHub has not caught up
	 * on yet, which still shows it behind on those commits, does not rebase it twice for one commit of its base.
	 */
	readonly #rebasedFrom = new Map<string, string>();

	/** The commits each pull request's last rebases were killed on, by `prKey`, and how many in a row. */
	readonly #killed = new Map<string, { commits: string; times: number }>();

	constructor(deps: KeepRebasedDeps) {
		this.#deps = deps;
		this.#file = new ReducerFile(deps.path, { parse: parseKeepRebased, holds: "the Keep rebased repositories and stops", empty: EMPTY_KEEP_REBASED, reduce: applyKeepRebased, shared: true });
	}

	/** The repositories with **Keep rebased** on, by `repoKey`. */
	get repos(): readonly string[] {
		return this.#file.value.repos;
	}

	/** The repositories with **Keep rebased** on and those of them in `every` mode, for `/api/keep-rebased`. */
	get answer(): KeepRebasedAnswer {
		const { repos, every } = this.#file.value;
		return { repos: [...repos], every: [...every] };
	}

	get stops(): RebaseStop[] {
		return Object.values(this.#file.value.stops);
	}

	/** Turns **Keep rebased** off for one repository, or on in a mode. */
	apply(change: KeepRebasedChange): void {
		if (change.mode === "off") for (const kept of [this.#rebasedFrom, this.#killed]) for (const key of kept.keys()) if (key.startsWith(`${change.repo}#`)) kept.delete(key);
		this.#edit({ op: "switch", ...change });
	}

	/** Reads `keep-rebased.json` again, for what a server beside this one saved. */
	reload(): void {
		const before = this.#file.value;
		this.#file.reload();
		if (JSON.stringify(this.#file.value) !== JSON.stringify(before)) this.#deps.onChange();
	}

	/** Settles once the pass running now, if any, ends. */
	idle(): Promise<void> {
		return this.#lane.idle();
	}

	/**
	 * After a read of `list`: forgets each stop it ends and, on the server that holds the owner lock, rebases what
	 * {@link keepRebasedRuns} chooses, in order, then starts **Resolve conflicts** once on each conflict it stopped on.
	 * A pull request stacked on one this pass rebased or stopped waits for the next read, which shows the commits it is on.
	 */
	read(list: PullRequestList): void {
		if (this.#lane.busy) return;
		void this.#lane.run(async () => {
			this.reload();
			this.#edit({ op: "read", list });
			if (!this.#deps.active()) return;
			/** The branches this pass rebased or stopped, by `repoKey:branch`, whose pull requests stacked above wait for the next read. */
			const held = new Set<string>();
			for (const { pr, cwd, head, base } of keepRebasedRuns(list, this.#file.value, this.#deps.queued)) {
				const branch = `${repoKey(pr)}:${pr.head}`;
				const key = prKey(pr);
				const commits = `${head} ${base}`;
				if (this.#rebasedFrom.get(key) === commits) continue;
				if (pr.stackedOn !== null && held.has(`${repoKey(pr)}:${pr.stackedOn}`)) {
					held.add(branch);
					continue;
				}
				// The user may turn it off, or a server beside this one take the owner lock, while a rebase runs.
				this.reload();
				if (!this.#deps.active() || !this.#file.value.repos.includes(repoKey(pr))) continue;
				let stopped: Pick<RebaseStop, "outcome" | "why"> | null = null;
				this.#rebasedFrom.set(key, commits);
				try {
					const outcome = await this.#deps.rebase({ owner: pr.owner, repo: pr.repo, number: pr.number, cwd });
					if (outcome.kind === "conflict") stopped = { outcome: "conflict", why: outcome.files.join("\n") };
					if (outcome.kind !== "current") held.add(branch);
				} catch (error) {
					const killed = this.#killed.get(key);
					const times = killed?.commits === commits ? killed.times + 1 : 1;
					if (error instanceof KilledError && times < MAX_KILLED) {
						this.#killed.set(key, { commits, times });
						this.#rebasedFrom.delete(key);
						held.add(branch);
						console.error(`omp-agents: Keep rebased will try ${pullRequestName(pr)} again, since a command of its rebase was killed: ${errorText(error)}`);
						continue;
					}
					stopped = { outcome: "failed", why: errorText(error) };
					held.add(branch);
					console.error(`omp-agents: Keep rebased could not rebase ${pullRequestName(pr)}: ${stopped.why}`);
				}
				this.#killed.delete(key);
				if (stopped) this.#edit({ op: "stop", stop: { owner: pr.owner, repo: pr.repo, number: pr.number, title: pr.title, branch: pr.head, onto: pr.base, head, base, ...stopped, at: this.#deps.now() } });
				else this.#edit({ op: "forget", key });
			}
			await this.#startRepairs(list);
		});
	}

	/**
	 * Starts **Resolve conflicts** on each conflict stop {@link repairsDue} gives, and marks it so it starts once. While
	 * unattended work waits it starts none, and one that does not start stays unmarked: a later pass tries again.
	 */
	async #startRepairs(list: PullRequestList): Promise<void> {
		for (const { key, stop, pr, cwd } of repairsDue(list, this.#file.value)) {
			if (this.#deps.holdsUnattended() !== null) return;
			// A server beside this one may have started it, or taken the owner lock, since.
			this.reload();
			const current = this.#file.value.stops[key];
			if (!this.#deps.active() || !current || current.repairStarted || current.head !== stop.head || current.base !== stop.base) continue;
			try {
				await this.#deps.resolveConflicts(pr, cwd);
			} catch (error) {
				console.error(`omp-agents: Keep rebased could not start Resolve conflicts on ${pullRequestName(pr)}: ${errorText(error)}`);
				continue;
			}
			this.#edit({ op: "repair-started", key, head: stop.head, base: stop.base });
		}
	}

	#edit(edit: KeepRebasedEdit): void {
		if (this.#file.apply(edit)) this.#deps.onChange();
	}
}
