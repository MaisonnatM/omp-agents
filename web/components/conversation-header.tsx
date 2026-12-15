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
import { machineIcon } from "./machine-icon";
import { Header } from "./page-header";
import { CRUMB_SEPARATOR, PARENT_CRUMB } from "./session-meta";
import { SessionTitle } from "./session-title";
import { SessionLinks } from "./session-links";
import type { Subject } from "./subject";
import { SessionGoalControl } from "./session-goal";

/** A running conversation shows no status: the header speaks up only while it connects or reconnects. One whose omp stopped shows none either, since a message wakes it. */
const CONTROL_LABEL: Record<Exclude<ControlPhase["phase"], "live" | "ended">, string> = {
	connecting: "Connecting…",
	reconnecting: "Reconnecting…",
};

interface ConversationHeaderProps {
	view: View;
	subject: Subject;
	/** The listed saved conversation, which names it while no omp runs it. */
	session: PastSession | null;
	/** Header controls the page adds, such as closing a split pane. */
	actions?: ReactNode;
	/** A control the page puts right after the title, such as the session's ⋯ menu. */
	titleAction?: ReactNode;
}

/**
 * A conversation's title, which a conversation omp can continue renames when clicked, or a subagent's trail, `title / subagent` with its agent type as a badge, whose title opens its session;
 * the connection status of a running one; its directory in Cursor;
 * and Archive, which hides it from the sidebar and ends the omp running it, showing it is archiving until the server answers.
 * A private session shows a lock, and its Archive, which deletes it, asks for a second click.
 */
export function ConversationHeader({ view, subject, session, actions, titleAction }: ConversationHeaderProps) {
	const { host, shown, agent, phase, live, asleep } = subject;
	const { open, request, editGoal, end, changeArchived } = useDashboardActions();
	const status_ = useDashboardStatus();
	const ending = status_.ending.has(shown?.instanceId ?? "");
	const archived = status_.archived.has(view.sessionId);
	const machine = shown?.machine ?? null;
	const foreign = asleep && session !== null && session.source !== "omp";
	const status = ending
		? "Archiving…"
		: foreign
			? pastStatus(session)
			: asleep || phase.phase === "live" || phase.phase === "ended" || machine?.lastSeenAt
				? undefined
				: phase.phase === "connecting"
					? CONTROL_LABEL.connecting
					: `${CONTROL_LABEL[phase.phase]} · ${phase.reason}`;
	// A paired machine's session archives on that machine's own dashboard, as in the Inbox.
	const endable = machine ? null : live && host ? host : ending ? shown : null;
	const isPrivate = isPrivateHost(shown);
	const confirm = useInlineConfirm(`end:${view.sessionId}`);
	const confirming = confirm.isArmed("end");
	// A conversation no omp runs archives too, with nothing to end.
	const archivable = !archived && (endable !== null || (asleep && !foreign));
	const endNow = (): void => {
		changeArchived({ op: "archive", sessionIds: [view.sessionId] });
		if (endable) void end(endable.instanceId);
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
			{subject.kind === "session" && archivable && (
				<Tooltip
					content={
						isPrivate
							? "Deletes this conversation and everything it wrote."
							: endable
								? `Archive conversation. Stops the omp process ${endable.source === "dashboard" ? "this dashboard started" : `running in its terminal (pid ${endable.pid})`} and hides it from the list. Search still finds it.`
								: "Archive conversation. Hides it from the list. Search still finds it."
					}
					side="bottom"
				>
					<Button
						variant={confirming ? "destructive-outline" : "ghost"}
						size={confirming ? "compact" : "icon-compact"}
						loading={ending}
						aria-label={ending ? "Archiving…" : confirming ? CONFIRM_PRIVATE_END : "Archive conversation"}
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
	const Icon = machineIcon(machine.os);
	return (
		<>
			<Badge size="compact" className="shrink-0">
				<span className="flex items-center gap-1">
					<Icon className="size-3" />
					{machine.name}
				</span>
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
