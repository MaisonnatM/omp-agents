/** The Notifications page: pull request, Slack, provider, stopped-session, and update notices, with its tabs, **Filter**, **Display**, and search, each drawn from its {@link presentNotice} projection. */
import { IconArrowLoopDownLeft, IconArrowsRepeatRightLeft, IconBell, IconBubbleText, IconCalendarClock4, IconCheckmark1, IconCircleX, IconCrossMedium, IconDoubleCheckmark1, IconExclamationCircle, IconEyeOpen, IconFlag1, IconGauge, IconLayersTwo, IconMerged, IconSparklesTwo, IconArrowRotateClockwise, IconUser, IconWallet1 } from "central-icons";
import type { IconComponent } from "@/lib/icon-context";
import { type ReactNode, useRef, useState } from "react";
import { errorText } from "../../src/json";
import type { PullRequestSummary } from "../../src/shared/github";
import type { YourMove } from "../../src/shared/moves";
import type { Notice } from "../../src/shared/notices";
import type { ClientMsg } from "../../src/shared/protocol";
import { offerUndo, toasts } from "./toaster";
import { Button } from "@/components/ui/button";
import { PageFrame } from "./list-page";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { activityControl } from "../activity";
import { type NoticeAction as Action, type NoticeFace, follow, presentNotice } from "../notice-model";
import {
	DEFAULT_DISPLAY,
	filters,
	GROUPING_LABELS,
	GROUPINGS,
	groupedNotices,
	keepsNotice,
	listNotice,
	NOTICE_VIEWS,
	sourceOptions,
	VIEW_LABELS,
	withoutFilters,
} from "../notice-filter";
import { useNoticesDisplay, useNoticesFilter } from "../notice-state";
import { DisplayButton, dayField, GroupingSubmenu, ListFilterBar, NothingMatches, setField, ViewTabs } from "./list-filter-bar";
import { SearchField } from "./search-field";
import { readPinnedSkill } from "../pinned-skill";
import { pendingOf, pullRequestStart, QUICK_ACTIONS } from "../quick-actions";
import { pullRequestsStore } from "../reads";
import { sharedChecksInList } from "../shared-red-checks";
import { providerLabel, providerOrg } from "../labels";
import { Age } from "./age";
import { useDashboardActions, useDashboardStatus } from "./dashboard-context";
import { BrandMark, SLACK_LOGO } from "./integrations/brand-logos";
import { OrgIcon } from "./org-icon";
import { MergePopover, useMergeTarget } from "./pull-requests/merge-popover";

type Send = (msg: ClientMsg) => void;
type NoticeOp = Extract<ClientMsg, { t: "notice" }>["op"];
/** Marks notices read or clears them at once, then asks the server; a refusal puts them back with a toast. */
type ChangeNotices = (ids: string[], op: NoticeOp) => void;

/** The toast id of **Clear all**'s **Undo**. */
const CLEAR_ALL_UNDO = "notices-clear-all";

/** The title of the toast that says the server refused `op`. */
const refusalTitle = (op: NoticeOp): string =>
	op === "clear" ? "Could not clear notifications" : op === "restore" ? "Could not bring notifications back" : "Could not mark notifications read";

/** Each of your moves with its icon and the text tone of its badge. */
const MOVE_BADGE: Record<YourMove, { icon: IconComponent; tone: string }> = {
	review: { icon: IconEyeOpen, tone: "text-info-foreground" },
	merge: { icon: IconMerged, tone: "text-success-foreground" },
	"fix-ci": { icon: IconCircleX, tone: "text-destructive-foreground" },
	rebase: { icon: IconArrowsRepeatRightLeft, tone: "text-warning-foreground" },
	reply: { icon: IconBubbleText, tone: "text-warning-foreground" },
};

