/**
 * The focus file `heavy.py` reads: the session ids of the live sessions this server's windows show, one per line. A
 * heavy command one of those sessions runs counts as one a person waits on, so it skips the load wait and may take the
 * reserved slot.
 */
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { atomicWriteTextSync } from "../fs";
import { errorText } from "../json";
import { tmpdir } from "node:os";

/** `heavy.py`'s directory: `OMP_HEAVY_DIR`, by default `/tmp/omp-heavy-<uid>`. */
export const heavyDir = (): string => process.env.OMP_HEAVY_DIR || (process.platform === "win32" ? join(tmpdir(), "omp-heavy") : `/tmp/omp-heavy-${process.getuid?.()}`);

/** The focus file of the server on `port`, in {@link heavyDir}. */
export const focusFile = (port: number): string => join(heavyDir(), `focused-${port}`);

export class HeavyFocus {
	readonly #path: string;
	readonly #runs: (sessionId: string) => boolean;
	/** What the file holds, `null` before the first write and after {@link close}. */
	#written: string | null = null;

	/** `runs` tells whether some live omp of the registry runs conversation `sessionId`. */
	constructor(path: string, runs: (sessionId: string) => boolean) {
		this.#path = path;
		this.#runs = runs;
	}

	/** Make the file list those of `sessionIds`, the conversations some window shows, that a live omp runs; an unchanged list writes nothing. */
	show(sessionIds: Iterable<string>): void {
		const text = [...sessionIds]
			.filter(this.#runs)
			.sort()
			.map(id => `${id}\n`)
			.join("");
		if (text === this.#written) return;
		try {
			mkdirSync(dirname(this.#path), { recursive: true });
			atomicWriteTextSync(this.#path, text);
			this.#written = text;
		} catch (err) {
			// The views keep streaming without it; the next change tries again.
			console.warn(`omp-agents: could not write ${this.#path}: ${errorText(err)}`);
		}
	}

	/** Remove the file, so no session counts as shown once this server is gone. */
	close(): void {
		rmSync(this.#path, { force: true });
		this.#written = null;
	}
}
