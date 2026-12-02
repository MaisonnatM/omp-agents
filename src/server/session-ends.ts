/**
 * Why each session the dashboard ended stopped: **Archive session**, the session's own `end_session`, the cleanup after its
 * merge, or the idle or memory stop. A file keeps them across restarts, so a past session's header says why it ended. A
 * session that shows up running again loses its entry, so a later stop no one recorded never shows an old cause.
 */
import { JsonFile } from "../fs";
import { isObject } from "../json";
import { END_CAUSES, type EndCause } from "../shared/sessions";

/** The most sessions it remembers; it forgets the oldest past that. */
const KEPT = 500;

interface Saved {
	ends: Array<{ sessionId: string; cause: EndCause }>;
}

const isSaved = (value: unknown): value is Saved =>
	isObject(value) &&
	Array.isArray(value.ends) &&
	value.ends.every((entry: unknown) => isObject(entry) && typeof entry.sessionId === "string" && (END_CAUSES as readonly unknown[]).includes(entry.cause));

export class SessionEnds {
	readonly #file: JsonFile<Saved>;
	readonly #ends: Map<string, EndCause>;
	/** The sessions the last {@link running} call named, so the next one tells which started since. */
	#running = new Set<string>();

	constructor(path: string) {
		this.#file = new JsonFile(path, { parse: value => (isSaved(value) ? value : null), holds: "a list of session ends", onInvalid: "ignore" });
		this.#ends = new Map((this.#file.load()?.ends ?? []).map(({ sessionId, cause }) => [sessionId, cause]));
	}

	of(sessionId: string): EndCause | null {
		return this.#ends.get(sessionId) ?? null;
	}

	record(sessionId: string, cause: EndCause): void {
		this.#ends.delete(sessionId);
		this.#ends.set(sessionId, cause);
		for (const oldest of this.#ends.keys()) {
			if (this.#ends.size <= KEPT) break;
			this.#ends.delete(oldest);
		}
		this.#save();
	}

	/**
	 * The sessions that run now. One that was not running at the last call started again, so its old end no longer says why
	 * it stopped. One that still runs keeps a cause recorded while it shuts down.
	 */
	running(ids: ReadonlySet<string>): void {
		let changed = false;
		for (const id of ids) if (!this.#running.has(id)) changed = this.#ends.delete(id) || changed;
		this.#running = new Set(ids);
		if (changed) this.#save();
	}

	#save(): void {
		this.#file.save({ ends: [...this.#ends].map(([sessionId, cause]) => ({ sessionId, cause })) });
	}
}
