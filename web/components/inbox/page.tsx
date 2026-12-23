/**
 * The Inbox page: the sessions waiting on you, the pull requests where it is your move, and the programs outside the
 * dashboard that are blocked, failed, or done, listed on the left, the open one read and answered on the right. **Filter** narrows the list; Done and Snooze take an item out and open the next one.
 */
import { IconCheckmark1, IconClockSnooze, IconFolder1, IconInboxChecked, IconLayersTwo, IconSquareArrowTopRight } from "central-icons";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ProgramRecord } from "../../../src/shared/program-status";
import { hashForSession, type LiveView, type PastSession, type RosterHost, type View } from "../../../src/shared/sessions";
import type { Workspace } from "../../../src/shared/workspaces";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { SizeProvider } from "@/lib/size-context";
import { decodeInboxDisplay, EVERY_STATUS, filteredInbox, filtersInbox, type InboxFilter, type InboxItem, inboxOptions, isUnread, NO_INBOX_FILTER, placeOf, type ReadState, sessionIdOf, statusKey, statusName, stillOpen, unreadFirst, withItemDone, withItemSnoozed, withOpened } from "../../inbox-model";
import { MenuSwitchItem } from "@/components/ui/menu";
import { activityControl } from "../../activity";
import { useStoredState } from "../../stored-state";
import { useShowConversation } from "../../pane-store";
import { type ModelList, UNREAD } from "../../reads";
import { hashForInbox, hashForPullRequests, hashForView } from "../../routing";
import { shortcutLabels, useShortcuts } from "../../shortcuts";
import type { Inbox } from "../../use-inbox";
import { Age } from "../age";
import { useDashboardActions } from "../dashboard-context";
import { DisplayButton, ListFilterBar, NothingMatches, setField } from "../list-filter-bar";
import { BarButton, CH_CLOSE, CH_NEXT, CH_PREVIOUS, DetailBar, ListSplit } from "../list-split";
import { Header } from "../page-header";
import { ViewConversation } from "../pane";
import type { PullRequestDetailTab } from "../pull-requests/pr-details";
import { PullRequestDetails, usePullRequestCopyShortcuts } from "../pull-requests/pr-page";
import { programStatusSummary } from "../terminal/program-status";
import { InboxActions } from "./actions";
import { InboxRow } from "./row";
import { SidebarToggle } from "../sidebar-panel";

const KIND_LABELS: Record<InboxItem["kind"], string> = { session: "Sessions", past: "Stopped sessions", "pull-request": "Pull requests", program: "Programs" };

interface InboxPageProps {
	/** The session whose item the address opens, as a notification's does; `null` for none. */
	target: string | null;
	/** The Inbox the app computes once, which the sidebar's count shares. */
	inbox: Inbox;
	/** The live sessions of the sidebar's workspace. */
	hosts: RosterHost[];
	lastHosts: ReadonlyMap<string, RosterHost>;
	/** Each live session's models, by instance id. */
	models: ReadonlyMap<string, ModelList>;
	workspaces: Workspace[];
	rightOpen: boolean;
	/** Tells the app which session the reader has open, so the right sidebar shows its details. */
	onSession: (host: RosterHost | null) => void;
	toggleRight: () => void;
	/** Receives the element under the header where the app places the right sidebar. */
	detailsSlot: (element: HTMLElement | null) => void;
}

