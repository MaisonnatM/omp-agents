/** `HostRow` and `PastRow`, a running or past session's row in the sidebar, with its status, age, and actions menu. */
import { IconCalendarClock, IconCircleCheck, IconCircleX, IconClock, IconFlag1, IconFolderDelete, IconImac, IconLayoutColumn, IconMoon, IconPause, IconShieldCheck, IconShip } from "central-icons";
import { Fragment, memo, type ReactElement, type ReactNode, useContext } from "react";
import type { ProjectPilot } from "../../src/shared/projects";
import { awaitsCi, type PastSession, type RosterHost, type View, type WatchedChecks } from "../../src/shared/sessions";
import { workspaceName } from "../../src/shared/workspaces";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger, MenuItem, MenuLinkItem, MenuSeparator, MenuShortcut, MenuSubmenu, MenuSubmenuContent, MenuSubmenuTrigger } from "@/components/ui/menu";
import { SidebarMenuItem } from "@/components/ui/sidebar";
import { Tooltip } from "@/components/ui/tooltip";
import { PrivateChip } from "./private-chip";
import type { IconComponent } from "@/lib/icon-context";
import { cn } from "@/lib/utils";
import { type RowStatus, rowStatusOf } from "../attention";
import type { PaletteAction } from "../command-palette";
import { age, hostLabel, modeOf, pastLabel, PRIVATE_NOTE, SOURCE_LABELS, SPLIT_CLICK } from "../labels";
import { useMinute } from "../use-minute";
import { sessionActions, type SessionEntry, type SessionRun } from "../session-actions";
import { isPrivateHost, type RowPlacement, workspaceCwd, workspaceOf } from "../sessions";
import { useRunningJobs } from "../jobs-store";
import { type InlineConfirm, useInlineConfirm } from "../use-inline-confirm";
import { Age } from "./age";
import { OpenProjectsContext, useDashboardActions, useDashboardStatus } from "./dashboard-context";
import { Spinner } from "./spinner";
import { StatusDot, statusLabel } from "./status-dot";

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

