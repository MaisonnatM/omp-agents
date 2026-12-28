import { lstatSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { type BranchEntry, jobEnds, movedToBackground, type Proof, type ToolRun } from "./runs";

/**
 * Which tool calls ran alone, from their call to their result: a call made while another awaits its result, or one beside which another is
 * made, may have read files another changed and put back before it ended, so its unchanged fingerprint shows nothing.
 */
export class SoloCalls {
	#waiting = new Set<string>();
	#alone = new Set<string>();

	/** Records the call `id`, which every call still awaiting its result now overlaps. */
	called(id: string): void {
		this.#alone.clear();
		if (this.#waiting.size === 0) this.#alone.add(id);
		this.#waiting.add(id);
	}

	/** Records the result of `id`, and whether no other call overlapped it. */
	answered(id: string): boolean {
		this.#waiting.delete(id);
		return this.#alone.delete(id);
	}

	/** Records the end of a prompt's run, after which no call awaits its result, even one interrupted before it returned one. */
	ended(): void {
		this.#waiting.clear();
		this.#alone.clear();
	}
}

/**
 * The check commands called beside each tool call, so a `ship_stage` call can name the checks whose results it cannot have read. omp runs
 * every `tool_call` hook of a batch before it runs any of its calls, and on Cursor each call's hook as the call starts, so a batch is the calls
 * made with no result between them. `turn_end` marks no batch: on Cursor one turn runs the whole prompt.
 */
export class CheckBatches {
	#batch = new Map<string, string>();
	#batchOf = new Map<string, ReadonlyMap<string, string>>();
	#pending = new Map<string, string>();
	#answered = false;

	/** Records the call `id` and `check`, the line of the check it runs, if it runs one. */
	called(id: string, check?: string): void {
		if (this.#answered) {
			this.#batch = new Map();
			this.#answered = false;
		}
		this.#batchOf.set(id, this.#batch);
		if (check === undefined) return;
		this.#batch.set(id, check);
		this.#pending.set(id, check);
	}

	/** Records the result of `id`; the next call starts a new batch. */
	answered(id: string): void {
		this.#answered = true;
		this.#batchOf.delete(id);
		this.#pending.delete(id);
	}

	/** Records the end of a prompt's run, after which no call awaits its result, even one interrupted before it returned one. */
	ended(): void {
		this.#pending.clear();
		this.#answered = true;
	}

	/** The checks called in the same batch as `id`, and those still awaiting their result. */
	beside(id: string): string[] {
		return [...new Set([...(this.#batchOf.get(id)?.values() ?? []), ...this.#pending.values()])];
	}
}

/** Tools that change no file, so a check beside only their calls still ran alone. */
const HARMLESS: Record<string, true> = { read: true, wait: true };

/** The session's tool calls as they run, for `ship_stage` to weigh its checks: the calls it saw finish, the checks beside each, and each check's proof. */
export class ProofTracker {
	/** The tool calls this session saw finish, by tool call id, in the order they finished; those the branch holds stay, since they place the ones it never holds, such as an eval cell's. */
	readonly live = new Map<string, ToolRun>();
	/** Each passing check's proof, by tool call id, kept when its checkout read the same at the check's start and end, so a later change to that checkout voids it, and one put back leaves it standing. */
	readonly proofs = new Map<string, Proof>();
	/** The check commands called beside each tool call, so a `ship_stage` call sees the checks whose results it cannot have read. */
	readonly batches = new CheckBatches();
	/** The checks that ran beside a tool call not in `HARMLESS`, by tool call id, and kept no proof. */
	readonly beside = new Set<string>();
	/** The checks among `beside` whose checkout a file was written in while they ran beside a `task` call, so they never count. */
	readonly written = new Set<string>();
	/** The tool calls that ran alone, `task` calls and those in `HARMLESS` aside: one beside a check may change files and put them back before the check ends. */
	#solo = new SoloCalls();
	/** The `task` calls that await their result. */
	#tasks = new Set<string>();
	/** The checks a `task` call overlapped, which keep a proof only when no file of their checkout was written while they ran. */
	#besideTask = new Set<string>();
	/** The tool calls that run a check, by tool call id, until their result arrives. */
	#checks = new Set<string>();
	/** The checkout each check started on and its fingerprint then, by tool call id, until its result arrives. */
	#starts = new Map<string, Proof & { writes: string }>();
	/** The checks omp moved to the background that no other call overlapped yet, by tool call id, with their checkout as they started, until their job ends. */
	#background = new Map<string, Proof>();
	/** Every call not in `HARMLESS` that omp moved to the background, by tool call id, until its job ends: it may change files and put them back beside a later check. */
	#detached = new Set<string>();
	/** The checks that started while a call in `#detached` still ran, which get no proof from the background. */
	#shadowed = new Set<string>();

	/** Records a proof for each background check whose job `entries`, the session branch, shows completed with its checkout as it started. Call it before `called`. */
	async settle(entries: () => readonly BranchEntry[]): Promise<void> {
		if (this.#detached.size === 0) return;
		const ends = jobEnds(entries());
		for (const id of [...this.#detached]) if (ends.has(id)) this.#detached.delete(id);
		for (const [id, start] of [...this.#background]) {
			const end = ends.get(id);
			if (end === undefined) continue;
			this.#background.delete(id);
			if (end === "completed" && (await contentFingerprint(start.checkout)) === start.fingerprint) this.proofs.set(id, start);
		}
	}

	/** Records the call `id` of `tool`, and for a check, `check`, its line, and `dir`, the checkout to fingerprint, if ship can name it. */
	async called(id: string, check?: string, dir?: string, tool = "bash"): Promise<void> {
		if (tool === "task") {
			this.#tasks.add(id);
			for (const running of this.#checks) this.#besideTask.add(running);
		} else if (!HARMLESS[tool]) {
			this.#solo.called(id);
		}
		// This call may change files and put them back before those checks end.
		if (!HARMLESS[tool]) this.#background.clear();
		this.batches.called(id, check);
		if (check !== undefined) this.#checks.add(id);
		if (check !== undefined && this.#tasks.size > 0) this.#besideTask.add(id);
		if (check !== undefined && this.#detached.size > 0) this.#shadowed.add(id);
		const content = dir && (await checkoutContent(dir));
		if (dir && content) this.#starts.set(id, { checkout: dir, fingerprint: content.fingerprint, writes: content.writes });
	}

	/**
	 * Records the result of the call `event` names, and a proof for a check that ended passing, left its checkout as it found it, and ran alone,
	 * or beside only `task` calls while no file of its checkout was written.
	 */
	async answered(event: { toolCallId: string; toolName: string; input: Record<string, unknown>; isError?: boolean; details?: unknown }): Promise<void> {
		this.#tasks.delete(event.toolCallId);
		const besideTask = this.#besideTask.delete(event.toolCallId);
		const alone = this.#solo.answered(event.toolCallId);
		this.batches.answered(event.toolCallId);
		const moved = movedToBackground(event.details);
		this.live.set(event.toolCallId, { name: event.toolName, input: event.input, ok: event.isError !== true, ...(moved ? { background: "running" as const } : {}) });
		const start = this.#starts.get(event.toolCallId);
		this.#starts.delete(event.toolCallId);
		const check = this.#checks.delete(event.toolCallId);
		if (moved && !HARMLESS[event.toolName]) this.#detached.add(event.toolCallId);
		const shadowed = this.#shadowed.delete(event.toolCallId);
		if (start && alone && moved && !shadowed && !besideTask) this.#background.set(event.toolCallId, start);
		// A check whose content changed while it ran, such as one that formats files, keeps no proof; one that still runs in the background waits for `settle`.
		if (start && alone && finishedPassing(event)) {
			const end = await checkoutContent(start.checkout);
			if (besideTask && end?.writes !== start.writes) this.written.add(event.toolCallId);
			else if (end?.fingerprint === start.fingerprint) this.proofs.set(event.toolCallId, { checkout: start.checkout, fingerprint: start.fingerprint });
		}
		if (check && (!alone || (besideTask && !this.proofs.has(event.toolCallId)))) this.beside.add(event.toolCallId);
	}

	/** Records the end of a prompt's run, after which no call awaits its result, even one interrupted before it returned one. */
	ended(): void {
		this.batches.ended();
		this.#solo.ended();
		this.#tasks.clear();
		this.#besideTask.clear();
		this.#checks.clear();
		this.#shadowed.clear();
	}
}

/** Whether a bash tool result shows its command ended and exited 0, not one omp moved to the background that still runs. */
export function finishedPassing(event: { isError?: boolean; details?: unknown }): boolean {
	return event.isError !== true && !movedToBackground(event.details);
}

const UTF8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/**
 * A fingerprint of the content of `dir`'s checkout: a hash of `dir` and of every file its index tracks, ignored or not, and every untracked one
 * not ignored, each as its kind (a file, an executable, or a symbolic link), its path, and a hash of its raw bytes, or of its target's bytes
 * for a link, read straight from disk with no git attribute, line-ending conversion, or clean filter of any source applied. A tracked file
 * deleted from the checkout is left out. A link to a directory holding files of the same set, such as `.claude/skills -> ../.agents/skills`,
 * counts as its target's text: those files count on their own paths. `undefined` outside a git checkout, when a path is not valid UTF-8, when
 * a path names a directory, such as a submodule, when a link leads anywhere but to a file of the same set or a directory holding some, whose
 * content it does not read, or when a file cannot be read.
 */
export async function contentFingerprint(dir: string): Promise<string | undefined> {
	return (await checkoutContent(dir))?.fingerprint;
}

/** `contentFingerprint` with what it hashed: each file's kind and hash by its path from `dir`, so two contents name the files that differ. */
export interface CheckoutContent {
	fingerprint: string;
	/**
	 * A hash of each file's inode and change time, which a write moves even when it puts the same bytes back, and of the change time of each
	 * folder holding one, which a file created then deleted moves; `dir` itself is left out, since checks write their caches there.
	 */
	writes: string;
	files: ReadonlyMap<string, string>;
}

/** The content of `dir`'s checkout, or `undefined` where `contentFingerprint` gives none. */
export async function checkoutContent(dir: string): Promise<CheckoutContent | undefined> {
	try {
		return await readContent(dir);
	} catch {
		return undefined;
	}
}

async function readContent(dir: string): Promise<CheckoutContent | undefined> {
	// git prints paths relative to the physical directory, so a `dir` reached through a link resolves them from its real path.
	const root = realpathSync(dir);
	const proc = Bun.spawn(["git", "-C", root, "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ":/"], { stdout: "pipe", stderr: "ignore", stdin: "ignore" });
	const bytes = new Uint8Array(await new Response(proc.stdout).arrayBuffer());
	if ((await proc.exited) !== 0) return undefined;
	let listed: string;
	try {
		listed = UTF8.decode(bytes);
	} catch {
		return undefined;
	}
	const fingerprint = new Bun.CryptoHasher("sha1");
	const writes = new Bun.CryptoHasher("sha1");
	// Each part ends in a NUL, which no path holds, and each hash has a fixed length, so two different checkouts never feed the same bytes.
	fingerprint.update(`${dir}\0`);
	const paths = new Set(listed.split("\0").filter(Boolean));
	const files = new Map<string, string>();
	const folders = new Set(["."]);
	for (const path of [...paths].sort()) {
		const full = resolve(root, path);
		const stat = lstatSync(full, { throwIfNoEntry: false });
		if (!stat) continue;
		let kind: string;
		let content: Buffer;
		if (stat.isSymbolicLink()) {
			// A check reads what a link leads to, so the link counts only when that is a file the fingerprint hashes too, or a directory of the checkout, whose files it hashes on their own paths.
			let target: string;
			try {
				target = realpathSync(full);
			} catch {
				return undefined;
			}
			// git lists paths as `relative` does, from `root`, with `../` for those above it, and `/` between names on any system.
			const inside = relative(root, target).replaceAll("\\", "/");
			const under = inside === "" ? "" : `${inside}/`;
			const directory = !isAbsolute(inside) && lstatSync(target).isDirectory() && [...paths].some(listed => listed.startsWith(under));
			if (!directory && (!paths.has(inside) || !lstatSync(target).isFile())) return undefined;
			kind = "link";
			content = readlinkSync(full, { encoding: "buffer" });
		} else if (stat.isFile()) {
			kind = stat.mode & 0o111 ? "exec" : "file";
			content = readFileSync(full);
		} else {
			return undefined;
		}
		const hash = new Bun.CryptoHasher("sha1").update(content).digest("hex");
		files.set(path, `${kind} ${hash}`);
		fingerprint.update(`${kind}\0${path}\0${hash}\0`);
		writes.update(`${stat.ino} ${stat.ctimeMs}\0`);
		const folder = dirname(path);
		if (folders.has(folder)) continue;
		folders.add(folder);
		writes.update(`${lstatSync(resolve(root, folder)).ctimeMs}\0`);
	}
	return { fingerprint: fingerprint.digest("hex"), writes: writes.digest("hex"), files };
}
