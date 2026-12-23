/** `PilotTools`, the tools a project's Pilot drives its step sessions with: asking the user for one, ending them, and becoming the Pilot. */
import type { ProjectChange, ProjectList } from "../shared/projects";
import type { LiveSessions } from "./live-sessions";
import { PilotAsks } from "./pilot-asks";
import { PilotClaims } from "./pilot-claims";
import { PilotEnds, type PilotEndsDeps } from "./pilot-ends";
import type { SessionFiles } from "./session-files";
import { joinAll, type SessionJoin } from "./start";

export interface PilotToolsDeps {
	/** The live sessions, read at each call: the dashboard opens them after its tools. */
	sessions(): Pick<LiveSessions, "started" | "bySessionId" | "sessionIds" | "prompts">;
	files: Pick<SessionFiles, "savedOf" | "forkOf" | "pathOf">;
	/** The project list as saved now. */
	projects(): ProjectList;
	/** Applies a project change and writes it now. */
	apply(change: ProjectChange): boolean;
	/** Sends `text` to session `sessionId`, resuming it when it stopped. */
	prompt(sessionId: string, text: string): Promise<void>;
	end: PilotEndsDeps["end"];
}

export class PilotTools {
	readonly #asks: PilotAsks;
	readonly #ends: PilotEnds;
	readonly #claims: PilotClaims;

	constructor({ sessions, files, projects, apply, prompt, end }: PilotToolsDeps) {
		const sessionIdOf = (instanceId: string): string | undefined => sessions().started(instanceId)?.sessionId;
		const running = (): ReadonlySet<string> => sessions().sessionIds();
		const liveTitle = (sessionId: string): string | null => sessions().bySessionId(sessionId)?.row().sessionName ?? null;
		this.#asks = new PilotAsks({
			session: instanceId => sessions().started(instanceId),
			projects,
			titleOf: sessionId => (sessions().bySessionId(sessionId) ? liveTitle(sessionId) : (files.savedOf(sessionId)?.title ?? null)),
			prompt,
		});
		this.#ends = new PilotEnds({ sessionIdOf, projects, running, titleOf: liveTitle, forkOf: files.forkOf, prompts: sessionId => sessions().prompts(sessionId, files.pathOf), end, apply, now: Date.now });
		this.#claims = new PilotClaims({ sessionIdOf, running, core: { value: projects, apply: (_id, change) => apply(change), promptSession: prompt } });
	}

	/** How session `instanceId` joins the server: with each of these tools. */
	join(instanceId: string): SessionJoin {
		return joinAll([this.#asks.join(instanceId), this.#ends.join(instanceId), this.#claims.join(instanceId)]);
	}
}
