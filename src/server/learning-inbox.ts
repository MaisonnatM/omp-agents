/**
 * The requests omp's `learning` tool leaves for the Learning module, one JSON file per call in a directory, so the
 * server stays the only writer of `learning.json` and a session can save a mistake while the dashboard is down. Each
 * file is resolved against the state as it applies, by `agentLearningChanges`, so a mistake's edit merges its fields
 * over the mistake as it stands then, and one the state would refuse is set aside whole with the reason. A file is
 * deleted only once `apply` says its changes reached `learning.json`, and stays for the next drain otherwise.
 */
import { agentLearningChanges } from "../learning-agent";
import type { LearningChange, LearningState } from "../shared/learning";
import { type InboxOptions, JsonInboxDir } from "./json-inbox";

export class LearningInbox extends JsonInboxDir<LearningChange[]> {
	constructor(dir: string, state: () => LearningState, apply: (changes: LearningChange[]) => boolean, options?: InboxOptions) {
		super(
			dir,
			{
				parse(_name, value) {
					const result = agentLearningChanges(state(), value);
					return "ok" in result ? { item: result.ok.changes } : { invalid: result.error };
				},
				apply,
			},
			options,
		);
	}
}