export function InboxPage({ target, inbox: { items: waiting, withSnoozed: snoozedToo, marks, loaded, setMarks }, hosts, lastHosts, models, workspaces, rightOpen, onSession, toggleRight, detailsSlot }: InboxPageProps) {
	const { send, end } = useDashboardActions();
	const [display, setDisplay] = useStoredState("omp-agents.inbox-display", decodeInboxDisplay, JSON.stringify);
	const items = display.snoozed ? snoozedToo : waiting;
	const [filter, setFilter] = useState<InboxFilter>(NO_INBOX_FILTER);
	const filtering = filtersInbox(filter);
	const listed = useMemo(() => {
		const kept = filtering ? filteredInbox(items, filter, marks) : items;
		return display.unreadFirst ? unreadFirst(kept, marks) : kept;
	}, [items, filter, filtering, marks, display.unreadFirst]);
	const filterRef = useRef<HTMLDivElement>(null);
	// `undefined` opens the first item on arrival, then pins its key so a new arrival at the top never takes the reader; `null` closes the reader.
	const [openKey, setOpenKey] = useState<string | null | undefined>(undefined);
	// Where the open item sat, so one that leaves the list (validated, stopped waiting) hands over to the item after it.
	const lastAt = useRef(0);
	// The item the reader showed last, so a session you just answered stays open after its row leaves the list.
	const last = useRef<InboxItem | null>(null);
	const byKey = openKey ? listed.findIndex(item => item.key === openKey) : -1;
	const kept = byKey < 0 && openKey && openKey === last.current?.key ? stillOpen(last.current, listed, hosts) : null;
	const found = kept ? listed.indexOf(kept) : byKey;
	const held = kept && found < 0 ? kept : null;
	const at = held || target !== null || openKey === null || listed.length === 0 ? -1 : found >= 0 ? found : openKey === undefined ? 0 : Math.min(lastAt.current, listed.length - 1);
	if (at >= 0) lastAt.current = at;
	const open = held ?? listed[at] ?? null;
	// A paired machine's session is answered here like this computer's own; **Open** opens its pane, since its past page is that machine's.
	const remote = open?.kind === "session" && open.host.machine !== null;
	last.current = open;
	const openHost = open?.kind === "session" ? open.host : null;
	useEffect(() => onSession(openHost), [openHost, onSession]);
	useEffect(() => () => onSession(null), [onSession]);
	// A held session sits between the rows around where it was.
	const before = held ? lastAt.current - 1 : at - 1;
	const after = held ? lastAt.current : at + 1;
	const rows = useRef(new Map<string, HTMLButtonElement>()).current;
	const set = (change: Partial<InboxFilter>): void => setFilter({ ...filter, ...change });
	const fields = [
		setField({
			id: "kind",
			label: "Type",
			icon: IconLayersTwo,
			control: "inbox.filter.kind",
			noun: "types",
			options: inboxOptions<InboxItem["kind"]>(items, ["session", "past", "pull-request", "program"], filter.kinds, item => item.kind, kind => KIND_LABELS[kind]),
			checked: filter.kinds,
			onChecked: kinds => set({ kinds }),
		}),
		setField({
			id: "status",
			label: "Status",
			icon: IconInboxChecked,
			control: "inbox.filter.status",
			noun: "statuses",
			options: inboxOptions(items, EVERY_STATUS, filter.statuses, statusKey, statusName),
			checked: filter.statuses,
			onChecked: statuses => set({ statuses }),
		}),
		setField({
			id: "place",
			label: "Workspace or repository",
			icon: IconFolder1,
			control: "inbox.filter.repository",
			noun: "places",
			options: inboxOptions(items, [], filter.places, placeOf, place => place),
			checked: filter.places,
			onChecked: places => set({ places }),
		}),
		setField({
			id: "read",
			label: "Read",
			icon: IconCheckmark1,
			control: "inbox.filter.read",
			noun: "states",
			options: inboxOptions<ReadState>(items, ["unread", "read"], filter.reads, item => (isUnread(item, marks) ? "unread" : "read"), read => (read === "unread" ? "Unread" : "Read")),
			checked: filter.reads,
			onChecked: reads => set({ reads }),
		}),
	];

	useEffect(() => {
		if (!open) return;
		if (openKey !== open.key) setOpenKey(open.key);
		setMarks(prev => withOpened(prev, open.key));
		rows.get(open.key)?.scrollIntoView({ block: "nearest" });
	}, [open?.key]);

	// The address names its session once: the page then drops it, so the same notification opens it again. A session that waits on nothing here opens itself.
	useEffect(() => {
		if (target === null) return;
		const item = items.find(waits => sessionIdOf(waits) === target);
		if (!item && !loaded) return;
		if (item) {
			setFilter(NO_INBOX_FILTER);
			setOpenKey(item.key);
		}
		location.replace(item ? hashForInbox(null) : hashForSession(target));
	}, [target, items, loaded]);

	const step = (by: 1 | -1): boolean | void => {
		const next = listed[at < 0 && !held ? (by === 1 ? 0 : listed.length - 1) : by === 1 ? after : before];
		if (!next) return listed.length > 0 ? undefined : false;
		setOpenKey(next.key);
	};
	/** Takes `item` out of the list with `mark`, opening the item after it, or the one before at the list's end. */
	const settle = (item: InboxItem, mark: () => void): void => {
		const index = listed.indexOf(item);
		setOpenKey((index < 0 ? (listed[after] ?? listed[before]) : (listed[index + 1] ?? listed[index - 1]))?.key ?? null);
		mark();
	};
	const done = (item: InboxItem): void =>
		settle(item, () => {
			// A finished turn is read for good, so it leaves the panes' unread marks too; anything else is hidden until it waits on something else.
			if (item.kind === "session" && item.wait.kind === "turn" && !item.host.machine?.lastSeenAt) send({ t: "read", instanceId: item.host.instanceId });
			// The server keeps it, so a stopped session goes to Past on every page.
			if (item.kind === "past") send({ t: "move-to-past", sessionId: item.session.sessionId });
			setMarks(prev => withItemDone(prev, item, Date.now()));
		});
	const snooze = (item: InboxItem): void => settle(item, () => setMarks(prev => withItemSnoozed(prev, item, Date.now())));
	/** Ends `item`'s session; once it ends, the reader moves on if it showed it. */
	const archive = async (item: InboxItem): Promise<void> => {
		if (item.kind === "session" && (await end(item.host.instanceId)) && item.key === open?.key) settle(item, () => {});
	};
	/** Removes `item`'s program status from the dashboard, opening the item after it. */
	const clear = (item: InboxItem): void => {
		if (item.kind === "program") settle(item, () => send({ t: "clear-program-status", id: item.record.id }));
	};
	useShortcuts({
		inboxNext: () => step(1),
		inboxPrevious: () => step(-1),
		inboxDone: () => (open ? done(open) : false),
		inboxSnooze: () => (open ? snooze(open) : false),
	});

	const list = (
		<div className="flex min-h-full flex-col">
			<div ref={filterRef} className="sticky top-0 z-10 border-b border-border bg-background/95 px-3 py-2 backdrop-blur">
				<SizeProvider size="compact">
					<ListFilterBar
						tabs={<span className="text-xs text-muted-foreground tabular-nums">{filtering ? `${listed.length} of ${items.length}` : items.length} items</span>}
						fields={fields}
						filtering={filtering}
						controls={{ filter: "inbox.filter", clear: "inbox.filter.clear" }}
						onClearAll={() => setFilter(NO_INBOX_FILTER)}
						display={
							<DisplayButton label="Display" control="inbox.display" active={display.snoozed || display.unreadFirst}>
								<MenuSwitchItem {...activityControl("inbox.display.snoozed")} checked={display.snoozed} closeOnSelect={false} onCheckedChange={snoozed => setDisplay({ ...display, snoozed })}>
									Show snoozed
								</MenuSwitchItem>
								<MenuSwitchItem {...activityControl("inbox.display.unread-first")} checked={display.unreadFirst} closeOnSelect={false} onCheckedChange={unreadFirst => setDisplay({ ...display, unreadFirst })}>
									Show unread first
								</MenuSwitchItem>
							</DisplayButton>
						}
					/>
				</SizeProvider>
			</div>
			{listed.length === 0 ? (
				items.length > 0 ? (
					<div className="px-4 py-4">
						<NothingMatches noneMatch="No items match" search="" filtering={filtering} control="inbox.filter.clear" onClearSearch={() => {}} onClearFilters={() => setFilter(NO_INBOX_FILTER)} focusTarget={filterRef} />
					</div>
				) : (
					<p className="px-4 py-4 text-sm text-muted-foreground">{loaded ? "Nothing needs you." : "Loading…"}</p>
				)
			) : (
				<ul className="flex flex-col gap-px p-2">
					{listed.map(item => (
						<li key={item.key} className="group relative">
							<InboxRow item={item} open={item === open} unread={isUnread(item, marks)} rows={rows} onOpen={() => setOpenKey(item.key)} />
							<div className="absolute top-1.5 right-2 flex items-center gap-0.5 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 has-[[aria-expanded=true]]:opacity-100">
								<InboxActions item={item} onArchive={() => void archive(item)} onClear={() => clear(item)} />
							</div>
						</li>
					))}
				</ul>
			)}
		</div>
	);

	return (
		<div className="flex h-full min-h-0 flex-1 flex-col">
			<Header title="Inbox" />
			<div className="flex min-h-0 flex-1">
			<div className="min-h-0 min-w-0 flex-1">
				<ListSplit
					widthKey="omp-agents.inbox-list-width"
					resizeLabel="Resize the Inbox list"
					detailLabel="Open item"
					defaultWidth={400}
					empty={loaded ? { icon: IconInboxChecked, title: "Nothing needs you", hint: "Sessions that ask or finish, pull requests where it is your move, and programs that stop or finish show here." } : { icon: IconInboxChecked, title: "Loading", hint: "Reading your sessions, pull requests, and programs." }}
					list={list}
					detail={
						open && (
							<section key={open.key} aria-label={sectionLabel(open)} className="flex h-full min-h-0 flex-col">
								<DetailBar
									leading={leadingOf(open)}
									previous={{ label: "Previous item", icon: CH_PREVIOUS, shortcut: "inboxPrevious", onClick: listed[before] ? () => step(-1) : undefined }}
									next={{ label: "Next item", icon: CH_NEXT, shortcut: "inboxNext", onClick: listed[after] ? () => step(1) : undefined }}
									close={{ label: "Close", icon: CH_CLOSE, onClick: () => setOpenKey(null) }}
								>
									<span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-border max-phone:hidden" />
									<InboxActions item={open} onArchive={() => void archive(open)} onClear={() => clear(open)} menu />
									{open.kind !== "program" && (
										<BarButton
											action={
												open.kind === "session"
													? { label: "Open session", icon: <IconSquareArrowTopRight />, href: remote ? hashForView({ kind: "live", instanceId: open.host.instanceId, agentId: null }) : hashForSession(open.host.sessionId) }
													: open.kind === "past"
														? { label: "Open session", icon: <IconSquareArrowTopRight />, href: hashForSession(open.session.sessionId) }
														: { label: "Open in Pull requests", icon: <IconSquareArrowTopRight />, href: hashForPullRequests(open.pr) }
											}
										/>
									)}
									<BarButton action={{ label: "Snooze for an hour", icon: <IconClockSnooze />, shortcut: "inboxSnooze", control: "inbox.snooze", onClick: () => snooze(open) }} />
									<Tooltip content="Take it out of the Inbox" shortcut={shortcutLabels("inboxDone")}>
										<Button {...activityControl("inbox.done")} variant="secondary" size="compact" leadingIcon={IconInboxChecked} aria-label="Done" className="mx-1 shrink-0 max-phone:mx-0 max-phone:px-1.5" onClick={() => done(open)}>
											<span className="max-phone:hidden">Done</span>
										</Button>
									</Tooltip>
									{openHost && <SidebarToggle side="right" open={rightOpen} onToggle={toggleRight} />}
								</DetailBar>
								{open.kind === "session" ? (
									<SessionReader host={open.host} lastHost={lastHosts.get(open.host.instanceId) ?? null} models={models.get(open.host.instanceId) ?? UNREAD} workspaces={workspaces} />
								) : open.kind === "past" ? (
									<PastReader session={open.session} workspaces={workspaces} />
								) : open.kind === "program" ? (
									<ProgramReader record={open.record} />
								) : (
									<PullRequestReader hosts={hosts} item={open} />
								)}
							</section>
						)
					}
				/>
			</div>
			<div ref={detailsSlot} className="flex h-full shrink-0" />
			</div>
		</div>
	);
}