/** Where a notice came from, as a logo and a name: GitHub, Slack, the provider, omp, or omp-agents. */
function originOf(notice: Notice): { logo: ReactNode; label: string } {
	const mark = "size-3.5 shrink-0";
	const sparkles = <IconSparklesTwo className={cn(mark, "text-chart-4")} />;
	switch (notice.kind) {
		case "pull-request":
			return { logo: <OrgIcon org="github" className={mark} />, label: "GitHub" };
		case "slack":
			return { logo: <BrandMark logo={SLACK_LOGO} className={mark} />, label: "Slack" };
		case "plan":
		case "credits": {
			const Icon = notice.kind === "plan" ? IconGauge : IconWallet1;
			return { logo: <OrgIcon org={providerOrg(notice.provider)} className={mark} fallback={<Icon aria-hidden className={mark} />} />, label: providerLabel(notice.provider) };
		}
		case "omp":
		case "model":
		case "agent-model":
			return { logo: sparkles, label: "omp" };
		case "dashboard":
		case "dashboard-failed":
			return { logo: sparkles, label: "omp-agents" };
		case "stopped":
		case "routine-health":
		case "rebase-stopped":
		case "private-deleting":
		case "set-aside":
		case "battery":
		case "sync":
			return { logo: <IconExclamationCircle className={cn(mark, "text-warning-foreground")} />, label: "omp-agents" };
		case "project-done":
			return { logo: <IconFlag1 className={cn(mark, "text-muted-foreground")} />, label: "omp-agents" };
		default: {
			const unhandled: never = notice;
			return unhandled;
		}
	}
}

/** A notice toast's source line: the logo and name of where it came from. */
export function NoticeOrigin({ notice }: { notice: Notice }) {
	const { logo, label } = originOf(notice);
	return (
		<>
			{logo}
			<span className="truncate">{label}</span>
		</>
	);
}
const BADGE = "absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full bg-popover ring-2 ring-popover";
/** The box every face fills, so the headlines line up whichever face a notice has. */
const FACE = "relative mt-0.5 flex size-8 shrink-0";

/** A notice's picture: who it comes from with a badge for its source; an update's, a warning's (a stopped session, a routine run that errored, or a Mac on its battery), a finished project's, or a move nobody made's bare icon; or a provider's logo with a warning badge. */
function Face({ face }: { face: NoticeFace }) {
	switch (face.kind) {
		case "update":
			return (
				<span className={FACE}>
					<IconArrowRotateClockwise className="m-auto size-4 text-muted-foreground" />
				</span>
			);
		case "warning":
			return (
				<span className={FACE}>
					<IconExclamationCircle className="m-auto size-4 text-warning-foreground" />
				</span>
			);
		case "provider": {
			const Icon = face.window === "plan" ? IconGauge : IconWallet1;
			return (
				<span className={FACE}>
					<OrgIcon org={providerOrg(face.provider)} className="m-auto size-4" fallback={<Icon aria-hidden className="m-auto size-4 text-muted-foreground" />} />
					<span className={cn(BADGE, "text-destructive-foreground")}>
						<Icon aria-hidden className="size-2.5 icon-shapes:stroke-[2.5]" />
					</span>
				</span>
			);
		}
		case "move": {
			const { icon: Icon, tone } = MOVE_BADGE[face.move];
			if (!face.person) {
				return (
					<span className={FACE}>
						<Icon aria-hidden className={cn("m-auto size-4", tone)} />
					</span>
				);
			}
			return (
				<Avatar person={face.person}>
					<span className={cn(BADGE, tone)}>
						<Icon aria-hidden className="size-2.5 icon-shapes:stroke-[2.5]" />
					</span>
				</Avatar>
			);
		}
		case "slack":
			return (
				<Avatar person={face.person}>
					<span className={BADGE}>
						<BrandMark logo={SLACK_LOGO} className="size-3" />
					</span>
				</Avatar>
			);
		case "done":
			return (
				<span className={FACE}>
					<IconCheckmark1 className="m-auto size-4 text-muted-foreground" />
				</span>
			);
	}
}

