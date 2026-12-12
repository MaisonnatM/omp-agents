/**
 * The `become_pilot` tool a dashboard session gets, which makes the session its own project's Pilot, as the project page
 * makes a session the Pilot, unless another Pilot session of that project still runs.
 */
import type { RpcHostTool } from "../omp/module-types/rpc";
import { PLAIN_LAUNCH } from "../omp/rpc";
import { openProjects } from "../shared/projects";
import { makePilot, type PilotCore } from "./project-pilot";
import type { SessionJoin } from "./start";

export const BECOME_PILOT_TOOL = "become_pilot";

export interface PilotClaimsDeps {
	/** The id of live session `instanceId`, which the dashboard started. */
	sessionIdOf(instanceId: string): string | undefined;
	/** The running sessions' ids. */
	running(): ReadonlySet<string>;
	/** What {@link makePilot} reads and changes: the project list, and the session it sends the Pilot's kickoff. */
	core: Pick<PilotCore, "value" | "apply" | "promptSession">;
}

export class PilotClaims {
	readonly #deps: PilotClaimsDeps;

	constructor(deps: PilotClaimsDeps) {
		this.#deps = deps;
	}

	/** How session `instanceId` joins the server: with its own become-Pilot tool. */
	join(instanceId: string): SessionJoin {
		return { rpc: { ...PLAIN_LAUNCH, tools: [this.#toolFor(instanceId)] }, attach() {} };
	}

	/** The become-Pilot tool of session `caller`. */
	#toolFor(caller: string): RpcHostTool {
		return {
			name: BECOME_PILOT_TOOL,
			label: "Become Pilot",
			description: [
				"Make this session the Pilot of the project it is in, as the project page's Pilot does: it then drives the plan to done, starting step sessions without a confirmation card.",
				"Use it when the user asks this session to pilot its project, or the project has no Pilot session running and its plan should go on.",
				"It refuses while another Pilot session of the project still runs. The Pilot's instructions arrive as your next message.",
			].join(" "),
			parameters: { type: "object", properties: {}, additionalProperties: false },
			loadMode: "essential",
			execute: async () => {
				const self = this.#deps.sessionIdOf(caller);
				if (self === undefined) throw new Error("This session is not one the dashboard started, so it cannot become a Pilot.");
				const { core } = this.#deps;
				const project = openProjects(core.value("projects")).find(each => each.sessionIds.includes(self));
				if (!project) throw new Error("This session is in no open project; join one with project_update first.");
				const pilot = project.pilot?.sessionId;
				if (pilot === self) throw new Error(`This session is the Pilot of project "${project.name}" already.`);
				if (pilot !== undefined && this.#deps.running().has(pilot))
					throw new Error(`Session ${pilot} is the Pilot of project "${project.name}" and still runs; only the user hands its place to another session, from the project page.`);
				const made = await makePilot(core, project.id, self, Date.now());
				if (!made.ok) throw new Error(made.error);
				return `This session is now the Pilot of project "${project.name}"; its instructions arrive as your next message, once this turn ends.`;
			},
		};
	}
}
