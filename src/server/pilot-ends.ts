/**
 * The `end_sessions` tool a dashboard session gets, with which a project's Pilot, while not paused, ends its own
 * project's step sessions, as **End session** does: one whose work landed but still runs, or one that is stuck. Their
 * steps left undone go free, so the Pilot starts a fresh session for them. Any other session's call is refused.
 */
import type { RpcHostTool } from "../omp/module-types/rpc";
import { PLAIN_LAUNCH } from "../omp/rpc";
import { openProjects, type ProjectChange, type ProjectList, stepSessionsRunning } from "../shared/projects";
import type { SessionJoin } from "./start";

export const END_SESSIONS_TOOL = "end_sessions";

export interface PilotEndsDeps {
	/** The id of live session `instanceId`, which the dashboard started. */
	sessionIdOf(instanceId: string): string | undefined;
	/** The project list as saved now, which says which session is a project's Pilot. */
	projects(): ProjectList;
	/** The running sessions' ids. */
	running(): ReadonlySet<string>;
	/** Ends running session `sessionId` as **End session** does, its Pilot the cause; `false` when this server does not run it. */
	end(sessionId: string): Promise<boolean>;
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
				"End step sessions of the project this session is the Pilot of, as the dashboard's End session does, which also removes their worktrees.",
				"Use it on a step session whose work landed but that still runs, or one that is stuck; the steps it leaves undone go free, so start a fresh session for them with start_sessions.",
				"Only a project's Pilot, while not paused, may call it, and only on its own project's running sessions.",
			].join(" "),
			parameters: {
				type: "object",
				properties: {
					sessions: { type: "array", minItems: 1, items: { type: "string" }, description: "The ids of the step sessions to end." },
				},
				required: ["sessions"],
				additionalProperties: false,
			},
			loadMode: "essential",
			execute: async ({ sessions }) => {
				if (!Array.isArray(sessions) || sessions.length === 0 || !sessions.every(id => typeof id === "string" && id.trim())) throw new Error("sessions must list one or more session ids.");
				const self = this.#deps.sessionIdOf(caller);
				const project = self === undefined ? undefined : openProjects(this.#deps.projects()).find(each => each.pilot?.sessionId === self);
				if (!project?.pilot) throw new Error("Only a project's Pilot session can end other sessions; end your own with end_session.");
				if (project.pilot.paused) throw new Error("The user paused this Pilot: end no session until they resume it.");
				const steps = stepSessionsRunning(project, this.#deps.running());
				const lines = await Promise.all(
					[...new Set(sessions.map(id => id.trim()))].map(async id => {
						if (!steps.has(id)) return `- ${id}: not ended: it is not a running step session of project "${project.name}".`;
						if (!(await this.#deps.end(id))) return `- ${id}: not ended: this dashboard does not run it.`;
						this.#deps.apply({ op: "log", projectId: project.id, at: new Date(this.#deps.now()).toISOString(), sessionId: self, text: `The Pilot ended session ${id}.` });
						return `- ${id}: ended; any step it left undone is free again.`;
					}),
				);
				return lines.join("\n");
			},
		};
	}
}