/** A person's picture, or a neutral person icon while they have none. */
function Avatar({ person, children }: { person: { name: string; avatarUrl: string | null }; children: ReactNode }) {
	return (
		<span className={FACE}>
			{person.avatarUrl ? (
				<img src={person.avatarUrl} alt="" referrerPolicy="no-referrer" loading="lazy" className="size-full rounded-full object-cover" />
			) : (
				<IconUser aria-hidden className="m-auto size-4 text-muted-foreground" />
			)}
			{children}
		</span>
	);
}

/** **Merge**: merges after the same confirmation as a pull request's details, and marks the notice read once the server took it. */
function NoticeMerge({ pr, onMerged }: { pr: PullRequestSummary; onMerged: () => void }) {
	const { connected } = useDashboardStatus();
	const [open, setOpen] = useState(false);
	const target = useMergeTarget(pr, open);
	return (
		<MergePopover pr={pr} target={target.data} error={target.error} onQueued={onMerged} open={open} onOpenChange={setOpen} align="start">
			{({ pending }) => (
				<Button variant="secondary" size="compact" leadingIcon={IconMerged} loading={pending} disabled={!connected}>
					Merge
				</Button>
			)}
		</MergePopover>
	);
}

/** A notice's button: **Update**, the quick action that makes a pull request's move, **Merge**, or **Continue all**; `onDone` runs once it acted. */
function NoticeAction({ id, action, send, onDone }: { id: string; action: Action; send: Send; onDone: () => void }) {
	const { start } = useDashboardActions();
	const { connected, starts, pullRequestsScope } = useDashboardStatus();
	// The list the Pull requests page reads, cached, so Fix CI leaves alone the checks red on the default branch as it does there.
	const pulls = pullRequestsStore.use(pullRequestsScope).read;
	const read = () => send({ t: "notice", ids: [id], op: "read" });
	switch (action.kind) {
		case "none":
			return null;
		case "update":
			return (
				<Button
					{...activityControl("notices.update")}
					variant="secondary"
					size="compact"
					loading={action.updating}
					disabled={!connected || !action.ready}
					onClick={() => send({ t: "notice", ids: [id], op: "update" })}
				>
					{action.updating ? "Updating" : "Update"}
				</Button>
			);
		case "merge":
			return (
				<NoticeMerge
					pr={action.pr}
					onMerged={() => {
						read();
						onDone();
					}}
				/>
			);
		case "quick": {
			const { pr, cwd } = action;
			const pending = pendingOf(starts.quick, { kind: "pull-request", pr }) !== null;
			return (
				<Button
					variant="secondary"
					size="compact"
					disabled={!connected || pending}
					onClick={() => {
						start(pullRequestStart(pr, action.action, cwd, readPinnedSkill(), pulls ? sharedChecksInList(pulls.data, pr) : []));
						read();
						onDone();
					}}
				>
					{QUICK_ACTIONS[action.action].label}
				</Button>
			);
		}
		case "continue-all": {
			const resuming = starts.resumeAll?.phase === "starting";
			return (
				<Button
					variant="secondary"
					size="compact"
					leadingIcon={IconArrowLoopDownLeft}
					loading={resuming}
					disabled={!connected || resuming}
					onClick={() => {
						start({ kind: "resume-all", sessionIds: action.sessionIds });
						read();
						onDone();
					}}
				>
					Continue all
				</Button>
			);
		}
		default: {
			const unhandled: never = action;
			return unhandled;
		}
	}
}

