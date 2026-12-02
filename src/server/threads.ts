/** The threads started here, and what each holds, which every page shows under the reply each started on. */
import { type SavedSession, threadReplies } from "../omp/sessions";
import type { ThreadLink, ThreadSummary } from "../shared/threads";
import { ThreadsFile } from "./threads-file";

export class Threads {
	readonly #file: ThreadsFile;
	readonly #savedOf: (sessionId: string) => SavedSession | null;
	readonly #onChange: () => void;
	/** Each thread's replies as its file held them when it was last read, with the time that file was written then, by thread session id. */
	readonly #replies = new Map<string, { modifiedAt: number; replies: number }>();
	#list: ThreadSummary[];

	/**
	 * `path`: the links' file. `savedOf`: a session's listed file, `null` while it is not listed. `onChange` runs once
	 * the summaries changed, so the pages hear them.
	 */
	constructor(path: string, savedOf: (sessionId: string) => SavedSession | null, onChange: () => void) {
		this.#file = new ThreadsFile(path);
		this.#savedOf = savedOf;
		this.#onChange = onChange;
		this.#list = this.#summaries();
	}

	/** Every thread, in the order they started. */
	get list(): readonly ThreadSummary[] {
		return this.#list;
	}

	/** Whether session `sessionId` is a thread. */
	has(sessionId: string): boolean {
		return this.#file.value.some(link => link.sessionId === sessionId);
	}

	/** Links a thread that just started to its reply. */
	record(link: ThreadLink): void {
		if (!this.#file.apply(link)) return;
		this.#list = this.#summaries();
		this.#onChange();
	}

	/** Reads the threads' files again: counts the replies of each whose file changed since it was last read. */
	async refresh(): Promise<void> {
		for (const link of this.#file.value) {
			const saved = this.#savedOf(link.sessionId);
			if (!saved || this.#replies.get(link.sessionId)?.modifiedAt === saved.modifiedAt) continue;
			// A file omp is writing reads again on its next change.
			const replies = await threadReplies(saved.path, link.anchorEntryId).catch(() => null);
			if (replies !== null) this.#replies.set(link.sessionId, { modifiedAt: saved.modifiedAt, replies });
		}
		const next = this.#summaries();
		if (JSON.stringify(next) === JSON.stringify(this.#list)) return;
		this.#list = next;
		this.#onChange();
	}

	#summaries(): ThreadSummary[] {
		return this.#file.value.map(link => ({
			...link,
			replies: this.#replies.get(link.sessionId)?.replies ?? 0,
			lastActivityAt: this.#savedOf(link.sessionId)?.lastMessageAt ?? null,
		}));
	}
}
