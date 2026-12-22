import { IconCrossMedium, IconDirection1, IconExpand, IconMinimize, IconSquareBehindSquare1 } from "central-icons";
import { memo, type ReactNode, useCallback, useMemo, useRef, useState } from "react";
import type { PastSession, RosterHost, View } from "../../src/shared/sessions";
import type { Workspace } from "../../src/shared/workspaces";
import { Button } from "@/components/ui/button";
import { MenuItem } from "@/components/ui/menu";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { activityControl } from "../activity";
import type { ModelList } from "../reads";
import { hashForView } from "../routing";
import { shortcutLabels, useShortcuts } from "../shortcuts";
import type { ForkPoint } from "../transcript-view";
import { type ReplyThreads, threadsByReply } from "../threads";
import { Conversation } from "./conversation";
import { useDashboardActions, useDashboardStatus } from "./dashboard-context";
import { FileBaseContext } from "./file-link";
import type { FileBase } from "../file-paths";
import { MoreActionsMenu } from "./more-actions-menu";
import { PastConversation } from "./past-conversation";
import { RenderBoundary } from "./render-boundary";
import { SidebarToggle } from "./sidebar-panel";
import { PaneFocused } from "./find-bar";
import { toasts } from "./toaster";

interface PaneProps {
	view: View;
	index: number;
	count: number;
	focused: boolean;
	maximized: boolean;
	/** The pane in the grid's top right corner, which ends its header with the right sidebar's toggle. */
	topRight: boolean;
	/** The right sidebar shows the focused session's details, so the top right pane carries its toggle. */
	hasDetails: boolean;
	host: RosterHost | null;
	lastHost: RosterHost | null;
	session: PastSession | null;
	models: ModelList;
	/** The workspaces, which the composer's directory picker offers. */
	workspaces: Workspace[];
	onLayout: (index: number, kind: "max" | "close") => void;
	toggleRight: () => void;
	rightOpen: boolean;
}

/** A pane's cell in the 2x2 grid; the third of three spans the bottom row. */
const paneArea = (index: number, count: number): string =>
	count === 3 && index === 2 ? "2 / 1 / 3 / 3" : `${Math.floor(index / 2) + 1} / ${(index % 2) + 1}`;

interface ViewConversationProps {
	view: View;
	focused: boolean;
	host: RosterHost | null;
	lastHost: RosterHost | null;
	session: PastSession | null;
	models: ModelList;
	/** The workspaces, which the composer's directory picker offers. */
	workspaces: Workspace[];
	/** Header controls after the conversation's own, such as a split pane's maximize and close. */
	actions?: ReactNode;
	/** Draw the conversation's own header, with a past session's Resume; the details sidebar draws none. */
	header: boolean;
	/** The composer's placeholder while the session waits on a message. */
	placeholder?: string;
}

/**
 * A view's conversation, live or past, with its header's ⋯ menu, which copies the session's ID and switches the
 * trajectory, and what its transcript reads from around it. It reads none of its view's data, which `Conversation` and
 * `Transcript` read by field, so a streamed token never asks it to render.
 */
