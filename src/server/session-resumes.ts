/**
 * The `resume_session` tool a dashboard session gets, which re-opens a past session as the sidebar's Resume does, and
 * can hand it a message to work on once it runs, queued behind the turn it runs or delivered into it. A message that
 * interrupts waits while the session has a question open for the user, since a message sent into the turn closes it.
 * A session that runs on a paired machine gets the message there.
 */
import type { MessageQueue, PastSession, RosterHost } from "../shared/sessions";
import { promptAuthor } from "../shared/transcript";
import type { RpcHostTool } from "../omp/module-types/rpc";
import { PLAIN_LAUNCH } from "../omp/rpc";
import type { SessionJoin } from "./start";

export const RESUME_SESSION_TOOL = "resume_session";

export interface SessionResumesDeps {
	/** The live session that continues `sessionId`, here or on a paired machine, else that session resumed; rejects when it does not resume or its machine is offline. */
	reach(sessionId: string): Promise<ReachedSession>;
	/** The past sessions the sidebar lists, and the paired machines' live ones. */
	past(): Pick<PastSession, "sessionId" | "title">[];
	/** The messages that wait on running session `instanceId`'s turn. */
	queueOf(instanceId: string): MessageQueue;
}

/** A session the tool reached: a `LiveSession` of this server, or a paired machine's over the relay. */
export interface ReachedSession {
	readonly instanceId: string;
	readonly sessionId: string;
	/** The paired machine it runs on, by name; left out for this computer. */
	readonly machine?: string;
	row(): Pick<RosterHost, "requests" | "status">;
	finished(now: number): boolean;
	prompt(agentId: null, text: string, images: [], delivery: "steer" | "followUp"): Promise<unknown>;
	promote(agentId: null, text: string): Promise<boolean>;
}

export class SessionResumes {
	readonly #deps: SessionResumesDeps;
	/** The interrupting messages that wait for the user's answer, oldest first, each queued in its session as a follow-up until then. */
	readonly #held = new Set<{ live: ReachedSession; text: string }>();

	constructor(deps: SessionResumesDeps) {
		this.#deps = deps;
	}

	/** How session `instanceId` joins the server: with its own resume tool. */
	join(instanceId: string): SessionJoin {
		return { rpc: { ...PLAIN_LAUNCH, tools: [this.#toolFor(instanceId)] }, attach() {} };
	}

	/** Delivers each held message into its session's turn once no question waits there; the server calls it whenever the roster may have changed. */
	check(): void {
		for (const held of this.#held) {
			const { live, text } = held;
			const finished = live.finished(Date.now());
			if (!finished && live.row().requests.length > 0) continue;
			this.#held.delete(held);
			// A turn that ended meanwhile already took the message as its follow-up, so there is nothing left to promote.
			if (!finished) void live.promote(null, text);
		}
	}

	/** The resume tool of session `caller`. */
	#toolFor(caller: string): RpcHostTool {
		return {
			name: RESUME_SESSION_TOOL,
			label: "Resume session",
			description: [
				"Re-open a past session, one that was archived or stopped, as the sidebar's Resume does, so it runs again in the dashboard; a session that runs already stays as it is.",
				"Use it when the user asks you to re-open or continue another session.",
				'`session` is the session\'s id, from an `omp session "Title" (id …)` mention or a `#session/<id>` link, or a past session\'s exact title.',
				"`prompt` is a message the session gets once it runs, as if the user sent it; null sends none.",
				"A session that is working queues the message until its turn ends; `interrupt: true` delivers it into that turn right after its current tool call, as a message the user types while it works, for a correction or an answer it must not wait for.",
				"While that session has a question open for the user, an interrupting message waits for the user's answer, then goes into the turn.",
				"A session that runs on a paired computer, such as the user's Windows PC, gets the message there, by its id or exact title; the call fails, naming that computer, while it is offline.",
			].join(" "),
			parameters: {
				type: "object",
				properties: {
					session: { type: "string", description: "The session's id, or a past session's exact title." },
					prompt: { type: ["string", "null"], description: "A message to send the session once it runs; null sends none." },
					interrupt: { type: "boolean", description: "true delivers the message into the turn the session runs now, right after its current tool call, or after the user's answer while it asks the user a question; false or left out queues it until that turn ends." },
				},
				required: ["session", "prompt"],
				additionalProperties: false,
			},
			loadMode: "essential",
			execute: async ({ session, prompt, interrupt = false }) => {
				if (typeof session !== "string" || !session.trim()) throw new Error("session must be a session's id or a past session's exact title.");
				if (prompt !== null && (typeof prompt !== "string" || !prompt.trim())) throw new Error("prompt must be a message, or null to send none.");
				if (typeof interrupt !== "boolean") throw new Error("interrupt must be true or false.");
				const live = await this.#deps.reach(this.#idOf(session.trim()));
				if (live.instanceId === caller) throw new Error("A session cannot resume itself.");
				// Read before the message goes in, which starts an idle session's turn.
				const { requests, status } = live.row();
				const midTurn = status === "working" || status === "needs-input";
				const holds = prompt !== null && interrupt && requests.length > 0;
				if (prompt !== null) await live.prompt(null, prompt, [], interrupt && !holds ? "steer" : "followUp");
				const link = `[the session](#session/${live.sessionId})`;
				const place = live.machine === undefined ? "in the dashboard" : `on ${live.machine}`;
				if (holds) {
					this.#held.add({ live, text: prompt });
					// The user may have answered while the message was queued.
					this.check();
					return `Session ${live.sessionId} has a question open for the user, so your message waits for the answer, then goes into its turn; link it as ${link}.${this.#waitingFor(caller)}`;
				}
				if (prompt === null) return `Session ${live.sessionId} runs ${place}; link it as ${link}.`;
				if (!midTurn) return `Session ${live.sessionId} runs ${place} and got your message; link it as ${link}.`;
				const read = interrupt ? "right after its current tool call" : "once that turn ends";
				return `Session ${live.sessionId} is in the middle of a turn, so it reads your message ${read}; link it as ${link}.${this.#waitingFor(caller)}`;
			},
		};
	}

	/** The messages session `caller` has not read yet, quoted for its answer, empty when none waits. A queue keeps no sender, so it names none; the dashboard's own messages are left out. */
	#waitingFor(caller: string): string {
		const { steering, followUp } = this.#deps.queueOf(caller);
		const waiting = [...steering, ...followUp].filter(text => promptAuthor(text).kind === "user");
		if (waiting.length === 0) return "";
		const quoted = waiting.map(text => text.replace(/^/gm, "> ")).join("\n\n");
		return `\n\nYou have not read ${waiting.length === 1 ? "this message, which waits" : "these messages, which wait"} for your turn to end and may come from that session or another sender, so check that yours still holds:\n\n${quoted}`;
	}

	/** The id `text` names: a past session's exact title, ignoring case, else `text` itself, taken as an id. */
	#idOf(text: string): string {
		const past = this.#deps.past();
		if (past.some(session => session.sessionId === text)) return text;
		const titled = past.filter(session => session.title?.toLowerCase() === text.toLowerCase());
		if (titled.length > 1) throw new Error(`${titled.length} past sessions are titled "${text}"; pass the session's id instead.`);
		return titled[0]?.sessionId ?? text;
	}
}
