import { type ReactNode, useMemo } from "react";
import type { PastSession } from "../../src/shared/sessions";
import { Button } from "@/components/ui/button";
import { MessageScrollerProvider } from "@/components/ui/message-scroller";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { StartOf } from "../starts";
import type { ForkPoint } from "../transcript-view";
import { pastLabel, pastStatus } from "../labels";
import { endedAdvice, LinkSessionContext } from "../local-pages";
import { movableToPast } from "../sessions";
import { usePhoneWidth } from "../use-phone-width";
import { useDashboardActions } from "./dashboard-context";
import { Header } from "./page-header";
import { SessionLinks } from "./session-links";
import { SessionTitle } from "./session-title";
import { Trajectory } from "./trajectory";
import { NOTICE_TONE, Transcript, type TranscriptThreads } from "./transcript";

interface PastConversationProps {
	sessionId: string;
	/** The listed row, or `null` when the session is no longer listed. */
	session: PastSession | null;
	fork: StartOf<"fork"> | null;
	onFork: (itemId: string, point: ForkPoint, draft?: string) => void;
	/** Its replies' threads. */
	threads?: TranscriptThreads;
	resume: StartOf<"resume"> | null;
	onResume: () => void;
	/** Header controls the page adds, such as closing a split pane. */
	actions?: ReactNode;
	/** A control the page puts right after the title, such as the session's ⋯ menu. */
	titleAction?: ReactNode;
	/** Show its turns in place of its transcript. */
	trajectory: boolean;
	/** Draw the session's header, with its title and Resume; the details sidebar draws none. */
	header: boolean;
}

export function PastConversation({ sessionId, session, fork, onFork, threads, resume, onResume, actions, titleAction, trajectory, header }: PastConversationProps) {
	const view = useMemo(() => ({ kind: "past" as const, sessionId }), [sessionId]);
	const title = session ? pastLabel(session) : "Past session";
	const resuming = resume?.phase === "starting" && resume.op.sessionId === sessionId;
	const failed = resume?.phase === "failed" && resume.op.sessionId === sessionId ? resume.error : null;
	const foreign = session !== null && session.source !== "omp";
	const linkSession = useMemo(() => ({ advice: endedAdvice(session !== null && !foreign) }), [session === null, foreign]);
	const { send } = useDashboardActions();
	const phone = usePhoneWidth();
	// On a phone the title needs the room, and Resume already says a session that ended normally is read-only.
	const plain = session !== null && !foreign && !session.ended;
	/** Resume, in the header, or on a phone at the page's foot, where a live session has its message box, so the title keeps the header. */
	const resumeButton = (size: "compact" | "default", className: string) =>
		session &&
		!foreign && (
			<Tooltip content="Start omp on this session's file from this dashboard, as omp --resume does, and continue it here.">
				<Button size={size} className={className} onClick={onResume} disabled={resume?.phase === "starting"} aria-busy={resuming || undefined}>
					{resuming ? "Resuming…" : "Resume"}
				</Button>
			</Tooltip>
		);
	return (
		<MessageScrollerProvider autoScroll>
			<div className="flex h-full min-h-0 flex-1 flex-col">
				{header && (
					<Header
						title={session && !foreign ? <SessionTitle sessionId={sessionId} title={title} /> : title}
						trailing={titleAction}
						status={phone && plain ? undefined : pastStatus(session)}
						alert={false}
					>
						<SessionLinks view={view} sessionId={sessionId} facts={session} />
						{resumeButton("compact", "handheld:hidden")}
						{session && movableToPast(session) && (
							<Button size="compact" variant="outline" onClick={() => send({ t: "move-to-past", sessionId })}>
								Move to past
							</Button>
						)}
						{actions}
					</Header>
				)}
				{failed && (
					<p role="alert" className={cn("border-b border-border px-6 py-2 text-xs", NOTICE_TONE.error)}>
						{failed}
					</p>
				)}
				{trajectory && !foreign ? (
					<Trajectory view={view} />
				) : (
					<LinkSessionContext.Provider value={linkSession}>
						<Transcript view={view} working={false} fork={foreign ? null : fork} onFork={foreign ? undefined : onFork} threads={foreign ? undefined : threads} />
					</LinkSessionContext.Provider>
				)}
				{header && session && !foreign && <div className="hidden shrink-0 border-t border-border px-3 py-2 handheld:block">{resumeButton("default", "w-full")}</div>}
			</div>
		</MessageScrollerProvider>
	);
}

