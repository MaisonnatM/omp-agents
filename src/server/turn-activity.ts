/** What each live session's main agent is doing now, and since when its running turn works, from the events of that turn. */
import { isObject } from "../json";
import { toolSummary } from "../session-entries";

export class TurnActivity {
	/** The latest tool call's one-line summary of each session's running turn, by instance id. */
	readonly #activity = new Map<string, string>();
	/** When each session's running turn started, in ms since the epoch, by instance id. */
	readonly #startedAt = new Map<string, number>();

	/** Session `instanceId` reported main-agent `event` at `now`; whether that changed {@link activity}'s or {@link startedAt}'s answer for it. */
	heard(instanceId: string, event: unknown, now = Date.now()): boolean {
		if (!isObject(event)) return false;
		const before = this.activity(instanceId);
		const startedBefore = this.startedAt(instanceId);
		switch (event.type) {
			case "agent_start":
				this.#activity.delete(instanceId);
				this.#startedAt.set(instanceId, now);
				break;
			case "agent_end":
				this.forget(instanceId);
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
		return this.activity(instanceId) !== before || this.startedAt(instanceId) !== startedBefore;
	}

	/** What session `instanceId`'s running turn does now: its latest tool call's intent, else its most telling argument; `null` before its first call. */
	activity(instanceId: string): string | null {
		return this.#activity.get(instanceId) ?? null;
	}

	/** When session `instanceId`'s running turn started; `null` between turns, or when this server did not hear the turn start. */
	startedAt(instanceId: string): number | null {
		return this.#startedAt.get(instanceId) ?? null;
	}

	forget(instanceId: string): void {
		this.#activity.delete(instanceId);
		this.#startedAt.delete(instanceId);
	}
}
