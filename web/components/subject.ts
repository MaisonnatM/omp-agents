/** What a pane talks to, a session or one of its subagents, as the facts the header and composer need. */
import type { AgentRow, ControlPhase, Delivery, MessageQueue, PastSession, RosterHost, UserRequest, View } from "../../src/shared/sessions";
import type { ShellReach } from "./composer";

const SESSION_GONE: ControlPhase = { phase: "ended", reason: "This session is no longer running." };
const SUBAGENT_GONE: ControlPhase = { phase: "ended", reason: "This subagent is no longer registered." };

interface Facts {
	/** Current roster row, or `null` once the session has left the roster. */
	host: RosterHost | null;
	/** The current row, else the last known one, for the header after the session ended. */
	shown: RosterHost | null;
	/** The subagent's row, or `null` for the session itself and for a subagent that is no longer registered. */
	agent: AgentRow | null;
	phase: ControlPhase;
	/** The connection can send. */
	live: boolean;
	/** No omp runs the conversation: a message wakes it, where omp can continue it. */
	asleep: boolean;
	/** The composer takes a message. */
	writable: boolean;
	/** The composer attaches images as well as files of text; omp sends a subagent text only. */
	images: boolean;
	working: boolean;
	/** What waits on the running turn, or `undefined` while there is no row. */
	queue: MessageQueue | undefined;
	/** Questions the subject waits on. They belong to the session's main agent, and only a writer can answer them. */
	requests: UserRequest[];
	/** A follow-up could be held until the turn ends. omp's RPC mode reaches only a running subagent, so nothing could send one held until it stopped. */
	followUps: boolean;
	shell: ShellReach;
}

/** What a conversation's composer talks to: the session itself, or one of its subagents. */
export type Subject =
	| (Facts & {
			kind: "session";
			/** Collab rooms carry no model or thinking switch, so only a session this dashboard started over RPC can change them. */
			switchable: Extract<RosterHost, { source: "dashboard" }> | null;
	  })
	| (Facts & { kind: "subagent" });

/** How a message to `subject` goes now: a follow-up held until the running turn ends, where one can be held, else a steer, which an idle agent takes as a new prompt. */
export const deliveryOf = ({ working, followUps }: Pick<Facts, "working" | "followUps">): Delivery => (working && followUps ? "followUp" : "steer");

/** `host`'s connection, ended while its paired machine is offline: its row is the last one heard, not what runs now. */
const controlOf = (host: RosterHost): ControlPhase => (host.machine?.lastSeenAt ? { phase: "ended", reason: `${host.machine.name} is offline.` } : host.control);

/**
 * The one place that tells a session from a subagent: `view` against the roster row, the last one seen, and the listed saved conversation `session`.
 * A conversation no omp runs takes a message that wakes it, unless another tool wrote it.
 */
export function subjectOf(view: View, host: RosterHost | null, lastHost: RosterHost | null, session: PastSession | null): Subject {
	const shown = host ?? lastHost;
	if (view.agentId === null) {
		const phase = host ? controlOf(host) : SESSION_GONE;
		const live = phase.phase === "live" && !phase.readOnly;
		const asleep = host === null;
		const writable = live || (asleep && (session === null || session.source === "omp"));
		return {
			kind: "session",
			host,
			shown,
			agent: null,
			phase,
			live,
			asleep,
			writable,
			images: writable,
			working: host?.status === "working" && !host.machine?.lastSeenAt,
			queue: host?.queue,
			requests: live && host ? host.requests : [],
			followUps: true,
			shell: host?.source === "dashboard" ? "rpc" : "none",
			switchable: host?.source === "dashboard" && live ? host : null,
		};
	}
	const agent = shown?.agents.find(row => row.id === view.agentId) ?? null;
	const phase = !host ? SESSION_GONE : !agent ? SUBAGENT_GONE : controlOf(host);
	const live = phase.phase === "live" && !phase.readOnly;
	return {
		kind: "subagent",
		host,
		shown,
		agent,
		phase,
		live,
		asleep: false,
		writable: live && agent?.canMessage === true,
		images: false,
		working: agent?.status === "running" && !host?.machine?.lastSeenAt,
		queue: agent?.queue,
		requests: [],
		followUps: !(agent && host?.source === "dashboard"),
		shell: "none",
	};
}
