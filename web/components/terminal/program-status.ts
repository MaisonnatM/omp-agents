/** The dot and the words a terminal tab shows for its program's root status, which `parseProgramStatus` in `src/shared/program-status.ts` reads. */
import type { ProgramBlockedKind, ProgramState, TabProgramStatus } from "../../../src/shared/program-status";
import type { RowStatus } from "../../attention";

/** The most of a message the tab's tooltip and label show. */
const MAX_SHOWN_MSG = 200;


/** The dot a terminal tab draws for its program's `state`: none when idle, a finished one reads unread until you look. */
export function programDotStatus(state: ProgramState): RowStatus | null {
	switch (state) {
		case "working":
			return "working";
		case "done":
			return "unread";
		case "blocked":
		case "error":
			return "needs-input";
		case "idle":
			return null;
		default: {
			const unhandled: never = state;
			return unhandled;
		}
	}
}

const STATE_WORDS: Record<ProgramState, string> = { idle: "Idle", working: "Working", done: "Done", blocked: "Blocked", error: "Error" };
const KIND_WORDS: Record<ProgramBlockedKind, string> = { permission: "asks permission", question: "asks a question", auth: "needs sign-in" };

/** The status in words for the tab's tooltip and label, such as "Working · Syncing · 40%", its message cut to 200 characters. */
export function programStatusSummary(status: TabProgramStatus): string {
	const parts = [STATE_WORDS[status.state]];
	if (status.kind) parts.push(KIND_WORDS[status.kind]);
	if (status.msg) parts.push(status.msg.length > MAX_SHOWN_MSG ? `${status.msg.slice(0, MAX_SHOWN_MSG - 1)}…` : status.msg);
	if (status.progress !== undefined) parts.push(`${status.progress}%`);
	return parts.join(" · ");
}
