/**
 * The Inbox page: the sessions waiting on you and the pull requests where it is your move, listed on the left, the open
 * one read and answered on the right. Done and Snooze take an item out and open the next one.
 */
import { IconCheckmark1, IconClockSnooze, IconInboxChecked, IconSquareArrowTopRight } from "central-icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { hashForSession, type LiveView, type RosterHost } from "../../../src/shared/sessions";
import type { Workspace } from "../../../src/shared/workspaces";
import { TabItem, Tabs, TabsList } from "@/components/ui/tabs";
import { SizeProvider } from "@/lib/size-context";
import { type InboxItem, isUnread, withDone, withOpened, withSnoozed } from "../../inbox-model";
import { useShowConversation } from "../../pane-store";
import { type ModelList, UNREAD } from "../../reads";
import { hashForPullRequests } from "../../routing";
import { useShortcuts } from "../../shortcuts";
import { activityControl } from "../../activity";
import type { Inbox } from "../../use-inbox";
import { useDashboardActions } from "../dashboard-context";
import { BarButton, CH_CLOSE, CH_NEXT, CH_PREVIOUS, DetailBar, ListSplit } from "../list-split";
import { Header } from "../page-header";
import { ViewConversation } from "../pane";
import type { PullRequestDetailTab } from "../pull-requests/pr-details";
import { PullRequestDetails, usePullRequestCopyShortcuts } from "../pull-requests/pr-page";
import { InboxRow, placeOf } from "./row";

type Filter = "all" | InboxItem["kind"];

interface InboxPageProps {
	/** The Inbox the app computes once, which the sidebar's count shares. */
	inbox: Inbox;
	/** The live sessions of the sidebar's workspace. */
	hosts: RosterHost[];
	lastHosts: ReadonlyMap<string, RosterHost>;
	/** Each live session's models, by instance id. */
	models: ReadonlyMap<string, ModelList>;
	workspaces: Workspace[];
}

