/** The Learning module's tracks, kept in one file the server alone writes, so the page and the agent read the same state. */
import { ReducerFile } from "../fs";
import { applyLearningChanges } from "../learning";
import { parseLearningState } from "../learning-parse";
import { EMPTY_LEARNING, type LearningChange, type LearningState } from "../shared/learning";

/** `state` after all of `changes`; a refused one throws and changes nothing, so a batch reaches the file whole or not at all. */
function applyWhole(state: LearningState, changes: LearningChange[]): LearningState {
	const applied = applyLearningChanges(state, changes);
	if ("error" in applied) throw new Error(applied.error);
	return applied.ok;
}

export class LearningFile extends ReducerFile<LearningState, [LearningChange[]]> {
	constructor(path: string) {
		super(path, { parse: parseLearningState, holds: "a learning state", empty: EMPTY_LEARNING, reduce: applyWhole });
	}
}