/** A session's one line on the Sessions page: its dot, label, and muted facts, then its badge and what ends it at the right. */
export function RowLine({ dot, lead, badge, label, facts, end }: RowLineProps) {
	return (
		<span className="flex min-w-0 flex-1 items-baseline gap-2">
			{/* A working session draws no dot but keeps its place, so the titles line up. */}
			{dot && <span className="relative flex min-w-1.5 shrink-0 items-center self-center">{dot}</span>}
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

/** A session's tooltip, wherever a row or card opens it: its `details`, then how to open it in a split. */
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

/** The hues a workspace's badge takes, by its name. */
const HUES = [165, 295, 245, 25, 75, 205, 340, 125];

/** A workspace's two letters on a tint its name picks, which tells workspaces apart at a glance. */
function WorkspaceBadge({ name }: { name: string }) {
	const words = name.split(/[-_\s]+/).filter(Boolean);
	const [first = "", second] = words;
	const tint = `oklch(0.62 0.13 ${HUES[[...name].reduce((sum, char) => (sum * 13 + char.charCodeAt(0)) % 997, 0) % HUES.length]})`;
	return (
		<span
			aria-hidden
			className="flex h-4 w-[18px] shrink-0 items-center justify-center rounded-[5px] text-[9px] leading-none font-medium"
			style={{ background: `color-mix(in oklab, ${tint} 16%, transparent)`, color: `color-mix(in oklab, ${tint} 60%, var(--foreground))` }}
		>
			{(second ? first.slice(0, 1) + second.slice(0, 1) : name.slice(0, 2)).toUpperCase()}
		</span>
	);
}

interface SessionButtonProps {
	view: View;
	label: string;
	/** The name of the workspace the session counts in. */
	workspace: string;
	/** The paired machine it runs on. */
	machine?: string;
	/** The tooltip's lines before the split hint: the status or last activity, then the directory. */
	details: string[];
	/** Why you would open the session now, on a line of its own. */
	why?: string | null;
	/** Three lines, the workspace's name on the first; otherwise the title leads and only the badge names the workspace. */
	card?: boolean;
	/** The title reads quieter, as for a session that works on its own. */
	quiet?: boolean;
	/** Small marks before what ends the row, such as its running jobs. */
	marks?: ReactNode;
	/** What ends the row's first line: its status or its age. */
	end: ReactNode;
	/** Shown right before the label, such as a Pilot's ship. */
	lead?: ReactNode;
	placement: RowPlacement;
}

/** A session's row in the roster, which opens it. */
function SessionButton({ view, label, workspace, machine, details, why, card = false, quiet = false, marks, end, lead, placement }: SessionButtonProps) {
	const { open } = useDashboardActions();
	const active = placement !== "hidden";
	const split = placement === "split";
	const title = (
		<>
			{lead}
			<span className={cn("min-w-0 flex-1 truncate text-[13px] pointer-coarse:text-[15px]", quiet && !active ? "text-muted-foreground" : card || active ? "text-foreground" : "text-foreground/80")}>{label}</span>
		</>
	);
	const tail = (
		<span className="flex shrink-0 items-center gap-1.5">
			{marks}
			{split && <IconLayoutColumn aria-hidden={false} aria-label="In a split" className="size-3 shrink-0 text-muted-foreground" />}
			{end}
		</span>
	);
	return (
		<RowTooltip details={[label, ...(why && !details.includes(why) ? [why] : []), ...details, ...(machine ? [`On ${machine}`] : [])]} split={split} side="right">
			<button
				type="button"
				aria-current={active || undefined}
				onClick={event => open(view, modeOf(event))}
				className={cn(
					"flex w-full flex-col justify-center rounded-lg px-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11",
					card ? "gap-0.5 py-2" : "py-1.5",
					active ? "bg-foreground/[0.07]" : "hover:bg-foreground/[0.04]",
				)}
			>
				<span className={cn("flex h-5 w-full items-center", card ? "gap-1.5" : "gap-2")}>
					<WorkspaceBadge name={workspace} />
					{card ? <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{machine ? `${workspace} · ${machine}` : workspace}</span> : <><span className="sr-only">{workspace}</span>{title}</>}
					{machine && !card && <IconImac aria-hidden={false} aria-label={`On ${machine}`} className="size-3 shrink-0 text-muted-foreground" />}
					{tail}
				</span>
				{card && <span className="flex h-5 w-full items-center gap-1.5">{title}</span>}
				{why && <span className={cn("block w-full truncate text-xs/5 text-muted-foreground", !card && "pl-[26px]")}>{why}</span>}
			</button>
		</RowTooltip>
	);
}

/** The Pilot mark before a row's title, or on a paired machine's project whose Pilot has no row: a ship, amber while the user paused it. */
export function PilotMark({ pilot }: { pilot: ProjectPilot }) {
	const label = pilot.paused ? "Pilot paused" : "Pilot";
	return <IconShip aria-hidden={false} aria-label={label} className={cn("size-3.5 shrink-0", pilot.paused ? "text-warning-foreground" : "text-muted-foreground")} />;
}

interface RowMenuProps {
	entry: SessionEntry;
	/** The session shows in a pane. */
	onScreen: boolean;
	/** The row's button. */
	children: ReactElement;
}

/**
 * The actions of a row's menu. It reads the dashboard's actions and start state, which the menu's content mounts only
 * while it is open, so a row that keeps its menu closed renders for neither.
 */
function RowMenuItems({ entry, onScreen }: Omit<RowMenuProps, "children">) {
	const { open, send, start, end, workspaceSettings } = useDashboardActions();
	const { starts: { resume }, ending } = useDashboardStatus();
	const confirm = useInlineConfirm(entry.kind === "live" ? `end:${entry.host.instanceId}` : "end");
	// A paired machine's directories and projects are its own, so its session offers neither this computer's workspace settings nor its projects.
	const remote = entry.kind === "live" && entry.host.machine !== null;
	const actions = sessionActions(entry, {
		onScreen,
		resuming: resume?.phase === "starting" ? resume.op.sessionId : null,
		ending: entry.kind === "live" && ending.has(entry.host.instanceId),
		open,
		resume: sessionId => start({ kind: "resume", sessionId }),
		moveToPast: sessionId => send({ t: "move-to-past", sessionId }),
		end,
		workspaceSettings: remote ? null : workspaceSettings(workspaceCwd(entry.kind === "live" ? entry.host : entry.session)),
	});
	return (
		<>
			{actions.map((group, index) => (
				<Fragment key={group[0].id}>
					{index > 0 && <MenuSeparator />}
					{group.map(action => (
						<ActionItem key={action.id} action={action} confirm={confirm} />
					))}
				</Fragment>
			))}
			{!remote && <ProjectItems sessionId={entry.kind === "live" ? entry.host.sessionId : entry.session.sessionId} />}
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
			<MenuSeparator />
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

/** A sidebar row whose {@link sessionActions} open on right-click. */
function RowMenu({ entry, onScreen, children }: RowMenuProps) {
	return (
		<ContextMenu>
			<ContextMenuTrigger render={<SidebarMenuItem />}>{children}</ContextMenuTrigger>
			<ContextMenuContent>
				<RowMenuItems entry={entry} onScreen={onScreen} />
			</ContextMenuContent>
		</ContextMenu>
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
	/** Where the session shows on screen. */
	placement: RowPlacement;
	/** The Pilot the row's session is, of an open project; omitted for any other row. */
	pilot?: ProjectPilot;
}

export const PastRow = memo(function PastRow({ session, placement, pilot }: RowProps<PastSession>) {
	return (
		<RowMenu entry={{ kind: "past", session }} onScreen={placement !== "hidden"}>
			<SessionButton
				view={{ kind: "past", sessionId: session.sessionId }}
				label={pastLabel(session)}
				workspace={workspaceName(workspaceOf(session).cwdDisplay)}
				details={[`Last active ${new Date(session.modifiedAt).toLocaleString()}`, session.cwdDisplay, ...(session.source === "omp" ? [] : [SOURCE_LABELS[session.source]])]}
				lead={pilot && <PilotMark pilot={pilot} />}
				marks={
					session.interrupted ? (
						<IconPause aria-hidden={false} aria-label="Interrupted" className="size-3 shrink-0 text-warning-foreground" />
					) : session.ended === "discard" ? (
						<IconMoon aria-hidden={false} aria-label="Discarded" className="size-3 shrink-0 text-muted-foreground" />
					) : undefined
				}
				end={<Age at={session.modifiedAt} compact className={ROW_END} />}
				placement={placement}
			/>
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
	const scheduledAt = status === "awaiting-scheduled" && host.scheduledCheck?.kind === "send" ? ` until ${host.scheduledCheck.calm ? "the computer is calm and plugged in" : new Date(host.scheduledCheck.at).toLocaleString()}` : "";
	const people = host.source === "terminal" ? ` · ${host.participants} participants` : "";
	const statusLine = `${statusLabel(status)}${workingFor}${scheduledAt}${people}`;
	const isPrivate = isPrivateHost(host);
	const view: View = { kind: "live", instanceId: host.instanceId, agentId: null };
	return {
		view,
		label: hostLabel(host),
		status,
		activity,
		when: turnStartedAt ?? host.startedAt,
		isPrivate,
		details: [`${statusLine[0]?.toUpperCase() ?? ""}${statusLine.slice(1)}`, ...(activity ? [activity] : []), host.cwdDisplay, ...(isPrivate ? [PRIVATE_NOTE] : [])],
	};
}

/** Why you would open a live session now: its question, its step, its result, or what it waits on; `null` once you read it and nothing is pending. */
function whyOpen(host: RosterHost, status: RowStatus): string | null {
	switch (status) {
		case "needs-input": {
			const request = host.requests[0];
			if (!request) return "Waits for your input";
			return request.kind === "ask" ? (request.questions[0]?.question ?? request.title) : request.title;
		}
		case "unread":
			return host.unread?.reply ?? null;
		case "working":
			return host.activity;
		case "awaiting-subagents": {
			const running = host.agents.filter(agent => agent.status === "running" && !agent.evalRun).length;
			return `${running} ${running === 1 ? "subagent" : "subagents"} still running`;
		}
		case "awaiting-scheduled": {
			const check = host.scheduledCheck;
			if (check?.kind === "pull-request") return `Checks on ${check.prs.map(({ pr }) => `PR ${pr.number}`).join(", ")}`;
			if (check?.kind === "send") return check.calm ? "Resumes once the computer is calm" : `Resumes ${new Date(check.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`;
			return "Scheduled check";
		}
		case "read":
		case "unknown":
			return null;
		default: {
			const unhandled: never = status;
			return unhandled;
		}
	}
}

/** What ends a live row's first line: a word when the session waits on you, a clock while it waits on something else, a spinner while it ends, else its time. */
function RowStatusEnd({ host, status, when }: { host: RosterHost; status: RowStatus; when: number }) {
	const ending = useDashboardStatus().ending.has(host.instanceId);
	if (ending) return <span role="img" aria-label="Ending session" aria-busy className="flex shrink-0"><Spinner className="size-3" /></span>;
	const word = (Icon: IconComponent, text: string, color: string) => (
		<span className={cn("flex shrink-0 items-center gap-1 text-xs", color)}>
			<Icon aria-hidden className="size-3.5" />
			{text}
		</span>
	);
	switch (status) {
		case "needs-input":
			return word(IconShieldCheck, "Question", "text-warning-foreground");
		case "unread":
			return word(IconCircleCheck, "Done", "text-success-foreground");
		case "awaiting-subagents":
		case "awaiting-scheduled": {
			// The watched checks' own clock and count already sit there.
			if (status === "awaiting-scheduled" && host.scheduledCheck?.kind === "pull-request") return null;
			const Icon = host.scheduledCheck?.kind === "send" ? IconCalendarClock : IconClock;
			return <Icon aria-hidden={false} aria-label={statusLabel(status)} className="size-3.5 shrink-0 text-muted-foreground" />;
		}
		case "working":
		case "read":
		case "unknown":
			return <Age at={when} compact className={ROW_END} />;
		default: {
			const unhandled: never = status;
			return unhandled;
		}
	}
}

/** A live session's row, this computer's or a paired machine's: a three-line card when `card`, else its title, with why you would open it now. */
export const HostRow = memo(function HostRow({ session: host, placement, pilot, card }: RowProps<RosterHost> & { card: boolean }) {
	const { view, label, status, when, isPrivate, details } = useHostFacts(host);
	const offline = host.machine ? host.machine.lastSeenAt !== null && "Offline" : host.source === "terminal" && !host.relayConnected && "Relay offline";
	return (
		<RowMenu entry={{ kind: "live", host }} onScreen={placement !== "hidden"}>
			<SessionButton
				view={view}
				label={label}
				workspace={workspaceName(workspaceOf(host).cwdDisplay)}
				machine={host.machine?.name}
				details={details}
				why={whyOpen(host, status)}
				card={card}
				quiet={status === "working"}
				lead={pilot && <PilotMark pilot={pilot} />}
				marks={
					<>
						{offline && <span className="text-xs text-muted-foreground">{offline}</span>}
						<RunningJobs instanceId={host.instanceId} />
						{awaitsCi(host) && host.scheduledCheck?.kind === "pull-request" && <WatchedChecksCount prs={host.scheduledCheck.prs} />}
						{isPrivate && <PrivateChip />}
					</>
				}
				end={<RowStatusEnd host={host} status={status} when={when} />}
				placement={placement}
			/>
		</RowMenu>
	);
});