/** The reader's bar names where the item lives: the session's Workspace and branch, the pull request's repository and branch, or a program's id. */
function leadingOf(item: InboxItem): string {
	if (item.kind === "program") return item.record.id;
	if (item.kind === "past") return placeOf(item);
	const branch = item.kind === "session" ? item.host.branch?.name : item.pr.head;
	return branch ? `${placeOf(item)} · ${branch}` : placeOf(item);
}

/** What the reader's region is called for a screen reader. */
function sectionLabel(item: InboxItem): string {
	switch (item.kind) {
		case "session":
			return "Session";
		case "past":
			return "Stopped session";
		case "pull-request":
			return `Pull request #${item.pr.number}`;
		case "program":
			return "Program";
		default: {
			const unhandled: never = item;
			return unhandled;
		}
	}
}

/** A program's status as it last reported it: its state in words, its whole message, the record it reported under when the heading shows its name, and when. */
function ProgramReader({ record }: { record: ProgramRecord }) {
	return (
		<div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
			<h2 className="text-base font-medium text-pretty">{record.app ?? record.id}</h2>
			<p className="mt-1 text-sm text-muted-foreground">{programStatusSummary({ state: record.state, ...(record.kind && { kind: record.kind }), ...(record.progress !== undefined && { progress: record.progress }) })}</p>
			{record.msg && <p className="mt-4 max-w-prose text-sm whitespace-pre-wrap break-words">{record.msg}</p>}
			<dl className="mt-6 grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-1.5 text-xs">
				<dt className="text-muted-foreground">Last report</dt>
				<dd>
					<Age at={record.at} compact exact className="tabular-nums" />
				</dd>
			</dl>
		</div>
	);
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

/** A stopped session's conversation, as its pane shows it. */
function PastReader({ session, workspaces }: { session: PastSession; workspaces: Workspace[] }) {
	const view = useMemo((): View => ({ kind: "past", sessionId: session.sessionId }), [session.sessionId]);
	useShowConversation(view);
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<ViewConversation view={view} focused={false} host={null} lastHost={null} session={session} models={UNREAD} workspaces={workspaces} header={false} />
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
