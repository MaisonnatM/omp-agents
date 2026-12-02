/**
 * The `resume_session` tool a dashboard session gets, which re-opens a past session as the sidebar's Resume does, and
 * can hand it a message to work on once it runs.
 */
import type { LiveSession } from "../live-session";
import type { RpcHostTool } from "../omp/module-types/rpc";
import { PLAIN_LAUNCH } from "../omp/rpc";
import type { SessionJoin } from "./start";

export const RESUME_SESSION_TOOL = "resume_session";

export interface SessionResumesDeps {
	/** The live session that continues `sessionId`, else that session resumed; rejects when it does not resume. */
	reach(sessionId: string): Promise<Pick<LiveSession, "instanceId" | "sessionId" | "prompt">>;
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
				'`session` is the session\'s id, from an `omp session "Title" (id …)` mention or a `#session/<id>` link.',
				"`prompt` is a message the session gets once it runs, as if the user sent it; null sends none.",
			].join(" "),
			parameters: {
				type: "object",
				properties: {
					session: { type: "string", description: "The session's id." },
					prompt: { type: ["string", "null"], description: "A message to send the session once it runs; null sends none." },
				},
				required: ["session", "prompt"],
				additionalProperties: false,
			},
			loadMode: "essential",
			execute: async ({ session, prompt }) => {
				if (typeof session !== "string" || !session.trim()) throw new Error("session must be a session's id.");
				if (prompt !== null && (typeof prompt !== "string" || !prompt.trim())) throw new Error("prompt must be a message, or null to send none.");
				const live = await this.#deps.reach(session.trim());
				if (live.instanceId === caller) throw new Error("A session cannot resume itself.");
				if (prompt !== null) await live.prompt(null, prompt, [], "followUp");
				const link = `[the session](#session/${live.sessionId})`;
				return prompt === null ? `Session ${live.sessionId} runs in the dashboard; link it as ${link}.` : `Session ${live.sessionId} runs in the dashboard and got your message; link it as ${link}.`;
			},
		};
	}
}
