/** How the dashboard starts a session, handing a new start to the session that owns it, and reaches a past session by resuming it. Every start runs at once, even while memory is short. */
import { errorText } from "../json";
import type { LiveSession } from "../live-session";
import type { StartRequest, StartResult } from "../shared/sessions";
import type { Worktrees } from "../worktrees";
import type { LiveSessions } from "./live-sessions";
import type { SessionFiles } from "./session-files";
import type { OwnedStarter } from "./start";

export interface SessionReachDeps {
	starter: OwnedStarter;
	sessions: Pick<LiveSessions, "bySessionId" | "get">;
	files: Pick<SessionFiles, "pathOf">;
	/** Discards idle sessions while sessions hold too much memory, before a session starts. */
	makeRoom: () => Promise<unknown>;
	worktrees: Pick<Worktrees, "start">;
}

export function sessionReach({ starter, sessions, files, makeRoom, worktrees }: SessionReachDeps): {
	start(request: StartRequest): Promise<StartResult>;
	/** The live session that continues `sessionId`, else that session resumed; rejects when it does not resume. */
	reach(sessionId: string): Promise<LiveSession>;
} {
	const reach = async (sessionId: string): Promise<LiveSession> => {
		const live = sessions.bySessionId(sessionId);
		if (live) return live;
		const result = await makeRoom().then(() => worktrees.start(() => starter({ kind: "resume", sessionId }), false));
		if (!result.ok) throw new Error(`Cannot resume the session: ${result.error}`);
		const resumed = sessions.get(result.instanceId);
		if (!resumed) throw new Error("The session exited as it resumed.");
		return resumed;
	};
	const start = async (request: StartRequest): Promise<StartResult> => {
		// Outside the checkout chain: resuming an owner restores its worktree through that chain.
		if (request.kind === "new")
			for (const sessionId of await starter.ownersOf(request)) {
				try {
					return await starter.followUp(await reach(sessionId), request);
				} catch (error) {
					// A watcher whose file is gone owns nothing; any other owner's failure is the answer, not a second session.
					if (sessions.bySessionId(sessionId) || files.pathOf(sessionId) !== null) return { ok: false, error: errorText(error) };
				}
			}
		return makeRoom().then(() => worktrees.start(() => starter(request), request.kind === "new" && request.branch !== null));
	};
	return { start, reach };
}