function NoticeRow({ notice, send, onChange }: { notice: Notice; send: Send; onChange: ChangeNotices }) {
	const { connected } = useDashboardStatus();
	const { headline, preview, failed, busy, link, face, action } = presentNotice(notice, Date.now());
	const read = () => {
		if (!notice.read) onChange([notice.id], "read");
	};
	const label = `${notice.read ? "" : "Unread: "}${headline}`;
	// After its quick action, a pull request's notice opens the pull request, where the session it started shows.
	const done = () => {
		if (action.kind === "quick") follow(link);
	};
	return (
		<li className="group relative flex items-start gap-3 rounded-lg px-3 py-2.5 hover:bg-muted/70 has-[>a:focus-visible]:bg-muted/70">
			{link ? (
				<a
					{...activityControl("notices.item")}
					href={link.href}
					target={link.external ? "_blank" : undefined}
					rel={link.external ? "noreferrer" : undefined}
					aria-label={label}
					className="absolute inset-0 rounded-lg focus-visible:outline-none"
					onClick={read}
				/>
			) : (
				<button {...activityControl("notices.item")} type="button" aria-label={notice.read ? headline : `Mark read: ${headline}`} className="absolute inset-0 rounded-lg focus-visible:outline-none" onClick={read} />
			)}
			{!notice.read && <span aria-hidden className="absolute top-[22px] left-1 size-1.5 rounded-full bg-info" />}
			<Face face={face} />
			<div className="pointer-events-none flex min-w-0 flex-1 flex-col gap-0.5">
				<div className="flex items-baseline gap-2">
					<span className={cn("min-w-0 flex-1 truncate text-[13px]", notice.read ? "text-muted-foreground" : "font-medium text-foreground")}>{headline}</span>
					<Age at={notice.at} compact className="shrink-0 text-[11px] tabular-nums text-muted-foreground group-hover:invisible group-focus-within:invisible" />
				</div>
				<p role={failed ? "alert" : undefined} className={cn("line-clamp-2 text-xs leading-relaxed", failed ? "text-destructive-foreground" : notice.read ? "text-muted-foreground" : "text-foreground/80")}>
					{preview}
				</p>
				<div className="pointer-events-auto relative mt-1 flex empty:hidden">
					<NoticeAction id={notice.id} action={action} send={send} onDone={done} />
				</div>
			</div>
			<Tooltip content="Clear">
				<Button
					{...activityControl("notices.clear")}
					variant="ghost"
					size="icon-compact"
					aria-label={`Clear: ${headline}`}
					disabled={!connected || busy}
					onClick={() => onChange([notice.id], "clear")}
					className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
				>
					<IconCrossMedium />
				</Button>
			</Tooltip>
		</li>
	);
}

/**
 * The Notifications page: how many notices are unread, its bar, and the list of them grouped as **Display** says, unread
 * first. Marking read and clearing show at once, over the server's list, until the server took them or refused.
 */
