const NEWLINE = 0x0a;
const decoder = new TextDecoder();
/** How many bytes one step of a read takes, so a large file folds without holding it all or blocking the event loop. */
const CHUNK_BYTES = 8 * 1024 * 1024;
/** How many bytes at the file's start, and before where a fold stopped, tell whether a later process still sees the same file. */
const FINGERPRINT_BYTES = 4096;
/** Lines at least this long have their tool result's `details` cut before parsing; smaller ones parse whole. */
const BULKY_LINE = 64 * 1024;
/** The tools whose result `details` some fold reads: `edit` and `write` for changed files, `artifact` for saved artifacts. */
const DETAILS_READ = /"role":"toolResult","toolCallId":"[^"\\]*","toolName":"(?:edit|write|artifact)"/;
const DETAILS_START = ',"details":{';
const DETAILS_END = '},"isError":';

/**
 * `line` with a large omp tool result's `details` emptied, such as bash's execution trace, which can hold most of a
 * session's bytes and no fold reads; unchanged when it is small, not a tool result, a tool whose details a fold reads,
 * or not laid out as expected. A string in JSON never holds an unescaped quote, so the markers only match keys.
 */
export function withoutBulkyDetails(line: string): string {
	if (line.length < BULKY_LINE || !line.includes('"role":"toolResult"') || DETAILS_READ.test(line)) return line;
	const start = line.indexOf(DETAILS_START);
	const end = line.lastIndexOf(DETAILS_END);
	if (start < 0 || end < start + DETAILS_START.length - 1) return line;
	return `${line.slice(0, start + DETAILS_START.length)}${line.slice(end)}`;
}

const hashOf = (bytes: Uint8Array): string => Bun.hash(bytes).toString(16);

/** Folds a file's lines, in order, each once. */
export interface LineFold {
	applyLine(line: string): void;
}

/** A fold that can write down what it holds, so a later process can resume it without the lines it already folded. */
export interface SavedFold<S = unknown> extends LineFold {
	save(): S;
}

/** Where a fold stopped, just past a newline, and hashes of the bytes that tell whether the same file is still there. */
export interface FoldCheckpoint<S = unknown> {
	offset: number;
	/** Hash of the file's first bytes, up to {@link FINGERPRINT_BYTES} and never past `offset`. */
	head: string;
	/** Hash of the last bytes before `offset`, up to {@link FINGERPRINT_BYTES}. */
	tail: string;
	fold: S;
}

/** What one {@link FoldedFile.read} did. */
export interface FoldRead {
	/** `false` when the file could not be read; the next read starts from the same place. */
	readable: boolean;
	/** The file was shorter than what was already read (rewritten, truncated or deleted), or no longer held the bytes its checkpoint was taken from, so a fresh fold started over from its first line. */
	restarted: boolean;
}

/**
 * A file's lines folded as far as they have been read: each read applies only the complete lines appended since the
 * last one, and a file that shrank is folded again from a fresh fold. A file that does not exist yet reads as empty
 * until it appears.
 */
export class FoldedFile<F extends LineFold> {
	readonly #path: string;
	readonly #chunkBytes: number;
	readonly #create: () => F;
	#fold: F;
	#offset = 0;
	/** The fold restored from a checkpoint, which the first read checks against the file before it resumes at the checkpoint's offset. */
	#resume: Omit<FoldCheckpoint, "fold"> | undefined;
	/** The file's first folded bytes until there are {@link FINGERPRINT_BYTES} of them; then only their hash, `#headHash`. */
	#head = new Uint8Array(0);
	#headHash: string | null = null;
	/** The last folded bytes, up to {@link FINGERPRINT_BYTES}: the checkpoint hashes the bytes the fold read, never ones read again later. */
	#tail = new Uint8Array(0);
	/** The fold moved since its last checkpoint, or since the checkpoint it resumed from. */
	#unsaved = true;
	/** Reads one after another, so two callers never fold the same appended lines twice. */
	#chain: Promise<unknown> = Promise.resolve();

	/**
	 * `create` makes an empty fold: the first one, and a fresh one each time the file shrinks. `chunkBytes` bounds how
	 * much one step of a read holds in memory; a longer line is still read whole. `resume`: a fold restored from
	 * checkpoint `at`, which the first read keeps, at `at.offset`, only when the file still holds the bytes `at` hashed;
	 * else it starts a fresh fold from the first line.
	 */
	constructor(path: string, create: () => F, chunkBytes = CHUNK_BYTES, resume?: { fold: F; at: Omit<FoldCheckpoint, "fold"> }) {
		this.#path = path;
		this.#create = create;
		this.#chunkBytes = chunkBytes;
		this.#fold = resume ? resume.fold : create();
		this.#resume = resume?.at;
	}

	/** The lines read so far, folded; a read that restarts replaces it. */
	get fold(): F {
		return this.#fold;
	}

	/**
	 * Fold the non-empty lines appended since the last read, once the reads asked for before it are done. Only complete
	 * lines: the writer may be halfway through the last one.
	 */
	read(): Promise<FoldRead> {
		const next = this.#chain.then(() => this.#read());
		this.#chain = next.catch(() => {});
		return next;
	}

