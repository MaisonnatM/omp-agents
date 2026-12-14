/**
 * What an agent's request to the Learning module changes. A session's `learning` tool leaves one request per call:
 * the session's id and one change. Removing a track, a source, or a mistake, and renaming or archiving a track, are the
 * user's to make on the page. A mistake's edit names its id and only the fields it changes, merged over the mistake as
 * it stands when the request applies, so two sessions' edits of different fields both land.
 */
import { isObject, type Parsed } from "./json";
import { applyLearning, learningRefusal } from "./learning";
import { parseLearningChange, parseLearningMistake } from "./learning-parse";
import type { LearningChange, LearningState } from "./shared/learning";

type Refusal = { error: string };

/** A change an agent may ask for: any the page makes but the user's own, with a mistake's edit as its changed fields. */
export type AgentLearningChange =
	| Exclude<LearningChange, { op: "edit-mistake" | "edit-track" | "remove-track" | "remove-source" | "remove-mistake" }>
	| { op: "edit-mistake"; trackId: string; id: string; fields: Record<string, unknown> };

export interface AgentLearningRequest {
	sessionId: string;
	change: AgentLearningChange;
}

/** Why an agent may not make each change only the page makes. */
const PAGE_ONLY: Record<"edit-track" | "remove-track" | "remove-source" | "remove-mistake", string> = {
	"edit-track": "renaming or archiving a track is the user's to do on the Learning page",
	"remove-track": "removing a track is the user's to do on the Learning page",
	"remove-source": "removing a source is the user's to do on the Learning page",
	"remove-mistake": "removing a mistake is the user's to do on the Learning page; set its outcome instead",
};

/** The change `value` asks for, as the request keeps it and as the state applies it, or why an agent may not make it. */
function agentChange(state: LearningState, value: unknown): Parsed<{ change: AgentLearningChange; applies: LearningChange }, Refusal> {
	if (!isObject(value)) return { error: "change must be an object" };
	if (value.op === "edit-mistake") {
		const { trackId, id, fields } = value;
		if (typeof trackId !== "string" || typeof id !== "string") return { error: "an edit-mistake gives the trackId and the id of the mistake" };
		if (!isObject(fields) || Array.isArray(fields)) return { error: "fields must be an object" };
		const stored = state.tracks.find(track => track.id === trackId)?.mistakes.find(mistake => mistake.id === id);
		if (stored === undefined) return { error: `no mistake has id ${id} on track ${trackId}` };
		const mistake = parseLearningMistake({ ...stored, ...fields, id });
		if ("error" in mistake) return mistake;
		return { ok: { change: { op: "edit-mistake", trackId, id, fields }, applies: { op: "edit-mistake", trackId, mistake: mistake.ok } } };
	}
	const parsed = parseLearningChange(value);
	if ("error" in parsed) return parsed;
	const change = parsed.ok;
	switch (change.op) {
		case "edit-track":
		case "remove-track":
		case "remove-source":
		case "remove-mistake":
			return { error: PAGE_ONLY[change.op] };
		case "edit-mistake":
			// Read above, before the parse, as the fields it changes; a whole mistake never reaches here.
			return { error: "an edit-mistake gives the mistake's id and the fields it changes" };
		default:
			return { ok: { change, applies: change } };
	}
}

/** The changes the request `value` makes to `state`, and the state they leave, or why it makes none. */
export function agentLearningChanges(state: LearningState, value: unknown): Parsed<{ request: AgentLearningRequest; changes: LearningChange[]; state: LearningState }, Refusal> {
	if (!isObject(value)) return { error: "a learning request must be an object" };
	const { sessionId } = value;
	if (typeof sessionId !== "string" || sessionId === "") return { error: "a learning request must name the session that left it" };
	const change = agentChange(state, value.change);
	if ("error" in change) return change;
	const why = learningRefusal(state, change.ok.applies);
	if (why !== null) return { error: why };
	return { ok: { request: { sessionId, change: change.ok.change }, changes: [change.ok.applies], state: applyLearning(state, change.ok.applies) } };
}

/** `state` with the requests `values` waiting in the inbox applied in order, each one the state refuses left out. */
export const withAgentChanges = (state: LearningState, values: unknown[]): LearningState =>
	values.reduce<LearningState>((current, value) => {
		const result = agentLearningChanges(current, value);
		return "ok" in result ? result.ok.state : current;
	}, state);
