/**
 * Incremental reader of one omp JSONL transcript (a session or a subagent): it
 * folds each appended line into a {@link Transcript} and a {@link Work}. The
 * server pokes it when its file changes.
 */
import { FoldedFile, ReadQueue, withoutBulkyDetails } from "./line-reader";
import { formatOf } from "./session-formats";
import type { TextAppend } from "./shared/protocol";
import type { ChangedFile, Item } from "./shared/transcript";
import { Transcript } from "./transcript";
import { Work } from "./work";

/** Streamed text arrives as one update per token; its updates are published at most this often. */
const PUBLISH_WINDOW_MS = 50;

/** Whether a message is still being written, so that another update of it is likely to follow within the window. */
const inFlux = (item: Item): boolean =>
	((item.kind === "assistant" || item.kind === "thinking") && item.streaming) || (item.kind === "tool" && item.status === "running");

/**
 * How `item` extends `sent`, the copy of it the page last got, when only its text grew at the end: then the page gets
 * the new text alone, not the whole item again, so a long streamed reply costs its length once instead of once per flush.
 */
function appendOf(sent: Item | undefined, item: Item): TextAppend | null {
	if (!sent || sent.at !== item.at) return null;
	if (item.kind === "assistant" && sent.kind === "assistant") {
		const same = sent.streaming === item.streaming && sent.entryId === item.entryId && sent.suggestions.length === item.suggestions.length && sent.suggestions.every((suggestion, i) => suggestion === item.suggestions[i]);
		if (!same) return null;
	} else if (!(item.kind === "thinking" && sent.kind === "thinking" && sent.streaming === item.streaming)) return null;
	if (item.text.length <= sent.text.length || !item.text.startsWith(sent.text)) return null;
	return { id: item.id, from: sent.text.length, text: item.text.slice(sent.text.length) };
}

class TailFold {
	readonly transcript = new Transcript();
	readonly work = new Work();
	/** The items the lines applied since the last {@link takeChanged} touched. */
	#changed: Item[] = [];
	readonly #decode: (line: string) => unknown[];

	constructor(decode: (line: string) => unknown[]) {
		this.#decode = decode;
	}

	applyLine(line: string): void {
		for (const entry of this.#decode(withoutBulkyDetails(line))) {
			this.#changed.push(...this.transcript.applyEntry(entry));
			this.work.applyEntry(entry);
		}
	}

	takeChanged(): Item[] {
		const changed = this.#changed;
		this.#changed = [];
		return changed;
	}
}

/** Publishes the changes of a transcript's {@link TailFold}, which a {@link FoldedFile} keeps up to date. */
export class FileTail {
	readonly path: string;
	readonly #file: FoldedFile<TailFold>;
	#loaded = false;
	readonly #reads = new ReadQueue(() => this.#read());
	/** Changes held back for the window, by item id; a later version of an item replaces the earlier one in place. */
	#pending = new Map<string, Item>();
	#window: Timer | undefined;
	/** The last copy the page got of each item still in flux, by id, which the next flush sends only the added text of. */
	readonly #sent = new Map<string, Item>();
	#closed = false;
	/** When {@link live} last asked for a read, from `performance.now()`. */
	#livePokedAt = -Infinity;
	readonly #emit: (reset: boolean, items: Item[], removed: string[], appends: TextAppend[]) => void;
	readonly #emitWork: (reset: boolean, files: ChangedFile[]) => void;

	/** `emit` gets the items each change touched, the ids of those it removed, and the text added to items still streaming. `emitWork` gets every changed file once the first read finishes, then the files each later read changed. */
	constructor(path: string, emit: (reset: boolean, items: Item[], removed: string[], appends: TextAppend[]) => void, emitWork: (reset: boolean, files: ChangedFile[]) => void) {
		this.path = path;
		const { decode } = formatOf(path);
		this.#file = new FoldedFile(path, () => new TailFold(decode));
		this.#emit = emit;
		this.#emitWork = emitWork;
	}

	get transcript(): Transcript {
		return this.#file.fold.transcript;
	}

