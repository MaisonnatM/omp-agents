/**
 * Where every live session's update goes: the views, the broadcasts, and the loops. The dashboard builds the
 * handler once its parts exist and hands it to {@link LiveSessions} through its live-update callback.
 */
import { errorText } from "../json";
import type { AutoContinue } from "./auto-continue";
import type { Broadcasts } from "./broadcasts";
import type { InterruptedSessions } from "./interrupted";
import type { ListRegistry } from "./list-registry";
import type { LiveSessions, SessionUpdate } from "./live-sessions";
import type { Loops } from "./loops";
import type { PrivateSessions } from "./private-sessions";
import type { ReviewDrafts } from "./review-drafts";
import type { SessionMoves } from "./session-moves";
import type { SessionWaits } from "./session-waits";
import type { Views } from "./views";

/** Coalesce a burst of background job output into one push of the jobs list. */
const JOBS_PUSH_MS = 250;

/** The dashboard's parts a live session's update reaches. */
export interface LiveUpdateDeps {
	sessions: LiveSessions;
	views: Views;
	moves: SessionMoves;
	waits: SessionWaits;
	broadcasts: Broadcasts;
	reviewDrafts: ReviewDrafts;
	privateSessions: PrivateSessions;
	interrupted: InterruptedSessions;
	loops: Loops;
	autoContinue: AutoContinue;
	lists: Pick<ListRegistry, "apply">;
}

/** Where every live session's update goes: the views, the broadcasts, and the loops. */
export function liveUpdateHandler(deps: LiveUpdateDeps): (instanceId: string, update: SessionUpdate) => void {
	const { sessions, views, moves, waits, broadcasts, reviewDrafts, privateSessions, interrupted, loops, autoContinue, lists } = deps;
	// biome-ignore lint/correctness/noUnusedVariables: read by the ??= below, which Biome counts only as a write
	let jobsPush: NodeJS.Timeout | undefined;
	const pushJobs = (): void => {
		jobsPush = undefined;
		broadcasts.pushList("jobs");
	};

	return (instanceId, update) => {
		switch (update.kind) {
			case "roster":
				broadcasts.rosterChanged();
				return;
			case "event": {
				const sessionId = sessions.get(instanceId)?.sessionId;
				if (sessionId) views.applyEvent(sessionId, update.event);
				moves.heard(update.event);
				if (sessions.heard(instanceId, update.event)) broadcasts.rosterChanged();
				if (sessions.heardJob(instanceId, update.event)) jobsPush ??= setTimeout(pushJobs, JOBS_PUSH_MS);
				return;
			}
			case "starting": {
				const sessionId = sessions.get(instanceId)?.sessionId;
				if (sessionId) views.starting(sessionId);
				return;
			}
			case "note": {
				const sessionId = sessions.get(instanceId)?.sessionId;
				if (sessionId) views.note(sessionId, update.agentId, update.level, update.text);
				return;
			}
			case "exited": {
				// Only a session this dashboard started reports its exit.
				const sessionId = sessions.get(instanceId)?.sessionId;
				const isPrivate = sessions.started(instanceId)?.private === true;
				reviewDrafts.exited(instanceId);
				moves.exited(instanceId);
				sessions.remove(instanceId);
				waits.exited(instanceId);
				// A private session lives exactly as long as its omp, so it is deleted rather than interrupted; the next server's sweep finishes a purge cut short.
				if (isPrivate) void privateSessions.purge(instanceId).catch((err: unknown) => console.error(`omp-agents: deleting private session ${instanceId} failed: ${errorText(err)}`));
				else if (sessionId && !update.ended) interrupted.interrupt(sessionId);
				broadcasts.syncRoster();
				void loops.listNow().catch((err: unknown) => console.error(`omp-agents: listing the session files failed: ${errorText(err)}`));
				return;
			}
			case "written":
				loops.fileChanged(update.path);
				return;
			case "switched": {
				// Before the edited prompt's events, so they land in the new file's transcript.
				views.sync();
				broadcasts.syncRoster();
				const sessionId = sessions.get(instanceId)?.sessionId;
				if (sessionId) reviewDrafts.switched(instanceId, sessionId);
				return;
			}
			case "turn-started": {
				if (sessions.turnStarted(instanceId)) broadcasts.rosterChanged();
				// Whoever prompted, the session works again; its own continue, already claimed, stays.
				const sessionId = sessions.get(instanceId)?.sessionId;
				if (!sessionId) return;
				autoContinue.turnStarted(sessionId);
				// A working conversation is never archived, whether a message, an agent, a scheduled send, or its terminal woke it.
				lists.apply("archived", { op: "unarchive", sessionIds: [sessionId] });
				return;
			}
			case "turn-ended": {
				sessions.markUnread(instanceId, { at: Date.now(), reply: update.reply });
				// A session started here that a usage limit or a transient fault stopped is held for its continue.
				const sessionId = sessions.started(instanceId)?.sessionId;
				if (sessionId) autoContinue.turnEnded(sessionId, update.failure);
				broadcasts.rosterChanged();
				return;
			}
			default: {
				const unhandled: never = update;
				return unhandled;
			}
		}
	};
}