export const ViewConversation = memo(function ViewConversation({ view, focused, host, lastHost, session, models, workspaces, actions, header, placeholder }: ViewConversationProps) {
	const { send, start, end, open } = useDashboardActions();
	const { starts: { fork, resume, thread }, threads: allThreads } = useDashboardStatus();
	const onFork = useCallback((itemId: string, point: ForkPoint, draft?: string) => start({ kind: "fork", view, itemId, point, draft }), [start, view]);
	// A subagent's transcript is not a session of its own, so no thread starts on its replies.
	const sessionId = view.kind === "past" ? view.sessionId : view.agentId === null ? (host ?? lastHost)?.sessionId ?? null : null;
	const byReplyRef = useRef<ReadonlyMap<string, ReplyThreads>>(new Map());
	const byReply = useMemo(() => (byReplyRef.current = threadsByReply(allThreads, sessionId, byReplyRef.current)), [allThreads, sessionId]);
	const onThread = useCallback((itemId: string, entryId: string) => start({ kind: "thread", view, itemId, entryId }), [start, view]);
	const onOpenThread = useCallback((target: View) => open(target, "beside"), [open]);
	const threads = useMemo(
		() => (sessionId === null ? undefined : { start: thread, onStart: onThread, byReply, onOpen: onOpenThread }),
		[sessionId, thread, onThread, byReply, onOpenThread],
	);
	const onResume = useCallback(() => view.kind === "past" && start({ kind: "resume", sessionId: view.sessionId }), [start, view]);
	// Kept by view, so a pane that switches to another session shows its transcript.
	const [trajectoryOf, setTrajectoryOf] = useState<string | null>(null);
	const trajectory = trajectoryOf === hashForView(view);
	// A foreign session has no trajectory.
	const hasTrajectory = view.kind !== "past" || session === null || session.source === "omp";
	const toggleTrajectory = (): void => setTrajectoryOf(trajectory ? null : hashForView(view));
	useShortcuts({
		trajectory: () => {
			if (!focused || !header || !hasTrajectory) return false;
			toggleTrajectory();
		},
	});

	const titleAction = (
		<MoreActionsMenu name="this session">
			{hasTrajectory && (
				<MenuItem {...activityControl("trajectory.toggle")} onClick={toggleTrajectory}>
					<IconDirection1 />
					{trajectory ? "Show the transcript" : "Show the trajectory"}
				</MenuItem>
			)}
			{sessionId !== null && (
				<MenuItem
					onClick={() => {
						void navigator.clipboard.writeText(sessionId).then(() => toasts({ title: "Copied the session ID", description: sessionId }));
					}}
				>
					<IconSquareBehindSquare1 />
					Copy session ID
				</MenuItem>
			)}
		</MoreActionsMenu>
	);
	const content = view.kind === "past" ? (
		<PastConversation
			sessionId={view.sessionId}
			session={session}
			fork={fork}
			onFork={onFork}
			threads={threads}
			resume={resume}
			onResume={onResume}
			actions={actions}
			titleAction={titleAction}
			trajectory={trajectory}
			header={header}
		/>
	) : (
		<Conversation
			view={view}
			host={host}
			lastHost={lastHost}
			fork={fork}
			onFork={onFork}
			threads={threads}
			models={models}
			send={send}
			onEnd={end}
			actions={actions}
			titleAction={titleAction}
			trajectory={trajectory}
			focused={focused}
			workspaces={workspaces}
			header={header}
			placeholder={placeholder}
		/>
	);

	const live = host ?? lastHost;
	const fileBase = useFileBase(view.kind === "past" ? session : live, view.kind === "past" ? undefined : live?.machine?.id);
	return (
		<PaneFocused.Provider value={focused}>
			<FileBaseContext.Provider value={fileBase}>
				<RenderBoundary resetKey={hashForView(view)} actions={actions}>
					{content}
				</RenderBoundary>
			</FileBaseContext.Provider>
		</PaneFocused.Provider>
	);
});

/** A pane's cell in the grid: its view's conversation, with the grid's controls in its header. */
export const Pane = memo(function Pane({
	view, index, count, focused, maximized, topRight, hasDetails, host, lastHost, session, models, workspaces, onLayout, toggleRight, rightOpen,
}: PaneProps) {
	const { focus } = useDashboardActions();
	const onMaximize = useCallback(() => onLayout(index, "max"), [index, onLayout]);
	const onClose = useCallback(() => onLayout(index, "close"), [index, onLayout]);
	const onFocus = useCallback(() => !focused && focus(index), [focus, focused, index]);
	const actions = (
		<>
			{count > 1 && (
				<>
					<Tooltip
						content={maximized ? "Restore split" : "Maximize pane"}
						shortcut={maximized ? [...shortcutLabels("maximizePane"), ...shortcutLabels("restore")] : shortcutLabels("maximizePane")}
						side="bottom"
					>
						<Button variant="ghost" size="icon-compact" aria-label={maximized ? "Restore split" : "Maximize pane"} onClick={onMaximize}>
							{maximized ? <IconMinimize /> : <IconExpand />}
						</Button>
					</Tooltip>
					<Tooltip content="Close pane" side="bottom">
						<Button variant="ghost" size="icon-compact" aria-label="Close pane" onClick={onClose}>
							<IconCrossMedium />
						</Button>
					</Tooltip>
				</>
			)}
			{topRight && hasDetails && <SidebarToggle side="right" open={rightOpen} onToggle={toggleRight} />}
		</>
	);

	return (
		<section
			tabIndex={-1}
			aria-label={`Pane ${index + 1} of ${count}${focused ? ", focused" : ""}`}
			data-pane={index}
			data-focused={focused || undefined}
			onPointerDownCapture={onFocus}
			onFocusCapture={onFocus}
			style={{ gridArea: maximized && focused ? "1 / 1 / -1 / -1" : paneArea(index, count) }}
			className={cn("relative flex min-h-0 min-w-0 flex-col bg-background outline-none", maximized && (focused ? "z-10" : "invisible"))}
		>
			<ViewConversation view={view} focused={focused} host={host} lastHost={lastHost} session={session} models={models} workspaces={workspaces} actions={actions} header />
		</section>
	);
});

/** Where the agent's relative paths start: the linked worktree it works in, else its directory, on the paired machine `machine` when one runs it; the server tries the session's other directories. */
function useFileBase(session: { sessionId: string; cwd: string; worktree: string | null } | null | undefined, machine: string | undefined): FileBase | null {
	const dir = session?.worktree ?? session?.cwd ?? null;
	const id = session?.sessionId ?? null;
	return useMemo(() => (dir === null ? null : { dir, session: id, ...(machine === undefined ? {} : { machine }) }), [dir, id, machine]);
}
