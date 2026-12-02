/** Answers kept by key for a time to live. A failure is not kept, so the next `get` asks again. */
export interface Cache<T> {
	/** The kept answer for `key`, else `load()`'s. `fresh` skips the kept answer. */
	get(key: string, load: () => Promise<T>, fresh?: boolean): Promise<T>;
	drop(key: string): void;
	/** Forget every kept answer whose key `matches`. */
	dropWhere(matches: (key: string) => boolean): void;
}

/**
 * A {@link Cache} that keeps answers for `ttlMs`, so that several tabs and quick switches share one query. An answer
 * past `ttlMs` by the clock is never served as fresh, which holds across a machine's sleep, and each answer also leaves on its
 * own timer, so a key nobody asks for again does not hold its answer.
 * For `staleMs` after that, `get` answers at once with the kept answer while one load replaces it, and a failed load keeps it.
 */
export function createCache<T>(ttlMs = 30_000, staleMs = 0): Cache<T> {
	type Entry = { at: number; answer: Promise<T>; expiry: Timer; reload?: Promise<void> };
	const entries = new Map<string, Entry>();
	const forget = (key: string): void => {
		clearTimeout(entries.get(key)?.expiry);
		entries.delete(key);
	};
	const keep = (key: string, answer: Promise<T>): Promise<T> => {
		forget(key);
		const entry: Entry = { at: Date.now(), answer, expiry: setTimeout(() => entries.delete(key), ttlMs + staleMs).unref() };
		entries.set(key, entry);
		answer.catch(() => entries.get(key) === entry && forget(key));
		return answer;
	};
	return {
		get(key, load, fresh = false) {
			const hit = fresh ? undefined : entries.get(key);
			const age = hit ? Date.now() - hit.at : Number.POSITIVE_INFINITY;
			if (hit && age < ttlMs) return hit.answer;
			if (hit && age < ttlMs + staleMs) {
				hit.reload ??= load().then(
					answer => void (entries.get(key) === hit && keep(key, Promise.resolve(answer))),
					() => void (hit.reload = undefined),
				);
				return hit.answer;
			}
			return keep(key, load());
		},
		drop: forget,
		dropWhere(matches) {
			for (const key of entries.keys()) if (matches(key)) forget(key);
		},
	};
}
