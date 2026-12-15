/**
 * The `end_sessions` tool a dashboard session gets, which ends other running sessions as **End session** does.
 * A project's Pilot, while not paused, ends its own project's step sessions: one whose work landed but still runs, or one
 * that is stuck. Their steps left undone go free, so the Pilot starts a fresh session for them.
 * Any other session ends only a session the user asked it to: one the user named, by id or exact title, in one of its
 * recent prompts, or a copy of its own conversation, which it forks or which forks the same conversation it does.
 */
import type { RpcHostTool } from "../omp/module-types/rpc";
import { PLAIN_LAUNCH } from "../omp/rpc";
import { type Project, type ProjectChange, type ProjectList, pilotedBy, stepSessionsRunning } from "../shared/projects";
import type { SessionJoin } from "./start";

export const END_SESSIONS_TOOL = "end_sessions";

/** How many leading characters of a session id name it in a prompt, as `omp session` listings show it. */
const ID_SHOWN = 13;

export interface PilotEndsDeps {
	/** The id of live session `instanceId`, which the dashboard started. */
	sessionIdOf(instanceId: string): string | undefined;
	/** The project list as saved now, which says which session is a project's Pilot. */
	projects(): ProjectList;
	/** The running sessions' ids, here and on the computers in Settings › Machines. */
	running(): ReadonlySet<string>;
	/** The title of running session `sessionId`, `null` when it has none or does not run. */
	titleOf(sessionId: string): string | null;
	/** The id of the session whose file session `sessionId`'s file forks, `null` when it forks none that is listed. */
	forkOf(sessionId: string): string | null;
	/** The prompts the user typed in session `sessionId`'s recent turns, newest first. */
	prompts(sessionId: string): string[];
	/**
	 * Ends running session `sessionId` as **End session** does: its project's Pilot the cause when `projectId` names the
	 * project, else the user, at whose request another session ended it; `false` when this server does not run it.
	 * A session on another computer ends there, and throws why when that computer cannot take the end.
	 */
	end(sessionId: string, projectId: string | null): Promise<boolean>;
	/** Applies a project change and writes it now. */
	apply(change: ProjectChange): boolean;
	now(): number;
}

export class PilotEnds {
	readonly #deps: PilotEndsDeps;

	constructor(deps: PilotEndsDeps) {
		this.#deps = deps;
	}

	/** How session `instanceId` joins the server: with its own end tool. */
	join(instanceId: string): SessionJoin {
		return { rpc: { ...PLAIN_LAUNCH, tools: [this.#toolFor(instanceId)] }, attach() {} };
	}

	/** The end tool of session `caller`. */
	#toolFor(caller: string): RpcHostTool {
		return {
			name: END_SESSIONS_TOOL,
			label: "End sessions",
			description: [
				"End other running sessions, as the dashboard's End session does, which also removes their worktrees; end your own with end_session.",
				"A project's Pilot, while not paused, ends its own project's step sessions: one whose work landed but that still runs, or one that is stuck; the steps it leaves undone go free, so start a fresh session for them with start_sessions.",
				`Any other session ends only a session the user asked it to end: one the user named in a recent prompt of this session by its id (at least its first ${ID_SHOWN} characters) or its exact title, or a copy of this conversation, which this session forked from or which forks the same conversation.`,
			].join(" "),
			parameters: {
				type: "object",
				properties: {
					sessions: { type: "array", minItems: 1, items: { type: "string" }, description: "The ids of the sessions to end." },
				},
				required: ["sessions"],
				additionalProperties: false,
			},
			loadMode: "essential",
			execute: async ({ sessions }) => {
				const ids = Array.isArray(sessions) ? sessions.map(id => (typeof id === "string" ? id.trim() : "")) : [];
				if (ids.length === 0 || ids.includes("")) throw new Error("sessions must list one or more session ids.");
				const self = this.#deps.sessionIdOf(caller);
				if (self === undefined) throw new Error("This session is not one the dashboard started, so it cannot end other sessions.");
				const project = pilotedBy(this.#deps.projects(), self);
				const lines = project?.pilot ? await this.#endSteps(self, project, ids) : await this.#endAsked(self, ids);
				return lines.join("\n");
			},
		};
	}

	/** The Pilot `self` of `project` ends its running step sessions among `ids`; a line per id. */
	async #endSteps(self: string, project: Project, ids: string[]): Promise<string[]> {
		if (project.pilot?.paused) throw new Error("The user paused this Pilot: end no session until they resume it.");
		const steps = stepSessionsRunning(project, this.#deps.running());
		return Promise.all(
			[...new Set(ids)].map(async id => {
				if (!steps.has(id)) return `- ${id}: not ended: it is not a running step session of project "${project.name}".`;
				const refused = await this.#refusal(id, project.id);
				if (refused !== null) return `- ${id}: not ended: ${refused}.`;
				const logged = this.#deps.apply({ op: "log", projectId: project.id, at: new Date(this.#deps.now()).toISOString(), sessionId: self, text: `The Pilot ended session ${id}.` });
				return `- ${id}: ended; any step it left undone is free again.${logged ? "" : " The project log refused the line about it."}`;
			}),
		);
	}

	/** Session `self`, which is no Pilot, ends the running sessions among `ids` that the user asked it to end; a line per id. */
	async #endAsked(self: string, ids: string[]): Promise<string[]> {
		const running = this.#deps.running();
		const prompts = this.#deps.prompts(self).map(prompt => prompt.toLowerCase());
		const family = this.#rootOf(self);
		return Promise.all(
			[...new Set(ids)].map(async id => {
				if (id === self) return `- ${id}: not ended: it is this session; end it with end_session.`;
				if (!running.has(id)) return `- ${id}: not ended: no running session has this id.`;
				const title = this.#deps.titleOf(id)?.toLowerCase();
				const named = prompts.some(prompt => prompt.includes(id.slice(0, ID_SHOWN).toLowerCase()) || (title !== undefined && prompt.includes(title)));
				if (!named && this.#rootOf(id) !== family) return `- ${id}: not ended: the user named it in none of this session's recent prompts, and it is no copy of this conversation; ask the user to end it in the dashboard.`;
				const refused = await this.#refusal(id, null);
				return refused === null ? `- ${id}: ended.` : `- ${id}: not ended: ${refused}.`;
			}),
		);
	}

	/** Ends session `id` for `projectId`'s Pilot or the user; why it did not end, `null` once it did. */
	async #refusal(id: string, projectId: string | null): Promise<string | null> {
		try {
			return (await this.#deps.end(id, projectId)) ? null : "this dashboard does not run it";
		} catch (err) {
			return err instanceof Error ? err.message : String(err);
		}
	}

	/** The session that session `sessionId`'s chain of forks starts from: itself when it forks none. */
	#rootOf(sessionId: string): string {
		const seen = new Set([sessionId]);
		let root = sessionId;
		for (let parent = this.#deps.forkOf(root); parent !== null && !seen.has(parent); parent = this.#deps.forkOf(root)) {
			seen.add(parent);
			root = parent;
		}
		return root;
	}
}
