/**
 * The scheduled sends, kept in `scheduled.json` as `{ sends }`, soonest first.
 * Servers on different ports share the file, so each change holds its ownership lock through reload and persistence.
 */
import { ReducerFile } from "../fs";
import { isObject, isSafeInteger, parseAll } from "../json";
import { applyScheduled, type ContinueChange, parseScheduledSpec, type ScheduledChange, type ScheduledSend, type ScheduledState } from "../shared/scheduled";

/** What changes the file: a page's edit, or the server's own of a continue. */
type FileChange = Exclude<ScheduledChange, { op: "send-now" }> | ContinueChange;

function parseState(value: unknown): ScheduledState | null {
	if (!isObject(value)) return null;
	if (value.phase === "waiting") return { phase: "waiting" };
	if (value.phase === "sending") return value.reaching === true ? { phase: "sending", reaching: true } : { phase: "sending" };
	return value.phase === "failed" && typeof value.error === "string" && isSafeInteger(value.at) ? { phase: "failed", error: value.error, at: value.at } : null;
}

function parseSend(value: unknown): ScheduledSend | null {
	if (!isObject(value) || !isSafeInteger(value.createdAt)) return null;
	const spec = parseScheduledSpec(value);
	const state = parseState(value.state);
	return spec && state && { ...spec.ok, createdAt: value.createdAt, state };
}

export class ScheduledFile extends ReducerFile<ScheduledSend[], [change: FileChange, now: number]> {
	constructor(path: string) {
		super(path, {
			parse: value => (isObject(value) ? parseAll(value.sends, parseSend) : null),
			toJson: sends => ({ sends }),
			holds: "a list of scheduled sends",
			empty: [],
			reduce: applyScheduled,
			shared: true,
		});
	}

	/** Persists `sending` before returning the send, or `null` if gone or already claimed; a failed write throws. */
	claim(id: string): ScheduledSend | null {
		const claimed = this.#setState(id, ({ state, target }) => {
			if (state.phase === "sending") return null;
			return target.kind === "start" ? { phase: "sending" } : { phase: "sending", reaching: true };
		});
		return claimed ? this.value.find(send => send.id === id)! : null;
	}

	/** Persists that the session of claimed send `id` is about to hear it, or answers `false` when another server took the send back meanwhile, so only that server sends it. */
	reached(id: string): boolean {
		return this.#setState(id, ({ state }) => (state.phase === "sending" && state.reaching ? { phase: "sending" } : null));
	}

	/** Lets send `id`, cut off before its session heard it, wait again; `false` when the session may have heard it. */
	requeue(id: string): boolean {
		return this.#setState(id, ({ state }) => (state.phase === "sending" && state.reaching ? { phase: "waiting" } : null));
	}

	/** Drops send `id`, which reached its session. */
	sent(id: string): void {
		this.update(sends => (sends.some(send => send.id === id) ? sends.filter(send => send.id !== id) : sends));
	}

	/** Records why send `id` did not send; it stays until it is sent again or dismissed. */
	failed(id: string, error: string, at: number): void {
		this.#setState(id, () => ({ phase: "failed", error, at }));
	}

	/** Gives send `id` the state `next` answers, unless that is `null` or the send is gone; whether it changed. */
	#setState(id: string, next: (send: ScheduledSend) => ScheduledState | null): boolean {
		return this.update(sends => {
			const index = sends.findIndex(send => send.id === id);
			const send = sends[index];
			const state = send ? next(send) : null;
			return send && state ? sends.with(index, { ...send, state }) : sends;
		});
	}
}