export function NotificationsPage({ notices: served }: { notices: Notice[] }) {
	const { send, request } = useDashboardActions();
	const { connected } = useDashboardStatus();
	const [changes, setChanges] = useState<ReadonlyMap<string, NoticeOp>>(new Map());
	const change: ChangeNotices = (ids, op) => {
		const mine = new Map(ids.map(id => [id, op] as const));
		const drop = (): void =>
			setChanges(current => {
				const next = new Map(current);
				for (const id of ids) if (next.get(id) === op) next.delete(id);
				return next;
			});
		setChanges(current => new Map([...current, ...mine]));
		request({ t: "notice", ids, op }).then(drop, (error: unknown) => {
			drop();
			// The refused notices are back already, so **Undo** has nothing left to undo.
			if (op === "clear") toasts.dismiss(CLEAR_ALL_UNDO);
			toasts({ title: refusalTitle(op), description: errorText(error) });
		});
	};
	const notices = changes.size === 0 ? served : served.flatMap(notice => (changes.get(notice.id) === "clear" ? [] : changes.get(notice.id) === "read" && !notice.read ? [{ ...notice, read: true }] : [notice]));
	const [filter, setFilter] = useNoticesFilter();
	const [display, setDisplay] = useNoticesDisplay();
	const [query, setQuery] = useState("");
	const listRef = useRef<HTMLDivElement>(null);
	const now = Date.now();
	const listed = notices.map(notice => listNotice(notice, now));
	const unreadCount = listed.filter(({ notice }) => !notice.read).length;
	const shown = listed.filter(item => keepsNotice(item, filter, query, now));
	const shownUnread = shown.filter(({ notice }) => !notice.read);
	const clearShown = (): void => {
		const ids = shown.map(({ notice }) => notice.id);
		change(ids, "clear");
		offerUndo(CLEAR_ALL_UNDO, `Cleared ${ids.length === 1 ? "1 notification" : `${ids.length} notifications`}`, () => change(ids, "restore"));
	};
	const set = (change: Partial<typeof filter>): void => setFilter({ ...filter, ...change });
	const fields = [
		setField({ id: "source", label: "Source", icon: IconLayersTwo, control: "notices.filter.source", noun: "sources", options: sourceOptions(listed, filter.view), checked: filter.sources, onChecked: sources => set({ sources }) }),
		dayField({ id: "received", label: "Received", icon: IconCalendarClock4, control: "notices.filter.received", value: filter.received, onValue: received => set({ received }) }),
	];
	const search = query.trim();
	const filtering = filters(filter);
	const empty = () => {
		if (search || filtering) {
			return (
				<NothingMatches
					noneMatch="No notifications match"
					search={search}
					filtering={filtering}
					control="notices.filter.clear"
					onClearSearch={() => setQuery("")}
					onClearFilters={() => setFilter(withoutFilters(filter))}
					focusTarget={listRef}
				/>
			);
		}
		return (
			<div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
				<IconBell className="size-5 text-muted-foreground" />
				<p className="text-sm font-medium">You're all caught up</p>
				<p className="max-w-sm text-xs text-muted-foreground">Pull requests that wait on you, Slack messages for you, providers that stop serving, and updates land here.</p>
			</div>
		);
	};
	return (
		<PageFrame
			title="Notifications"
			meta={unreadCount === 0 ? "All read" : `${unreadCount} unread`}
			actions={
				<>
					<span {...activityControl("notices.search")}>
						<SearchField label="Search notifications" placeholder="Search" query={query} onQuery={setQuery} className="w-36 handheld:w-[min(9rem,calc(100vw-15.5rem))]" />
					</span>
					<Button {...activityControl("notices.read-all")} variant="ghost" size="compact" leadingIcon={IconDoubleCheckmark1} disabled={!connected || shownUnread.length === 0} onClick={() => change(shownUnread.map(({ notice }) => notice.id), "read")}>
						<span className="handheld:hidden">Mark all as read</span>
						<span className="hidden handheld:inline">Read all</span>
					</Button>
					<Button
						{...activityControl("notices.clear-all")}
						variant="ghost"
						size="compact"
						leadingIcon={IconCrossMedium}
						disabled={!connected || shown.length === 0}
						onClick={clearShown}
					>
						Clear all
					</Button>
				</>
			}
		>
			<div className="mx-auto flex w-full max-w-3xl flex-col px-4 pb-8">
				<ListFilterBar
					tabs={<ViewTabs views={NOTICE_VIEWS} labelOf={view => VIEW_LABELS[view]} picked={filter.view} control="notices.view" onPick={view => set({ view })} />}
					fields={fields}
					filtering={filtering}
					controls={{ filter: "notices.filter", clear: "notices.filter.clear" }}
					onClearAll={() => setFilter(withoutFilters(filter))}
					display={
						<DisplayButton label="Display" control="notices.display" active={display.grouping !== DEFAULT_DISPLAY.grouping}>
							<GroupingSubmenu groupings={GROUPINGS} labels={GROUPING_LABELS} value={display.grouping} control="notices.display.grouping" onValue={grouping => setDisplay({ ...display, grouping })} />
						</DisplayButton>
					}
					className="sticky top-0 z-10 bg-background py-2"
				/>
				<div ref={listRef} tabIndex={-1} className="outline-none focus-visible:ring-2 focus-visible:ring-ring">
					{shown.length === 0
						? empty()
						: groupedNotices(display.grouping, shown).map(({ key, heading, items }) => (
								<section key={key} aria-label={heading?.title ?? "Notifications"}>
									{heading !== null && <h3 className="px-3 pt-3 pb-1 text-[11px] font-medium text-muted-foreground">{heading.title}</h3>}
									<ul className="flex flex-col">
										{items.map(({ notice }) => (
											<NoticeRow key={notice.id} notice={notice} send={send} onChange={change} />
										))}
									</ul>
								</section>
							))}
				</div>
			</div>
		</PageFrame>
	);
}
