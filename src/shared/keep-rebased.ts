/**
 * **Keep rebased**: the repositories whose pull requests the server rebases onto their base whenever they fall behind,
 * which of them it rebases, and each rebase of one that stopped, remembered by the commits it stopped on so it is not
 * tried again until either moves.
 */
import { isNumber, isObject, isString, oneOf } from "../json";
import { type PullRequest, type PullRequestList, type PullRequestSummary, prKey, repoKey } from "./github";
import { rebaseApplies, rebaseOrder } from "./rebase-order";

/** A rebase **Keep rebased** stopped: a `conflict`, or a `failed` fetch, push, or refusal, with git's or the refusal's `why`. */
export interface RebaseStop extends PullRequest {
	title: string;
	branch: string;
	onto: string;
	/** The pull request's head commit and its base branch's commit when it stopped. */
	head: string;
	base: string;
	outcome: "conflict" | "failed";
	/** The conflicting files, one per line, or why it failed. */
	why: string;
	at: number;
	/** A `conflict` whose **Resolve conflicts** repair session started, so neither the next pass nor a restart starts another. */
	repairStarted?: true;
}

/**
 * Which of your pull requests **Keep rebased** rebases in a repository: `approved`, those approved with passing checks
 * whose merge waits only on being up to date, or `every` one behind its base, drafts too, as **Rebase N behind** does.
 */
export type KeepRebasedMode = "approved" | "every";

export const KEEP_REBASED_MODES: readonly KeepRebasedMode[] = ["approved", "every"];

/**
 * What `keep-rebased.json` holds: `repos`, each a `repoKey` with **Keep rebased** on, sorted; `every`, those of them that
 * rebase every pull request behind, sorted, which a file saved before the choice existed lacks; and the stops by `prKey`.
 */
export interface KeepRebasedState {
	repos: string[];
	every: string[];
	stops: Record<string, RebaseStop>;
}

export const EMPTY_KEEP_REBASED: KeepRebasedState = { repos: [], every: [], stops: {} };

/** `PUT /api/keep-rebased`: turn **Keep rebased** `off` for the repository `repo`, a `repoKey`, or on with that mode. */
export interface KeepRebasedChange {
	repo: string;
	mode: KeepRebasedMode | "off";
}

/** `GET` and `PUT /api/keep-rebased`: the repositories with **Keep rebased** on, and those of them in `every` mode, by `repoKey`. */
export interface KeepRebasedAnswer {
	repos: string[];
	every: string[];
}

/** The mode **Keep rebased** has in `repo`, a `repoKey`, or `off`. */
export const keepRebasedMode = ({ repos, every }: KeepRebasedAnswer, repo: string): KeepRebasedMode | "off" =>
	!repos.includes(repo) ? "off" : every.includes(repo) ? "every" : "approved";

/**
 * A change to `keep-rebased.json`: the switch, a stop to remember, a pull request whose stop is over, the stops a pull
 * request read ends, or the conflict stop on commits `head` and `base` whose repair session started.
 */
export type KeepRebasedEdit =
	| ({ op: "switch" } & KeepRebasedChange)
	| { op: "stop"; stop: RebaseStop }
	| { op: "forget"; key: string }
	| { op: "read"; list: PullRequestList }
	| { op: "repair-started"; key: string; head: string; base: string };

const isStop = (value: unknown): value is RebaseStop =>
	isObject(value) &&
	[value.owner, value.repo, value.title, value.branch, value.onto, value.head, value.base, value.why].every(isString) &&
	isNumber(value.number) &&
	isNumber(value.at) &&
	oneOf(["conflict", "failed"] as const)(value.outcome) &&
	(value.repairStarted === undefined || value.repairStarted === true);

export function parseKeepRebased(value: unknown): KeepRebasedState | null {
	if (!isObject(value) || !Array.isArray(value.repos) || !value.repos.every(isString) || !isObject(value.stops)) return null;
	const every = value.every ?? [];
	if (!Array.isArray(every) || !every.every(isString)) return null;
	return Object.values(value.stops).every(isStop) ? { repos: value.repos, every, stops: value.stops as Record<string, RebaseStop> } : null;
}

/** Whether `stop` still holds for `pr`: neither its head nor its base's commit moved since. */
const stillStopped = (stop: RebaseStop, pr: PullRequestSummary): boolean => stop.head === pr.headOid && stop.base === pr.baseOid;

/**
 * The stops `list` leaves: a repository GitHub answered for drops each stop whose pull request is no longer one a rebase
 * applies to or whose commits moved; one it did not answer for keeps them.
 */
function stopsAfterRead(stops: Record<string, RebaseStop>, list: PullRequestList): Record<string, RebaseStop> {
	const answered = new Set<string>();
	const listed = new Map<string, PullRequestSummary>();
	for (const repo of list.repos) {
		if (!("pullRequests" in repo)) continue;
		answered.add(repoKey(repo));
		for (const pr of repo.pullRequests) listed.set(prKey(pr), pr);
	}
	const kept = Object.entries(stops).filter(([key, stop]) => {
		if (!answered.has(repoKey(stop))) return true;
		const pr = listed.get(key);
		return pr !== undefined && (conflicting(pr) || rebaseApplies(pr)) && stillStopped(stop, pr);
	});
	return kept.length === Object.keys(stops).length ? stops : Object.fromEntries(kept);
}