	/**
	 * Where the fold stands, taken after the reads asked for so far, so its offset and fold agree; `null` when it
	 * has not moved since its last checkpoint or the one it resumed from, or has folded nothing.
	 */
	checkpoint(this: FoldedFile<F & SavedFold>): Promise<FoldCheckpoint | null> {
		const next = this.#chain.then((): FoldCheckpoint | null => {
			if (!this.#unsaved || this.#offset === 0) return null;
			this.#unsaved = false;
			return { offset: this.#offset, head: this.#headHash ?? hashOf(this.#head), tail: hashOf(this.#tail), fold: this.#fold.save() };
		});
		this.#chain = next.catch(() => {});
		return next;
	}

	async #read(): Promise<FoldRead> {
		const file = Bun.file(this.#path);
		const size = await file.stat().then(
			stat => stat.size,
			() => 0,
		);
		let restarted = size < this.#offset;
		if (this.#resume) {
			const at = this.#resume;
			this.#resume = undefined;
			const resumed = size >= at.offset && (await this.#resumeAt(file, at));
			if (resumed === null) {
				this.#resume = at;
				return { readable: false, restarted: false };
			}
			if (resumed) this.#unsaved = false;
			restarted = !resumed;
		}
		if (restarted) this.#start();
		let window = this.#chunkBytes;
		while (this.#offset < size) {
			const stop = Math.min(this.#offset + window, size);
			const bytes = await file
				.slice(this.#offset, stop)
				.bytes()
				.catch(() => null);
			if (!bytes) return { readable: false, restarted };
			const end = bytes.lastIndexOf(NEWLINE) + 1;
			if (end === 0) {
				// No complete line yet: a line longer than the window grows it; at the end of the file it waits for the writer.
				if (stop === size) break;
				window += this.#chunkBytes;
				continue;
			}
			const folded = bytes.subarray(0, end);
			this.#fingerprint(folded);
			this.#offset += end;
			this.#unsaved = true;
			window = this.#chunkBytes;
			for (const line of decoder.decode(folded).split("\n")) if (line) this.#fold.applyLine(line);
		}
		return { readable: true, restarted };
	}

	/** A fresh fold from the first line. */
	#start(): void {
		this.#offset = 0;
		this.#fold = this.#create();
		this.#head = new Uint8Array(0);
		this.#headHash = null;
		this.#tail = new Uint8Array(0);
		this.#unsaved = true;
	}

	/** Whether the file still holds the bytes checkpoint `at` hashed, and if so the fold resumes at its offset; `null` when it could not be read. */
	async #resumeAt(file: Bun.BunFile, at: Omit<FoldCheckpoint, "fold">): Promise<boolean | null> {
		const span = Math.min(FINGERPRINT_BYTES, at.offset);
		const [head, tail] = await Promise.all([file.slice(0, span).bytes(), file.slice(at.offset - span, at.offset).bytes()]).catch(() => [null, null]);
		if (!head || !tail) return null;
		if (head.length !== span || tail.length !== span || hashOf(head) !== at.head || hashOf(tail) !== at.tail || tail[span - 1] !== NEWLINE) return false;
		this.#offset = at.offset;
		if (span === FINGERPRINT_BYTES) this.#headHash = at.head;
		else this.#head = head;
		this.#tail = tail;
		return true;
	}

	/** Keep the first and the last {@link FINGERPRINT_BYTES} of the bytes folded so far, with `folded` the next ones. */
	#fingerprint(folded: Uint8Array): void {
		if (this.#headHash === null) {
			const head = new Uint8Array(Math.min(FINGERPRINT_BYTES, this.#head.length + folded.length));
			head.set(this.#head);
			head.set(folded.subarray(0, head.length - this.#head.length), this.#head.length);
			if (head.length === FINGERPRINT_BYTES) {
				this.#headHash = hashOf(head);
				this.#head = new Uint8Array(0);
			} else this.#head = head;
		}
		const keep = Math.min(FINGERPRINT_BYTES, this.#tail.length + folded.length);
		const tail = new Uint8Array(keep);
		const fromFolded = Math.min(keep, folded.length);
		tail.set(this.#tail.subarray(this.#tail.length - (keep - fromFolded)));
		tail.set(folded.subarray(folded.length - fromFolded), keep - fromFolded);
		this.#tail = tail;
	}
}

/**
 * Runs a file's reads one after another, in the order they were asked for, with the tasks queued behind them. Pokes
 * that arrive before a queued read starts share it, so a burst of watcher events costs one read.
 */
export class ReadQueue {
	readonly #read: () => Promise<void>;
	#chain: Promise<void> = Promise.resolve();
	#readQueued = false;

	/** A read that fails is dropped; the next poke reads again. */
	constructor(read: () => Promise<void>) {
		this.#read = read;
	}

	poke(): void {
		if (this.#readQueued) return;
		this.#readQueued = true;
		this.#chain = this.#chain.then(() => {
			this.#readQueued = false;
			return this.#read().catch(() => {});
		});
	}

	/** Run `task` once every read asked for so far is done. */
	after(task: () => void): void {
		this.#chain = this.#chain.then(task);
	}
}
