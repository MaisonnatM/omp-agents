/** What each live session's main agent is doing now, from the tool calls of its running turn. */
import { isObject } from "../json";
import { toolSummary } from "../session-entries";

export class TurnActivity {
	/** The latest tool call's one-line summary of each session's running turn, by instance id. */
	readonly #activity = new Map<string, string>();

	/** Session `instanceId` reported main-agent `event`; whether that changed {@link activity}'s answer for it. */
	heard(instanceId: string, event: unknown): boolean {
		if (!isObject(event)) return false;
		const before = this.activity(instanceId);
		switch (event.type) {
			case "agent_start":
			case "agent_end":
				this.#activity.delete(instanceId);
				break;
			case "tool_execution_start": {
				// A call with nothing to tell keeps the last summary, as does the gap between two calls.
				const summary = toolSummary(event.args, event.intent);
				if (summary) this.#activity.set(instanceId, summary);
				break;
			}
			default:
				return false;
		}
		return this.activity(instanceId) !== before;
	}

	/** What session `instanceId`'s running turn does now: its latest tool call's intent, else its most telling argument; `null` before its first call. */
	activity(instanceId: string): string | null {
		return this.#activity.get(instanceId) ?? null;
	}

	forget(instanceId: string): void {
		this.#activity.delete(instanceId);
	}
}
