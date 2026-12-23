/** What a session that stopped on its own still asks of you, read from the end of its file, so the Inbox keeps the request. */
import { isObject, str } from "./json";
import { endedTurn } from "./live-session";
import { tailEntries, toolCallsOf } from "./session-entries";
import type { LeftRequest } from "./shared/sessions";
import { requestIn } from "./shared/transcript";
import { isUserPrompt } from "./transcript";
import { askTitle } from "./user-requests";

/** The question of the `ask` call session file `sessionFile` ends on with no answer, as an interruption leaves it; `null` for none. */
function openQuestion(sessionFile: string): string | null {
	const answered = new Set<string>();
	for (const entry of tailEntries(sessionFile)) {
		if (entry.type === "custom_message" && isUserPrompt(entry)) return null;
		if (entry.type !== "message" || !isObject(entry.message)) continue;
		const { message } = entry;
		if (isUserPrompt(message)) return null;
		if (message.role === "toolResult") {
			const callId = str(message.toolCallId);
			if (callId !== undefined) answered.add(callId);
		}
		if (message.role !== "assistant") continue;
		const call = toolCallsOf(message).find(({ id, name }) => name === "ask" && !answered.has(id));
		return call ? askTitle(call.args) : null;
	}
	return null;
}

/** What the last turn of session file `sessionFile` asks of you: its unanswered question, else what its reply asks; `null` when it asks nothing or the file is unreadable. */
export function leftRequest(sessionFile: string): LeftRequest | null {
	const turn = endedTurn(sessionFile);
	if (!turn) return null;
	const text = openQuestion(sessionFile) ?? (turn.reply === null ? null : requestIn(turn.reply));
	return text === null ? null : { at: turn.at, text };
}
