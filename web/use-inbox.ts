/** The Inbox's items and this browser's marks on them, which the Inbox page and its sidebar row's count share. */
import { useEffect, useMemo, useState } from "react";
import type { RepoPullRequests } from "../src/shared/github";
import type { RosterHost } from "../src/shared/sessions";
import { useDashboardStatus } from "./components/dashboard-context";
import { decodeMarks, encodeMarks, type InboxItem, type InboxMarks, inboxItems, keptMarks, nextWake, shownItems } from "./inbox-model";
import { pullRequestsStore } from "./reads";
import { useStoredState } from "./stored-state";

const MARKS_KEY = "omp-agents.inbox-marks";
const NO_REPOS: RepoPullRequests[] = [];

/** When this page first saw each question or bare wait, by item key, which the roster does not say. */
const firstSeen = new Map<string, number>();
function seenAt(key: string): number {
	const seen = firstSeen.get(key);
	if (seen !== undefined) return seen;
	const now = Date.now();
	firstSeen.set(key, now);
	return now;
}

export interface Inbox {
	/** The items waiting on you, less the ones done or snoozed, in the order to answer them. */
	items: InboxItem[];
	marks: InboxMarks;
	/** Whether the roster and the pull request list are read, so an empty list means nothing waits. */
	loaded: boolean;
	setMarks: (next: InboxMarks | ((prev: InboxMarks) => InboxMarks)) => void;
}

/**
 * The Inbox of `hosts`, the live sessions of the sidebar's workspace, with the pull requests of the list the sidebar's
 * workspace reads. A snooze that ends shows its item again on time. Once the roster and the pull request list are read,
 * the marks of items that stopped waiting are dropped.
 */
export function useInbox(hosts: RosterHost[]): Inbox {
	const { pullRequestsScope, connected } = useDashboardStatus();
	const { read } = pullRequestsStore.use(pullRequestsScope);
	const repos = read?.data.repos ?? NO_REPOS;
	const all = useMemo(() => inboxItems(hosts, repos, seenAt), [hosts, repos]);
	const [marks, setMarks] = useStoredState(MARKS_KEY, decodeMarks, encodeMarks);
	const [now, setNow] = useState(Date.now);
	const wake = nextWake(marks, now);
	useEffect(() => {
		if (wake === null) return;
		const timer = setTimeout(() => setNow(Date.now()), wake - Date.now());
		return () => clearTimeout(timer);
	}, [wake]);
	const loaded = connected && read !== null && read !== undefined;
	useEffect(() => {
		if (loaded) setMarks(prev => keptMarks(prev, all, Date.now()));
	}, [loaded, all, setMarks]);
	const items = useMemo(() => shownItems(all, marks, now), [all, marks, now]);
	return { items, marks, loaded, setMarks };
}
