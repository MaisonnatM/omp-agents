import { IconArchive } from "central-icons";
import type { ReactNode } from "react";
import type { ControlPhase, PastSession, RowMachine, View } from "../../src/shared/sessions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { PrivateChip } from "./private-chip";
import { age, CONFIRM_PRIVATE_END, hostLabel, pastLabel, pastStatus, PRIVATE_NOTE } from "../labels";
import { isPrivateHost } from "../sessions";
import { useInlineConfirm } from "../use-inline-confirm";
import { useMinute } from "../use-minute";
import { useDashboardActions, useDashboardStatus } from "./dashboard-context";
import { Header } from "./page-header";
import { CRUMB_SEPARATOR, PARENT_CRUMB } from "./session-meta";
import { SessionTitle } from "./session-title";
import { SessionLinks } from "./session-links";
import type { Subject } from "./subject";
import { SessionGoalControl } from "./session-goal";

/** A running conversation shows no status: the header speaks up only while its connection is not live. A conversation no omp runs shows none either. */
const CONTROL_LABEL: Record<Exclude<ControlPhase["phase"], "live">, string> = {
	connecting: "Connecting…",
	reconnecting: "Reconnecting…",
	ended: "Disconnected",
};

interface ConversationHeaderProps {
	view: View;
	subject: Subject;
	/** The listed saved conversation, which names it while no omp runs it. */
	session: PastSession | null;
	/** End running session `instanceId`, as the roster's End session does. */
	onEnd: (instanceId: string) => void;
	/** Header controls the page adds, such as closing a split pane. */
	actions?: ReactNode;
	/** A control the page puts right after the title, such as the session's ⋯ menu. */
	titleAction?: ReactNode;
}

/**
 * A conversation's title, which a conversation omp can continue renames when clicked, or a subagent's trail, `title / subagent` with its agent type as a badge, whose title opens its session;
 * the connection status of a running one; its directory in Cursor;
 * and Archive, which shows it is archiving until the server answers, though the session may leave the roster before then.
 * A private session shows a lock, and its Archive, which deletes it, asks for a second click.
 */
export function ConversationHeader({ view, subject, session, onEnd, actions, titleAction }: ConversationHeaderProps) {
	const { host, shown, agent, phase, live, asleep } = subject;
	const { open, request, editGoal } = useDashboardActions();
	const ending = useDashboardStatus().ending.has(shown?.instanceId ?? "");
	const machine = shown?.machine ?? null;
	const foreign = asleep && session !== null && session.source !== "omp";
	const status = ending
		? "Archiving…"
		: foreign
			? pastStatus(session)
			: asleep || phase.phase === "live" || machine?.lastSeenAt
				? undefined
				: phase.phase === "connecting"
					? CONTROL_LABEL.connecting
					: `${CONTROL_LABEL[phase.phase]} · ${phase.reason}`;
	// A paired machine's session archives on that machine's own dashboard, as in the Inbox.
	const endable = machine ? null : live && host ? host : ending ? shown : null;
	const isPrivate = isPrivateHost(shown);
	const confirm = useInlineConfirm(`end:${view.sessionId}`);
	const confirming = confirm.isArmed("end");
	const endNow = (): void => {
		if (endable) onEnd(endable.instanceId);
	};
	const title =
		subject.kind === "subagent" ? (
			<span className="inline-flex max-w-full min-w-0 items-center">
				{shown?.sessionName && (
					<>
						<button type="button" className={`${PARENT_CRUMB} min-w-0 cursor-pointer truncate hover:text-foreground hover:underline`} onClick={() => open({ ...view, agentId: null }, "replace")}>
							{shown.sessionName}
						</button>
						<span aria-hidden className={`${CRUMB_SEPARATOR} shrink-0`}>
							/
						</span>
					</>
				)}
				<span className="shrink-0">{agent?.id ?? view.agentId}</span>
				{agent && (
					<Badge variant="dot" size="compact" className="ml-2 shrink-0">
						{agent.kind}
					</Badge>
				)}
			</span>
		) : subject.switchable ? (
			<SessionTitle sessionId={subject.switchable.sessionId} title={hostLabel(subject.switchable)} />
		) : asleep && session && !foreign ? (
			<SessionTitle sessionId={view.sessionId} title={pastLabel(session)} />
		) : shown ? (
			hostLabel(shown)
		) : session ? (
			pastLabel(session)
		) : (
			"Conversation"
		);
	const switchable = subject.kind === "session" ? subject.switchable : null;
	const goalSet = switchable?.goal.kind === "set";
	const goal = switchable ? <SessionGoalControl instanceId={switchable.instanceId} slot={switchable.goal} onChange={change => request({ t: "goal", instanceId: switchable.instanceId, change })} onEdit={focus => editGoal(switchable.instanceId, focus)} /> : null;
	return (
		<Header
			title={title}
			trailing={
				<>
					{titleAction}
					{!goalSet && goal}
				</>
			}
			status={status}
			alert={!ending && !asleep && phase.phase === "ended" && !machine?.lastSeenAt}
		>
			{machine && <MachineChip machine={machine} />}
			{subject.kind === "session" && <SessionLinks view={view} facts={shown ?? session} />}
			{isPrivate && (
				<Tooltip content={PRIVATE_NOTE} side="bottom">
					<span tabIndex={0} className="flex shrink-0 items-center rounded-full">
						<PrivateChip />
					</span>
				</Tooltip>
			)}
			{goalSet && goal}
			{subject.kind === "session" && endable && (
				<Tooltip
					content={
						isPrivate
							? "Deletes this conversation and everything it wrote."
							: `Archive conversation. Stops the omp process ${endable.source === "dashboard" ? "this dashboard started" : `running in its terminal (pid ${endable.pid})`} and hides it from the list. Search still finds it.`
					}
					side="bottom"
				>
					<Button
						variant={confirming ? "destructive-outline" : "ghost"}
						size={confirming ? "compact" : "icon-compact"}
						loading={ending}
						aria-label={ending ? "Archiving…" : confirming ? CONFIRM_PRIVATE_END : "Archive session"}
						{...(isPrivate ? confirm.props("end", endNow) : { onClick: endNow })}
					>
						<IconArchive />
						{confirming && CONFIRM_PRIVATE_END}
					</Button>
				</Tooltip>
			)}
			{actions}
		</Header>
	);
}

/** The paired machine a session runs on, by name, and while it is offline how long since it was last heard. */
function MachineChip({ machine }: { machine: RowMachine }) {
	useMinute();
	const lastSeenAt = machine.lastSeenAt === null ? null : Date.parse(machine.lastSeenAt);
	return (
		<>
			<Badge size="compact" className="shrink-0">
				{machine.name}
			</Badge>
			{lastSeenAt !== null && (
				<Tooltip content={`Last seen ${age(lastSeenAt)} ago.`} side="bottom">
					<Badge size="compact" color="amber" className="shrink-0" aria-label={`Offline, last seen ${age(lastSeenAt)} ago`}>
						Offline {age(lastSeenAt, { compact: true })}
					</Badge>
				</Tooltip>
			)}
		</>
	);
}
