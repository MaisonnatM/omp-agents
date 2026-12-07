/** How the dashboard starts a session, handing a new start to the session that owns it, and reaches a past session by resuming it. A new session started while memory is short holds its first prompt. */
import { errorText } from "../json";
import type { LiveSession } from "../live-session";
import type { StartRequest, StartResult } from "../shared/sessions";
import type { Worktrees } from "../worktrees";
import type { LiveSessions } from "./live-sessions";
import type { RoomWaits } from "./session-process-watch";
import type { SessionFiles } from "./session-files";
import type { FirstPrompt, OwnedStarter } from "./start";

export interface SessionReachDeps {
	starter: OwnedStarter;
	sessions: Pick<LiveSessions, "bySessionId" | "get">;
	files: Pick<SessionFiles, "pathOf">;
	roomWaits: Pick<RoomWaits, "admit" | "hold" | "wake">;
	worktrees: Pick<Worktrees, "start">;
}

export function sessionReach({ starter, sessions, files, roomWaits, worktrees }: SessionReachDeps): {
	start(request: StartRequest): Promise<StartResult>;
	/** The live session that continues `sessionId`, woken if it holds its first prompt, else that session resumed; rejects when it does not resume. */
	reach(sessionId: string): Promise<LiveSession>;
} {
	const reach = async (sessionId: string): Promise<LiveSession> => {
		const live = sessions.bySessionId(sessionId);
		if (live) {
			// What reaches it prompts it, which must not go ahead of the first prompt it holds.
			roomWaits.wake(live.instanceId);
			return live;
		}
		const result = await roomWaits.admit({ kind: "resume", sessionId }).then(() => worktrees.start(() => starter({ kind: "resume", sessionId }), false));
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
		// A new session spawns even while memory is short, and holds its first prompt until the next session fits.
		const reason = await roomWaits.admit(request);
		const hold: FirstPrompt | undefined =
			reason === null
				? undefined
				: (session, prompt, send) =>
						roomWaits.hold({ instanceId: session.instanceId, cwd: session.cwd, reason, prompt }, send, () => sessions.get(session.instanceId) === session);
		return worktrees.start(() => starter(request, hold), request.kind === "new" && request.branch !== null);
	};
	return { start, reach };
}