	/** The transcript as a page that joins now gets it: each item still in flux as last sent, so the appends that follow it line up. */
	snapshot(): Item[] {
		return this.transcript.items().map(item => this.#sent.get(item.id) ?? item);
	}

	get loaded(): boolean {
		return this.#loaded;
	}

	/** The changed files, as of the last read. */
	get files(): ChangedFile[] {
		return this.#file.fold.work.files();
	}

	/** Read what was appended since the last read. Calls that arrive before a queued read starts share it. */
	poke(): void {
		if (!this.#closed) this.#reads.poke();
	}

	/** Stops publishing: drops what the window held back, and ignores a read still in flight and every later poke or live update. */
	close(): void {
		this.#closed = true;
		this.#discardPending();
	}

	/**
	 * Apply live state (an agent event, a note) once the file is read up to now, so a message the file already settled
	 * is never overwritten by its stale live copy. Within the publish window of the last read it asked for, a later event,
	 * such as the next streamed token, waits for that read and asks for none: a message reaches the file only once it
	 * ends, the watcher pokes for that write, and the file's copy replaces the live one.
	 */
	live(apply: (transcript: Transcript) => Item[]): void {
		if (this.#closed) return;
		const now = performance.now();
		if (now - this.#livePokedAt >= PUBLISH_WINDOW_MS) {
			this.#livePokedAt = now;
			this.poke();
		}
		this.#reads.after(() => this.#publish(apply(this.transcript)));
	}

	/**
	 * Publish what `changed`, and whatever it held back before, unless only items still in flux changed: those wait out
	 * the window. A message that finishes, a tool that ends, a prompt, a notice, or an item that leaves publishes at once
	 * with them, so the final state is never delayed. Items an older one went ahead of publish at once as well: a delta
	 * replaces an item in place and appends a new one, so they leave and come back after it, in their new order.
	 */
	#publish(changed: Item[]): void {
		if (this.#closed) return;
		const displaced = this.transcript.takeDisplaced();
		const removed = this.transcript.takeRemoved();
		for (const id of removed) this.#pending.delete(id);
		for (const item of changed) this.#pending.set(item.id, item);
		if (displaced.length > 0) {
			for (const item of displaced) this.#pending.delete(item.id);
			this.#flush([...removed, ...displaced.map(item => item.id)], displaced);
		} else if (this.#pending.size === 0 && removed.length === 0) return;
		else if (removed.length === 0 && changed.every(inFlux)) this.#window ??= setTimeout(() => this.#flush([], []), PUBLISH_WINDOW_MS);
		else this.#flush(removed, []);
	}

	/** Publish what the window held back, then `displaced` in order, and the ids in `removed`, which the page drops first. */
	#flush(removed: string[], displaced: Item[]): void {
		const items: Item[] = [];
		const appends: TextAppend[] = [];
		for (const item of this.#pending.values()) {
			const append = appendOf(this.#sent.get(item.id), item);
			if (append) appends.push(append);
			else items.push(item);
			this.#remember(item);
		}
		for (const id of removed) this.#sent.delete(id);
		for (const item of displaced) this.#remember(item);
		this.#discardPending();
		this.#emit(false, [...items, ...displaced], removed, appends);
	}

	/** Keep the page's copy of `item` while it is in flux; a finished item is sent whole from then on. */
	#remember(item: Item): void {
		if (inFlux(item)) this.#sent.set(item.id, item);
		else this.#sent.delete(item.id);
	}

	#discardPending(): void {
		clearTimeout(this.#window);
		this.#window = undefined;
		this.#pending.clear();
	}

	async #read(): Promise<void> {
		const { readable, restarted } = await this.#file.read();
		// Rewritten in place (omp rewrites a file on some migrations): the fold started over, and so does what was published.
		if (restarted) {
			this.#discardPending();
			this.#loaded = false;
		}
		// Unreadable for now: the next poke retries from the same offset.
		if (!readable || this.#closed) return;
		const fold = this.#file.fold;
		const changed = fold.takeChanged();
		const changedFiles = fold.work.takeChanged();
		if (!this.#loaded) {
			this.#loaded = true;
			this.#discardPending();
			this.#sent.clear();
			this.transcript.takeDisplaced();
			this.transcript.takeRemoved();
			const items = this.transcript.items();
			for (const item of items) this.#remember(item);
			this.#emit(true, items, [], []);
			this.#emitWork(true, this.files);
		} else {
			this.#publish(changed);
			if (changedFiles.length > 0) this.#emitWork(false, changedFiles);
		}
	}
}
