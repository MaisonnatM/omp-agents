/**
 * The terminal sessions the dashboard could only watch: their room granted it no control. The roster hides them while
 * they run, and the past list leaves them out once they end. A file keeps them across restarts.
 */
import { JsonFile } from "../fs";
import { isObject } from "../json";

/** The most sessions it remembers; it forgets the oldest past that. */
const KEPT = 500;

interface Saved {
	sessionIds: string[];
}

const isSaved = (value: unknown): value is Saved => isObject(value) && Array.isArray(value.sessionIds) && value.sessionIds.every(id => typeof id === "string");

export class WatchedSessions {
	readonly #file: JsonFile<Saved>;
	readonly #ids: Set<string>;

	constructor(path: string) {
		this.#file = new JsonFile(path, { parse: value => (isSaved(value) ? value : null), holds: "a list of watched session ids", onInvalid: "ignore" });
		this.#ids = new Set(this.#file.load()?.sessionIds ?? []);
	}

	has(sessionId: string): boolean {
		return this.#ids.has(sessionId);
	}

	/** Remember `sessionIds`, which run now as watch-only sessions. */
	note(sessionIds: Iterable<string>): void {
		let changed = false;
		for (const id of sessionIds) {
			if (this.#ids.has(id)) continue;
			this.#ids.add(id);
			changed = true;
		}
		if (!changed) return;
		for (const oldest of this.#ids) {
			if (this.#ids.size <= KEPT) break;
			this.#ids.delete(oldest);
		}
		this.#file.save({ sessionIds: [...this.#ids] });
	}
}
