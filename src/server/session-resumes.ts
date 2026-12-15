/**
 * The `resume_session` tool a dashboard session gets, which re-opens a past session as the sidebar's Resume does, and
 * can hand it a message to work on once it runs, queued behind the turn it runs or delivered into it.
 */
import type { LiveSession } from "../live-session";
import type { Delivery, PastSession } from "../shared/sessions";
import type { RpcHostTool } from "../omp/module-types/rpc";
import { PLAIN_LAUNCH } from "../omp/rpc";
import type { SessionJoin } from "./start";

export const RESUME_SESSION_TOOL = "resume_session";

export interface SessionResumesDeps {
	/** The live session that continues `sessionId`, else that session resumed; rejects when it does not resume. */
	reach(sessionId: string): Promise<Pick<LiveSession, "instanceId" | "sessionId" | "prompt">>;
	/** The past sessions the sidebar lists. */
	past(): Pick<PastSession, "sessionId" | "title">[];
	/**
	 * Hands `text`, unless null, to session `session` on the machine that runs it or ran it, resuming it there first when it no
	 * longer runs: its id and the machine's name, `null` when it is no machine's session; rejects with why the machine cannot take it.
	 */
	remote(session: string, text: string | null, delivery: Delivery): Promise<{ sessionId: string; machine: string } | null>;
}

export class SessionResumes {
	readonly #deps: SessionResumesDeps;

	constructor(deps: SessionResumesDeps) {
		this.#deps = deps;
	}

	/** How session `instanceId` joins the server: with its own resume tool. */
	join(instanceId: string): SessionJoin {
		return { rpc: { ...PLAIN_LAUNCH, tools: [this.#toolFor(instanceId)] }, attach() {} };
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
				"A session on another computer in Settings › Machines, named by its id, such as the one start_sessions gave, resumes and gets the message there; the call says so when that computer is offline or runs another build.",
			].join(" "),
			parameters: {
				type: "object",
				properties: {
					session: { type: "string", description: "The session's id, or a past session's exact title." },
					prompt: { type: ["string", "null"], description: "A message to send the session once it runs; null sends none." },
					interrupt: { type: "boolean", description: "true delivers the message into the turn the session runs now, right after its current tool call; false or left out queues it until that turn ends." },
				},
				required: ["session", "prompt"],
				additionalProperties: false,
			},
			loadMode: "essential",
			execute: async ({ session, prompt, interrupt = false }) => {
				if (typeof session !== "string" || !session.trim()) throw new Error("session must be a session's id or a past session's exact title.");
				if (prompt !== null && (typeof prompt !== "string" || !prompt.trim())) throw new Error("prompt must be a message, or null to send none.");
				if (typeof interrupt !== "boolean") throw new Error("interrupt must be true or false.");
				const id = this.#idOf(session.trim());
				const delivery = interrupt ? "steer" : "followUp";
				const remote = await this.#deps.remote(id, prompt, delivery);
				if (remote) {
					const link = `[the session](#session/${remote.sessionId})`;
					return prompt === null ? `Session ${remote.sessionId} runs on ${remote.machine}; link it as ${link}.` : `Session ${remote.sessionId} runs on ${remote.machine} and got your message; link it as ${link}.`;
				}
				const live = await this.#deps.reach(id);
				if (live.instanceId === caller) throw new Error("A session cannot resume itself.");
				if (prompt !== null) await live.prompt(null, prompt, [], delivery);
				const link = `[the session](#session/${live.sessionId})`;
				return prompt === null ? `Session ${live.sessionId} runs in the dashboard; link it as ${link}.` : `Session ${live.sessionId} runs in the dashboard and got your message; link it as ${link}.`;
			},
		};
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
