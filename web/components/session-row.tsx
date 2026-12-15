/** `HostRow` and `PastRow`, a running or past session's row in the sidebar, with its status and actions menu; its tooltip tells its age. */
import { IconCalendarClock, IconCircleX, IconClock, IconDotGrid1x3Horizontal, IconFlag1, IconFolderDelete, IconLayoutColumn, IconShip } from "central-icons";
import { memo, type ReactElement, type ReactNode, type RefObject, useContext, useEffect, useRef, useState } from "react";
import { errorText } from "../../src/json";
import type { ProjectPilot } from "../../src/shared/projects";
import { awaitsCi, type PastSession, type RosterHost, type View, type WatchedChecks } from "../../src/shared/sessions";
import { GENERAL_DISPLAY, type Workspace, workspaceName } from "../../src/shared/workspaces";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger, MenuItem, MenuLinkItem, MenuSeparator, MenuShortcut, MenuSubmenu, MenuSubmenuContent, MenuSubmenuTrigger } from "@/components/ui/menu";
import { SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { SharedTooltipTrigger, Tooltip } from "@/components/ui/tooltip";
import { PrivateChip } from "./private-chip";
import { cn } from "@/lib/utils";
import { type RowStatus, rowStatusOf } from "../attention";
import type { PaletteAction } from "../command-palette";
import { age, hostLabel, modeOf, PRIVATE_NOTE, SOURCE_LABELS, SPLIT_CLICK } from "../labels";
import { useMinute } from "../use-minute";
import type { OpenMode } from "../routing";
import { sessionActions, type SessionEntry, type SessionRun } from "../session-actions";
import { isPrivateHost, type RowPlacement, workspaceCwd, workspaceOf } from "../sessions";
import { useRunningJobs } from "../jobs-store";
import { type InlineConfirm, useInlineConfirm } from "../use-inline-confirm";
import { OpenProjectsContext, useDashboardActions, useDashboardStatus } from "./dashboard-context";
import { Spinner } from "./spinner";
import { StatusDot, statusLabel } from "./status-dot";
import { TitleField, usePendingRename } from "./session-title";
import { toasts } from "./toaster";

/** What a session row reads before it has a title, as ChatGPT's do; the badge names where it ran. */
const UNTITLED = "New conversation";

/** The muted facts after a session's name: the parts that apply. */
function sessionFacts(parts: (string | false)[]): { text: string } | null {
	const text = parts.filter(part => part !== false).join(" · ");
	return text ? { text } : null;
}

interface SessionButtonProps {
	view: View;
	label: string;
	badge: ReactNode;
	facts: { text: string } | null;
	/** The Workspace's name, the tooltip's second line after the full title; `null` where the row names none. */
	workspace: string | null;
	/** The tooltip's last line: when the session was last active, or its status and when it started. */
	when: string;
	dot?: ReactNode;
	/** Shown right before the label, such as a Pilot's ship. */
	lead?: ReactNode;
	placement: RowPlacement;
	/** Opens the row's session; `null` for a row that opens nothing here, such as a paired machine's session, which then shows no split hint. */
	onOpen: ((view: View, mode: OpenMode) => void) | null;
}

interface RowLineProps {
	dot?: ReactNode;
	lead?: ReactNode;
	badge?: ReactNode;
	label: string;
	facts: { text: string } | null;
	/** Pinned to the row's right end with {@link ROW_END}, such as its age. */
	end: ReactNode;
}

/** The look of what ends a session row: muted, small, and pushed right. */
export const ROW_END = "ml-auto shrink-0 text-xs tabular-nums text-muted-foreground";

/** A sidebar session row's one line: its dot, label, and muted facts, then its badge and what ends it at the right. Scheduled sends share it. */
export function RowLine({ dot, lead, badge, label, facts, end }: RowLineProps) {
	return (
		<span className="flex min-w-0 flex-1 items-baseline gap-2">
			{/* `contents` makes the dot itself the flex item, so a running session's `sr-only` label takes no gap. */}
			{dot && <span className="contents *:self-center">{dot}</span>}
			{lead && <span className="contents *:self-center">{lead}</span>}
			<span className="truncate text-foreground">{label}</span>
			{facts && <span className="shrink-0 text-xs text-muted-foreground">{facts.text}</span>}
			<span className="ml-auto flex shrink-0 items-baseline gap-2">
				{badge && <span className="flex shrink-0 items-baseline">{badge}</span>}
				{end}
			</span>
		</span>
	);
}

interface RowTooltipProps {
	/** The lines before the split hint: the status or last activity, then the directory. */
	details: string[];
	/** The session shows in a split, which the hint says instead of how to open it in one; `null` for a row that opens nothing, which gets no hint. */
	split: boolean | null;
	side?: "right" | "bottom";
	children: ReactElement;
}

/** How long the pointer rests on a sidebar row before the rows' tooltip opens, in ms: longer than the default, so running a pointer down the list opens none. */
export const ROW_TOOLTIP_DELAY = 1000;

/** A session card's tooltip: its `details`, then how to open it in a split. */
export function RowTooltip({ details, split, side, children }: RowTooltipProps) {
	return (
		<Tooltip
			content={
				<span className="flex flex-col gap-1">
					{[...details, ...(split === null ? [] : [split ? "In a split" : `${SPLIT_CLICK} to open in a split`])].map((line, index) => (
						<span key={index}>{line}</span>
					))}
				</span>
			}
			side={side}
		>
			{children}
		</Tooltip>
	);
}

function SessionButton({ view, label, when, badge, facts, workspace, dot, lead, placement, onOpen }: SessionButtonProps) {
	const split = placement === "split";
	// The row shows no age, as ChatGPT's do, so its title gets the room; the roster's one tooltip, shared by every row so it
	// moves from row to row in place, says the title, the Workspace, and when.
	const end = split ? <IconLayoutColumn aria-hidden={false} aria-label="In a split" className="size-3 shrink-0 translate-y-0.5 text-muted-foreground/50" /> : null;
	const lines = [label, ...(workspace === null ? [] : [workspace]), when];
	return (
		<SharedTooltipTrigger
			content={
				<span className="flex flex-col gap-1">
					{lines.map((line, index) => (
						<span key={index}>{line}</span>
					))}
				</span>
			}
		>
			<SidebarMenuButton isActive={placement !== "hidden"} size="short" className={cn(!onOpen && "cursor-default")} onClick={onOpen ? event => onOpen(view, modeOf(event)) : undefined}>
				<RowLine dot={dot} lead={lead} badge={badge} label={label} facts={facts} end={end} />
			</SidebarMenuButton>
		</SharedTooltipTrigger>
	);
}

/** The marks before a row's age, side by side. */
function RowBadges({ children }: { children: ReactNode }) {
	return <span className="flex items-baseline gap-1.5">{children}</span>;
}

/** The Pilot mark before a row's title: a ship, amber while the user paused it. */
function PilotMark({ pilot }: { pilot: ProjectPilot }) {
	const label = pilot.paused ? "Pilot paused" : "Pilot";
	return <IconShip aria-hidden={false} aria-label={label} className={cn("size-3.5 shrink-0", pilot.paused ? "text-warning-foreground" : "text-muted-foreground")} />;
}

/**
 * The badge before a row's age: under all workspaces, the workspace it counts in; in the General workspace, the
 * directory it ran in, such as `~/code`, `~/tmp`, or `~`.
 */
function rowBadge(row: { cwd: string; cwdDisplay: string; workspace: Workspace | null }, showWorkspace: boolean): ReactNode {
	const workspace = workspaceOf(row);
	const text = showWorkspace ? workspaceName(workspace.cwdDisplay) : workspace.cwdDisplay === GENERAL_DISPLAY ? row.cwdDisplay : null;
	// Under all workspaces the name takes one fixed column, so every title gets the same width.
	if (showWorkspace) return <span className="w-20 shrink-0 self-center truncate text-right text-[11px] text-muted-foreground">{text}</span>;
	return text === null ? null : <span className="shrink-0 self-center whitespace-nowrap text-[11px] text-muted-foreground">{text}</span>;
}

interface RowMenuProps {
	entry: SessionEntry;
	/** The session shows in a pane. */
	onScreen: boolean;
	pinned: boolean;
	onTogglePin: (sessionId: string) => void;
	/** What the row reads, which Rename starts its field from. */
	label: string;
	/** The row's `SidebarMenuButton`, reading `label`, the new title while a rename waits on the server. */
	children: (label: string) => ReactElement;
}

/**
 * The actions of a row's menu, in ChatGPT's order: Open, then Rename, Pin, Mark as unread, the project items, and the
 * rarer actions under More, then Archive and Delete. It reads the dashboard's actions and start state, which the menu's
 * content mounts only while it is open, so a row that keeps its menu closed renders for neither.
 */
function RowMenuItems({ entry, onScreen, pinned, onTogglePin, onRename }: Pick<RowMenuProps, "entry" | "onScreen" | "pinned" | "onTogglePin"> & { onRename: () => void }) {
	const { open, end, changeArchived, workspaceSettings, send, request } = useDashboardActions();
	const { ending, archived } = useDashboardStatus();
	const sessionId = entry.kind === "live" ? entry.host.sessionId : entry.session.sessionId;
	const confirm = useInlineConfirm(`row:${sessionId}`);
	const actions = sessionActions(entry, {
		onScreen,
		pinned,
		archived: archived.has(sessionId),
		ending: entry.kind === "live" && ending.has(entry.host.instanceId),
		open,
		rename: onRename,
		togglePin: onTogglePin,
		markUnread: instanceId => send({ t: "mark-unread", instanceId }),
		changeArchived,
		end,
		deleteSession: id =>
			void request({ t: "delete-session", sessionId: id }).catch((error: unknown) => toasts({ title: "Could not delete the conversation", description: errorText(error) })),
		workspaceSettings: workspaceSettings(workspaceCwd(entry.kind === "live" ? entry.host : entry.session)),
	});
	const items = (group: readonly PaletteAction<SessionRun>[]) => group.map(action => <ActionItem key={action.id} action={action} confirm={confirm} />);
	return (
		<>
			{items(actions.opening)}
			<MenuSeparator />
			{items(actions.organizing)}
			<ProjectItems sessionId={sessionId} />
			<MenuSubmenu>
				<MenuSubmenuTrigger>
					<IconDotGrid1x3Horizontal />
					More
				</MenuSubmenuTrigger>
				<MenuSubmenuContent>{items(actions.more)}</MenuSubmenuContent>
			</MenuSubmenu>
			<MenuSeparator />
			{items(actions.ending)}
		</>
	);
}

/** Move to project, a submenu of the open projects the session is not in, and Remove from project while it is in one; nothing while Projects is off or no project is open. */
function ProjectItems({ sessionId }: { sessionId: string }) {
	const projects = useContext(OpenProjectsContext);
	const { changeModule } = useDashboardActions();
	const { connected } = useDashboardStatus();
	if (projects.length === 0) return null;
	const current = projects.find(project => project.sessionIds.includes(sessionId));
	const others = projects.filter(project => project !== current);
	return (
		<>
			{others.length > 0 && (
				<MenuSubmenu>
					<MenuSubmenuTrigger disabled={!connected}>
						<IconFlag1 />
						Move to project
					</MenuSubmenuTrigger>
					<MenuSubmenuContent>
						{others.map(project => (
							<MenuItem key={project.id} onClick={() => changeModule("projects", { op: "join", projectId: project.id, sessionId })}>
								<IconFlag1 />
								<span className="truncate">{project.name}</span>
							</MenuItem>
						))}
					</MenuSubmenuContent>
				</MenuSubmenu>
			)}
			{current && (
				<MenuItem disabled={!connected} onClick={() => changeModule("projects", { op: "leave", sessionId })}>
					<IconFolderDelete />
					Remove from project
				</MenuItem>
			)}
		</>
	);
}

/**
 * A sidebar row whose {@link sessionActions} open on right-click. Rename turns its label into a field, which the menu
 * hands the focus to as it closes.
 */
function RowMenu({ entry, onScreen, pinned, onTogglePin, label, children }: RowMenuProps) {
	const [renaming, setRenaming] = useState(false);
	const field = useRef<HTMLInputElement>(null);
	const sessionId = entry.kind === "live" ? entry.host.sessionId : entry.session.sessionId;
	return (
		<ContextMenu>
			<ContextMenuTrigger render={<SidebarMenuItem />}>
				{renaming ? (
					<RowRename sessionId={sessionId} label={label} field={field} onDone={() => setRenaming(false)}>
						{children}
					</RowRename>
				) : (
					children(label)
				)}
			</ContextMenuTrigger>
			<ContextMenuContent finalFocus={() => field.current ?? undefined}>
				<RowMenuItems entry={entry} onScreen={onScreen} pinned={pinned} onTogglePin={onTogglePin} onRename={() => setRenaming(true)} />
			</ContextMenuContent>
		</ContextMenu>
	);
}

interface RowRenameProps {
	sessionId: string;
	label: string;
	field: RefObject<HTMLInputElement | null>;
	/** The rename settled: the field closed and the server's title, or the old one, shows. */
	onDone: () => void;
	children: (label: string) => ReactElement;
}

/** A row being renamed: its field, where Enter or leaving it saves and Escape cancels, then the row reading the new title until the server's word comes back. */
function RowRename({ sessionId, label, field, onDone, children }: RowRenameProps) {
	const { shown, pending, rename } = usePendingRename(sessionId, label);
	const [editing, setEditing] = useState(true);
	useEffect(() => {
		if (!editing && !pending) onDone();
	}, [editing, pending, onDone]);
	if (!editing) return children(shown);
	return (
		<div className="flex h-7 items-center *:flex-1">
			<TitleField title={label} onRename={rename} onClose={() => setEditing(false)} inputRef={field} className="h-7 w-full text-sm" />
		</div>
	);
}

/**
 * One session action as a menu item. Open in split names the click that also runs it from the row. An action with a
 * `confirm` arms on the first click, which keeps the menu open and shows `confirm`, and runs on the second.
 */
function ActionItem({ action, confirm }: { action: PaletteAction<SessionRun>; confirm: InlineConfirm }) {
	const { icon: Icon, title, run } = action;
	if (run.kind === "link") {
		return (
			<MenuLinkItem href={run.href} target={run.external ? "_blank" : undefined} rel={run.external ? "noreferrer" : undefined}>
				<Icon />
				{title}
			</MenuLinkItem>
		);
	}
	const armed = action.confirm !== undefined && confirm.isArmed(action.id);
	return (
		<MenuItem
			variant={action.tone}
			disabled={action.disabled}
			aria-busy={(action.id === "end" && action.disabled) || undefined}
			{...(action.confirm !== undefined ? { closeOnSelect: armed, ...confirm.props(action.id, run.fn) } : { onClick: run.fn })}
		>
			<Icon />
			{armed ? action.confirm : title}
			{action.id === "split" && <MenuShortcut>{SPLIT_CLICK}</MenuShortcut>}
		</MenuItem>
	);
}

/**
 * What a session row takes. Every prop keeps its identity while the row's session is unchanged, so a roster push or a
 * keystroke in the search field re-renders only the rows it touches.
 */
interface RowProps<T> {
	session: T;
	/** The row is listed under Pinned, so its menu offers Unpin. */
	pinned: boolean;
	/** Where the session shows on screen. */
	placement: RowPlacement;
	/** All workspaces are listed, so a row names its workspace where its label does not. */
	showWorkspace: boolean;
	/** Pin the session, or unpin it when it is pinned. */
	onTogglePin: (sessionId: string) => void;
	/** The Pilot the row's session is, of the project folder it sits in; omitted for any other row. */
	pilot?: ProjectPilot;
}

export const PastRow = memo(function PastRow({ session, pinned, placement, showWorkspace, onTogglePin, pilot }: RowProps<PastSession>) {
	const { open: onOpen } = useDashboardActions();
	const view: View = { sessionId: session.sessionId, agentId: null };
	const workspace = rowBadge(session, showWorkspace);
	return (
		<RowMenu entry={{ kind: "past", session }} onScreen={placement !== "hidden"} pinned={pinned} onTogglePin={onTogglePin} label={session.title ?? UNTITLED}>
			{label => (
			<SessionButton
				view={view}
				label={label}
				when={`Active ${age(session.modifiedAt)} ago`}
				lead={pilot && <PilotMark pilot={pilot} />}
				badge={workspace}
				facts={sessionFacts([session.source !== "omp" && SOURCE_LABELS[session.source]])}
				workspace={workspaceName(workspaceOf(session).cwdDisplay)}
				placement={placement}
				onOpen={onOpen}
			/>
			)}
		</RowMenu>
	);
});

/** How many background jobs the session runs, so a running job shows while its agent is idle; nothing while none runs. */
function RunningJobs({ instanceId }: { instanceId: string }) {
	const running = useRunningJobs(instanceId);
	if (running === 0) return null;
	const label = `${running} background ${running === 1 ? "job" : "jobs"} running`;
	return (
		<Tooltip content={label}>
			<span role="img" aria-label={label} className="flex h-4 items-center gap-[3px] rounded-full bg-foreground/10 pr-[5px] pl-1 text-2xs font-medium tabular-nums text-foreground">
				<span aria-hidden className="size-2 rounded-full border-[1.5px] border-foreground/25 border-t-foreground motion-safe:animate-spin" />
				{running}
			</span>
		</Tooltip>
	);
}

/** A running session's dot: a spinner while it ends, the clock of a scheduled send it waits on, else its {@link StatusDot}. */
export function HostStatus({ host, status }: { host: RosterHost; status: RowStatus }) {
	const ending = useDashboardStatus().ending.has(host.instanceId);
	if (ending) return <span role="img" aria-label="Ending session" aria-busy className="flex h-4 w-1.5 shrink-0 items-center justify-center"><Spinner className="size-3" /></span>;
	// A session waiting on a scheduled send is not done, so it shows the clock it waits on instead of the idle dot; one waiting on CI shows its pull requests under its row instead.
	if (status === "awaiting-scheduled" && host.scheduledCheck?.kind === "send") return <IconCalendarClock aria-hidden={false} aria-label={statusLabel(status)} className="size-3 shrink-0 text-muted-foreground" />;
	return <StatusDot status={status} />;
}

/** How many pull requests a session in Waiting on CI watches still wait on checks, and how many fail, beside its title. */
function WatchedChecksCount({ prs }: { prs: WatchedChecks[] }) {
	const waiting = prs.filter(watched => watched.checks === null || watched.checks === "pending").length;
	const failing = prs.filter(watched => watched.checks === "failing").length;
	if (waiting === 0 && failing === 0) return null;
	return (
		<span className="flex h-4 items-center gap-1.5 text-2xs leading-none font-medium tabular-nums">
			{waiting > 0 && (
				<span role="img" aria-label={`${waiting} waiting on checks`} className="flex items-center gap-0.5 text-warning-foreground">
					<IconClock aria-hidden className="size-3" />
					{waiting}
				</span>
			)}
			{failing > 0 && (
				<span role="img" aria-label={`${failing} failing checks`} className="flex items-center gap-0.5 text-destructive-foreground">
					<IconCircleX aria-hidden className="size-3" />
					{failing}
				</span>
			)}
		</span>
	);
}

/**
 * What a running session's row and Board card show of it: its view, label, status, what it does while it works, the
 * time its row counts from, and its tooltip's lines. The tooltip's count ticks each minute with the row's own age.
 */
export function useHostFacts(host: RosterHost) {
	const status = rowStatusOf(host);
	const working = status === "working";
	const activity = working ? host.activity : null;
	const turnStartedAt = working ? host.turnStartedAt : null;
	useMinute();
	const workingFor = turnStartedAt === null ? "" : ` for ${age(turnStartedAt, { compact: true })}`;
	const scheduledAt = status === "awaiting-scheduled" && host.scheduledCheck?.kind === "send" ? ` until ${new Date(host.scheduledCheck.at).toLocaleString()}` : "";
	const people = host.source === "terminal" ? ` · ${host.participants} participants` : "";
	const statusText = `${statusLabel(status)}${workingFor}${scheduledAt}${people}`;
	const statusLine = `${statusText[0]?.toUpperCase() ?? ""}${statusText.slice(1)}`;
	const isPrivate = isPrivateHost(host);
	const view: View = { sessionId: host.sessionId, agentId: null };
	return {
		view,
		label: hostLabel(host),
		status,
		activity,
		when: turnStartedAt ?? host.startedAt,
		isPrivate,
		statusLine,
		details: [statusLine, ...(activity ? [activity] : []), host.cwdDisplay, ...(isPrivate ? [PRIVATE_NOTE] : [])],
	};
}

/** A running session's row, with its status dot, and End session where the server controls it. */
export const HostRow = memo(function HostRow({ session: host, pinned, placement, showWorkspace, onTogglePin, pilot }: RowProps<RosterHost>) {
	const { open: onOpen } = useDashboardActions();
	const { view, status, isPrivate, statusLine } = useHostFacts(host);
	const workspace = rowBadge(host, showWorkspace);
	return (
		<RowMenu entry={{ kind: "live", host }} onScreen={placement !== "hidden"} pinned={pinned} onTogglePin={onTogglePin} label={host.sessionName ?? UNTITLED}>
			{label => (
				<SessionButton
					view={view}
					label={label}
					when={`${statusLine} · started ${age(host.startedAt)} ago`}
					lead={pilot && <PilotMark pilot={pilot} />}
					badge={
						<RowBadges>
							<RunningJobs instanceId={host.instanceId} />
							{awaitsCi(host) && host.scheduledCheck?.kind === "pull-request" && <WatchedChecksCount prs={host.scheduledCheck.prs} />}
							{isPrivate && <PrivateChip />}
							{workspace}
						</RowBadges>
					}
					facts={sessionFacts([host.source === "terminal" && !host.relayConnected && "relay offline"])}
					workspace={workspaceName(workspaceOf(host).cwdDisplay)}
					dot={<HostStatus host={host} status={status} />}
					placement={placement}
					onOpen={onOpen}
				/>
			)}
		</RowMenu>
	);
});

/** A paired machine's session: its dot, label, and age, opening its conversation, which this computer relays; no menu, since pinning and the rest are that machine's. */
export const RemoteHostRow = memo(function RemoteHostRow({ host, placement }: { host: RosterHost; placement: RowPlacement }) {
	const { open: onOpen } = useDashboardActions();
	const { view, label, status, statusLine } = useHostFacts(host);
	return (
		<SidebarMenuItem>
			<SessionButton view={view} label={label} when={`${statusLine} · started ${age(host.startedAt)} ago`} badge={null} facts={null} workspace={null} dot={<StatusDot status={status} />} placement={placement} onOpen={onOpen} />
		</SidebarMenuItem>
	);
});
