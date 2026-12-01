/** The merge method a pull request's merge button starts with, and the one the last confirmed merge used, both kept in this browser. */
import type { PullRequest, PullRequestDetail } from "../src/shared/github";
import { MERGE_METHODS, type MergeMethod, type MergeMethodChoice, startingMethod } from "../src/shared/source-control";
import { getJson } from "./api";
import { useStoredState } from "./stored-state";

const CHOICE_KEY = "omp-agents.merge-method";
const LAST_KEY = "omp-agents.last-merge-method";

const asMethod = (raw: string | null): MergeMethod | null => MERGE_METHODS.find(method => method === raw) ?? null;

/** Settings' **Default merge method**: `last` until you pick another. */
export const useMergeMethodChoice = (): [MergeMethodChoice, (choice: MergeMethodChoice) => void] => useStoredState<MergeMethodChoice>(CHOICE_KEY, raw => asMethod(raw) ?? "last");

/** The method the last confirmed merge used, `null` before the first merge. */
export const useLastMergeMethod = (): [MergeMethod | null, (method: MergeMethod | null) => void] => useStoredState<MergeMethod | null>(LAST_KEY, asMethod, method => method ?? "");

/** The method a merge of `pr` starts with, from `choice` and `last` and the methods its repository allows, read from the server; `null` where it allows none. */
export async function readStartingMethod(pr: PullRequest, choice: MergeMethodChoice, last: MergeMethod | null): Promise<MergeMethod | null> {
	const detail = await getJson<PullRequestDetail>(`/api/pull-request?${new URLSearchParams({ owner: pr.owner, repo: pr.repo, number: String(pr.number) })}`);
	return startingMethod(choice, last, detail.mergeMethods);
}
