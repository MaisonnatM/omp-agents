/**
 * Why each session the dashboard ended stopped: **End session**, the session's own `end_session`, the cleanup after its
 * merge, or the idle or memory stop. A file keeps them across restarts, so Past says why a session is there. A session that
 * runs again loses its entry, so a later stop no one recorded never shows an old cause.
 */
import { JsonFile } from "../fs";
import { isObject } from "../json";
import { END_CAUSES, type EndCause, type SessionEnd } from "../shared/sessions";

/** The most sessions it remembers; it forgets the oldest past that. */
const KEPT = 500;

interface Saved {
	ends: Array<{ sessionId: string } & SessionEnd>;
}

const isSaved = (value: unknown): value is Saved =>
	isObject(value) &&
	Array.isArray(value.ends) &&
	value.ends.every(
		(entry: unknown) =>
			isObject(entry) && typeof entry.sessionId === "string" && (END_CAUSES as readonly unknown[]).includes(entry.cause) && typeof entry.at === "number",
	);

export class SessionEnds {
	readonly #file: JsonFile<Saved>;
	readonly #ends: Map<string, SessionEnd>;

	constructor(path: string) {
		this.#file = new JsonFile(path, { parse: value => (isSaved(value) ? value : null), holds: "a list of session ends", onInvalid: "ignore" });
		this.#ends = new Map((this.#file.load()?.ends ?? []).map(({ sessionId, cause, at }) => [sessionId, { cause, at }]));
	}

	of(sessionId: string): SessionEnd | null {
		return this.#ends.get(sessionId) ?? null;
	}

	record(sessionId: string, cause: EndCause, at: number): void {
		this.#ends.delete(sessionId);
		this.#ends.set(sessionId, { cause, at });
		for (const oldest of this.#ends.keys()) {
			if (this.#ends.size <= KEPT) break;
			this.#ends.delete(oldest);
		}
		this.#save();
	}

	/** The sessions `running` names run again, so the end each had no longer says why it stopped. */
	forget(running: Iterable<string>): void {
		let changed = false;
		for (const id of running) changed = this.#ends.delete(id) || changed;
		if (changed) this.#save();
	}

	#save(): void {
		this.#file.save({ ends: [...this.#ends].map(([sessionId, end]) => ({ sessionId, ...end })) });
	}
}
