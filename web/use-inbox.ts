/** The Inbox's items and this browser's marks on them, computed once for the window, which the Inbox page and its sidebar row's count share. */
import { useEffect, useMemo, useState } from "react";
import type { RepoPullRequests } from "../src/shared/github";
import type { PastSession, RosterHost } from "../src/shared/sessions";
import { decodeMarks, encodeMarks, type InboxItem, type InboxMarks, inboxItems, keptMarks, nextWake, shownItems, stoppedSessions, withSeen } from "./inbox-model";
import { useProgramStatuses } from "./program-statuses-store";
import { pullRequestsStore } from "./reads";
import { useStoredState } from "./stored-state";

const MARKS_KEY = "omp-agents.inbox-marks";
const NO_REPOS: RepoPullRequests[] = [];

export interface Inbox {
	/** The items waiting on you, less the ones done or snoozed, in the order to answer them. */
	items: InboxItem[];
	/** The same, snoozed ones included, for **Display › Show snoozed**. */
	withSnoozed: InboxItem[];
	/** The ids of the stopped sessions among `withSnoozed`, which the sidebar leaves to the Inbox. */
	stopped: ReadonlySet<string>;
	marks: InboxMarks;
	/** Whether the roster and the pull request list are read, so an empty list means nothing waits. */
	loaded: boolean;
	setMarks: (next: InboxMarks | ((prev: InboxMarks) => InboxMarks)) => void;
}

/**
 * The Inbox of `hosts` and `past`, the live and past sessions the sidebar may list, and `remoteHosts`, the paired machines', with the
 * pull requests of `scope`, the list the sidebar's workspace reads, and the statuses programs outside the dashboard
 * report; the app calls it once and hands the result to the sidebar and the page. A question or a bare wait is marked
 * seen once it shows, to date it. A snooze that ends shows its item again on time. Once the roster and the pull request
 * list are read, the marks of items that stopped waiting are dropped.
 */
export function useInbox({ hosts, past }: { hosts: RosterHost[]; past: PastSession[] }, remoteHosts: RosterHost[], scope: string, connected: boolean): Inbox {
	const { read } = pullRequestsStore.use(scope);
	const programs = useProgramStatuses();
	const repos = read?.data.repos ?? NO_REPOS;
	const [marks, setMarks] = useStoredState(MARKS_KEY, decodeMarks, encodeMarks);
	const [now, setNow] = useState(Date.now);
	const { seen } = marks;
	const all = useMemo(() => inboxItems([...hosts, ...remoteHosts], repos, programs, key => seen[key] ?? now, past), [hosts, remoteHosts, past, repos, programs, seen, now]);
	useEffect(() => {
		setMarks(prev => withSeen(prev, all, Date.now()));
	}, [all, setMarks]);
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
	const withSnoozed = useMemo(() => shownItems(all, marks, now, true), [all, marks, now]);
	const stopped = useMemo(() => stoppedSessions(withSnoozed), [withSnoozed]);
	return useMemo(() => ({ items, withSnoozed, stopped, marks, loaded, setMarks }), [items, withSnoozed, stopped, marks, loaded, setMarks]);
}