/** `keys` with `key` in or out, as `inside` says, sorted; `keys` itself when it already is. */
const withKey = (keys: string[], key: string, inside: boolean): string[] =>
	keys.includes(key) === inside ? keys : inside ? [...keys, key].sort() : keys.filter(other => other !== key);

/**
 * `state` after `edit`, or `state` itself when it changes nothing. Turning a repository off forgets its stops, so turning
 * it on again tries them again; changing its mode keeps them, since its commits did not move.
 */
export function applyKeepRebased(state: KeepRebasedState, edit: KeepRebasedEdit): KeepRebasedState {
	switch (edit.op) {
		case "switch": {
			if (keepRebasedMode(state, edit.repo) === edit.mode) return state;
			const on = edit.mode !== "off";
			const stops = on ? state.stops : Object.fromEntries(Object.entries(state.stops).filter(([, stop]) => repoKey(stop) !== edit.repo));
			return { repos: withKey(state.repos, edit.repo, on), every: withKey(state.every, edit.repo, edit.mode === "every"), stops };
		}
		case "stop":
			return { ...state, stops: { ...state.stops, [prKey(edit.stop)]: edit.stop } };
		case "forget": {
			if (!(edit.key in state.stops)) return state;
			const { [edit.key]: _, ...stops } = state.stops;
			return { ...state, stops };
		}
		case "read": {
			const stops = stopsAfterRead(state.stops, edit.list);
			return stops === state.stops ? state : { ...state, stops };
		}
		case "repair-started": {
			const stop = state.stops[edit.key];
			if (!stop || stop.outcome !== "conflict" || stop.repairStarted || stop.head !== edit.head || stop.base !== edit.base) return state;
			return { ...state, stops: { ...state.stops, [edit.key]: { ...stop, repairStarted: true } } };
		}
		default: {
			const unhandled: never = edit;
			return unhandled;
		}
	}
}

/**
 * The conflict stops whose **Resolve conflicts** repair session has not started and that `list` shows on the commits they
 * stopped on, each with its pull request and the workspace a session on it starts in.
 */
export function repairsDue(list: PullRequestList, { stops }: KeepRebasedState): { key: string; stop: RebaseStop; pr: PullRequestSummary; cwd: string }[] {
	return list.repos.flatMap(repo => {
		const cwd = repo.cwds[0];
		if (!("pullRequests" in repo) || cwd === undefined) return [];
		return repo.pullRequests.flatMap(pr => {
			const key = prKey(pr);
			const stop = stops[key];
			return stop && stop.outcome === "conflict" && !stop.repairStarted && stillStopped(stop, pr) ? [{ key, stop, pr, cwd }] : [];
		});
	});
}

/** A rebase **Keep rebased** runs: the pull request, the workspace it runs in, and the commits the read gave, which a stop is remembered by. */
export interface KeepRebasedRun {
	pr: PullRequestSummary;
	cwd: string;
	head: string;
	base: string;
}

/** Whether `pr` is yours, not merged, and GitHub says it conflicts with its base: its rebase stops before any push. */
const conflicting = (pr: PullRequestSummary): boolean => pr.role === "author" && pr.state !== "merged" && pr.conflicts;

/**
 * Whether **Keep rebased** starts from `pr`: it conflicts, so the rebase stops and tells you without a push, or it is
 * approved with passing checks and GitHub holds its merge only because the base requires it up to date. Each push makes
 * every review bot review the pull request again, so a pull request GitHub would merge as it is, or that something else
 * blocks, is never pushed.
 */
const readyBehind = (pr: PullRequestSummary): boolean =>
	conflicting(pr) || (rebaseApplies(pr) && pr.mergeState === "behind" && pr.review === "approved" && pr.checks === "passing");

/** Whether **Keep rebased** in `every` mode starts from `pr`: it conflicts, so the stop tells you, or a rebase applies. */
const anyBehind = (pr: PullRequestSummary): boolean => conflicting(pr) || rebaseApplies(pr);

/**
 * What **Keep rebased** rebases after a read of `list`, in order: in each repository with it on and a workspace, every
 * pull request its mode picks, {@link readyBehind} or {@link anyBehind}, and each behind one stacked on it, bottom of
 * each stack first. It leaves out one whose last rebase stopped on the commits it has now, one whose commits the read
 * did not give, one the dashboard's merge queue holds, which updates its branch itself, and every one stacked above a
 * pull request it leaves out.
 */
export function keepRebasedRuns(list: PullRequestList, { repos, every, stops }: KeepRebasedState, queued: (pr: PullRequest) => boolean = () => false): KeepRebasedRun[] {
	const on = new Set(repos);
	return list.repos.flatMap(repo => {
		const cwd = repo.cwds[0];
		if (!("pullRequests" in repo) || cwd === undefined || !on.has(repoKey(repo))) return [];
		const held = new Set<string>();
		return rebaseOrder(repo.pullRequests, every.includes(repoKey(repo)) ? anyBehind : readyBehind)
			.filter(anyBehind)
			.flatMap(pr => {
				const { headOid: head, baseOid: base } = pr;
				const stop = stops[prKey(pr)];
				if ((pr.stackedOn !== null && held.has(pr.stackedOn)) || !head || !base || (stop && stillStopped(stop, pr)) || queued(pr)) {
					held.add(pr.head);
					return [];
				}
				return [{ pr, cwd, head, base }];
			});
	});
}