export function InboxPage({ inbox: { items, marks, loaded, setMarks }, hosts, lastHosts, models, workspaces }: InboxPageProps) {
	const { send } = useDashboardActions();
	const [filter, setFilter] = useState<Filter>("all");
	const listed = useMemo(() => (filter === "all" ? items : items.filter(item => item.kind === filter)), [items, filter]);
	// `undefined` opens the first item on arrival; `null` closes the reader.
	const [openKey, setOpenKey] = useState<string | null | undefined>(undefined);
	// Where the open item sat, so one that leaves the list (validated, answered, stopped waiting) hands over to the item after it.
	const lastAt = useRef(0);
	const found = openKey ? listed.findIndex(item => item.key === openKey) : -1;
	const at = openKey === null || listed.length === 0 ? -1 : found >= 0 ? found : openKey === undefined ? 0 : Math.min(lastAt.current, listed.length - 1);
	if (at >= 0) lastAt.current = at;
	const open = listed[at] ?? null;
	const rows = useRef(new Map<string, HTMLButtonElement>()).current;
	const sessions = items.filter(item => item.kind === "session").length;

	useEffect(() => {
		if (!open) return;
		if (openKey && openKey !== open.key) setOpenKey(open.key);
		setMarks(prev => withOpened(prev, open.key));
		rows.get(open.key)?.scrollIntoView({ block: "nearest" });
	}, [open?.key]);

	const step = (by: 1 | -1): boolean | void => {
		const next = listed[at < 0 ? (by === 1 ? 0 : listed.length - 1) : at + by];
		if (!next) return listed.length > 0 ? undefined : false;
		setOpenKey(next.key);
	};
	/** Takes `item` out of the list with `mark`, opening the item after it, or the one before at the list's end. */
	const settle = (item: InboxItem, mark: () => void): void => {
		const index = listed.indexOf(item);
		setOpenKey((listed[index + 1] ?? listed[index - 1])?.key ?? null);
		mark();
	};
	const done = (item: InboxItem): void =>
		settle(item, () => {
			// A finished turn is read for good, so it leaves the panes' unread marks too; anything else is hidden until it waits on something else.
			if (item.kind === "session" && item.wait.kind === "turn") send({ t: "read", instanceId: item.host.instanceId });
			setMarks(prev => withDone(prev, item.key));
		});
	const snooze = (item: InboxItem): void => settle(item, () => setMarks(prev => withSnoozed(prev, item.key, Date.now())));
	useShortcuts({
		inboxNext: () => step(1),
		inboxPrevious: () => step(-1),
		inboxDone: () => (open ? done(open) : false),
		inboxSnooze: () => (open ? snooze(open) : false),
	});

	const list = (
		<div className="flex min-h-full flex-col">
			<div className="sticky top-0 z-10 border-b border-border bg-background/95 px-3 py-2 backdrop-blur">
				<SizeProvider size="compact">
					<Tabs value={filter} onValueChange={value => setFilter(value as Filter)}>
						<TabsList aria-label="Which items">
							<TabItem {...activityControl("inbox.filter")} value="all" label="All" badge={items.length || undefined} />
							<TabItem {...activityControl("inbox.filter")} value="session" label="Sessions" badge={sessions || undefined} />
							<TabItem {...activityControl("inbox.filter")} value="pull-request" label="Pull requests" badge={items.length - sessions || undefined} />
						</TabsList>
					</Tabs>
				</SizeProvider>
			</div>
			{listed.length === 0 ? (
				<p className="px-4 py-4 text-sm text-muted-foreground">{loaded ? "Nothing needs you." : "Loading…"}</p>
			) : (
				<ul className="flex flex-col gap-px p-2">
					{listed.map(item => (
						<li key={item.key}>
							<InboxRow item={item} open={item === open} unread={isUnread(item, marks)} rows={rows} onOpen={() => setOpenKey(item.key)} />
						</li>
					))}
				</ul>
			)}
		</div>
	);

	return (
		<div className="flex h-full min-h-0 flex-1 flex-col">
			<Header title="Inbox" meta="The sessions waiting on you and the pull requests where it is your move" />
			<div className="min-h-0 flex-1">
				<ListSplit
					widthKey="omp-agents.inbox-list-width"
					resizeLabel="Resize the Inbox list"
					detailLabel="Open item"
					defaultWidth={400}
					empty={loaded ? { icon: IconInboxChecked, title: "Nothing needs you", hint: "Sessions that ask or finish, and pull requests where it is your move, show here." } : { icon: IconInboxChecked, title: "Loading", hint: "Reading your sessions and pull requests." }}
					list={list}
					detail={
						open && (
							<section key={open.key} aria-label={open.kind === "session" ? "Session" : `Pull request #${open.pr.number}`} className="flex h-full min-h-0 flex-col">
								<DetailBar
									leading={leadingOf(open)}
									previous={{ label: "Previous item", icon: CH_PREVIOUS, shortcut: "inboxPrevious", onClick: at > 0 ? () => step(-1) : undefined }}
									next={{ label: "Next item", icon: CH_NEXT, shortcut: "inboxNext", onClick: at < listed.length - 1 ? () => step(1) : undefined }}
									close={{ label: "Close", icon: CH_CLOSE, onClick: () => setOpenKey(null) }}
								>
									<BarButton action={{ label: "Snooze for an hour", icon: <IconClockSnooze />, shortcut: "inboxSnooze", control: "inbox.snooze", onClick: () => snooze(open) }} />
									<BarButton action={{ label: "Done", icon: <IconCheckmark1 />, shortcut: "inboxDone", control: "inbox.done", onClick: () => done(open) }} />
									<BarButton
										action={
											open.kind === "session"
												? { label: "Open session", icon: <IconSquareArrowTopRight />, href: hashForSession(open.host.sessionId) }
												: { label: "Open in Pull requests", icon: <IconSquareArrowTopRight />, href: hashForPullRequests(open.pr) }
										}
									/>
								</DetailBar>
								{open.kind === "session" ? (
									<SessionReader host={open.host} lastHost={lastHosts.get(open.host.instanceId) ?? null} models={models.get(open.host.instanceId) ?? UNREAD} workspaces={workspaces} />
								) : (
									<PullRequestReader hosts={hosts} item={open} />
								)}
							</section>
						)
					}
				/>
			</div>
		</div>
	);
}

/** The reader's bar names where the item lives: the session's Workspace and branch, or the pull request's repository and branch. */
function leadingOf(item: InboxItem): string {
	const branch = item.kind === "session" ? item.host.branch?.name : item.pr.head;
	return branch ? `${placeOf(item)} · ${branch}` : placeOf(item);
}

interface SessionReaderProps {
	host: RosterHost;
	lastHost: RosterHost | null;
	models: ModelList;
	workspaces: Workspace[];
}

/** The session's conversation, its question, and its composer, as its pane shows them. */
function SessionReader({ host, lastHost, models, workspaces }: SessionReaderProps) {
	const view = useMemo((): LiveView => ({ kind: "live", instanceId: host.instanceId, agentId: null }), [host.instanceId]);
	useShowConversation(view);
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<ViewConversation view={view} focused={false} host={host} lastHost={lastHost} session={null} models={models} workspaces={workspaces} header={false} />
		</div>
	);
}

/** The pull request's details with its actions, as the Pull requests page shows them. */
function PullRequestReader({ hosts, item }: { hosts: RosterHost[]; item: Extract<InboxItem, { kind: "pull-request" }> }) {
	const [tab, setTab] = useState<PullRequestDetailTab>("summary");
	usePullRequestCopyShortcuts(item.pr);
	return (
		<div className="min-h-0 flex-1 overflow-y-auto">
			<PullRequestDetails hosts={hosts} target={item.pr} placement="page" tab={tab} onTab={setTab} findable />
		</div>
	);
}
