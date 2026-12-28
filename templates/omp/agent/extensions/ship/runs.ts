/** A passing check's proof besides its command and result: the checkout it read, and that checkout's `contentFingerprint` while it ran, which stayed the same from its start to its end. */
export interface Proof {
	checkout: string;
	fingerprint: string;
}

/** One tool call of the session, with whether its result was an error, and for a passing check the `Proof` recorded for it, if any. */
export interface ToolRun extends Partial<Proof> {
	name: string;
	input: Record<string, unknown>;
	ok: boolean;
	/** For a check: it ran beside a tool call other than `read` or `wait`, or beside a `task` while a file was written, so ship kept no proof for it. */
	beside?: true;
	/** For a check: a file of its checkout was written while it ran beside a `task` call, so nothing shows which content it read. */
	written?: true;
	/** For an edit or write: `markIgnored` found that git ignores every file it names inside a checkout. */
	ignored?: true;
	/** For a bash call omp moved to the background: `running` until its job ends, then `ended`; `ok` tells whether it exited 0. */
	background?: "running" | "ended";
}

/** Whether a tool result's `details` say omp moved the call to the background, where it still ran. */
export const movedToBackground = (details: unknown) => (details as { async?: { state?: string } } | undefined)?.async?.state === "running";

/** A session entry, as far as `toolRuns` and `jobEnds` read it. */
export interface BranchEntry {
	type: string;
	message?: BranchMessage;
	customType?: string;
	data?: unknown;
}

/** The final state of each background job `entries` holds the result of, such as `completed`, `failed`, or `cancelled`, by the id of the tool call that started it. */
export function jobEnds(entries: readonly BranchEntry[]): Map<string, string> {
	const ends = new Map<string, string>();
	for (const { type, customType, data } of entries) {
		if (type !== "custom" || customType !== "job_result") continue;
		const { toolCallId, result } = (data ?? {}) as { toolCallId?: string; result?: { details?: { async?: { state?: string } } } };
		const state = result?.details?.async?.state;
		if (toolCallId && state && state !== "running") ends.set(toolCallId, state);
	}
	return ends;
}

/** The fields of a session entry's message that `toolRuns` reads; omp's `SessionEntry` holds them. */
interface BranchMessage {
	role: string;
	content?: unknown;
	toolName?: string;
	toolCallId?: string;
	isError?: boolean;
	details?: unknown;
}

/**
 * The tool calls in `entries`, a session branch, and those of `live`, by tool call id, that the branch does not hold, in the order they
 * finished, each with the proof `proofs` holds for its id. `live` holds the calls this session saw finish, in that order; a branch call it lacks,
 * such as one from before a resume, keeps its place after the branch calls before it. The branch never holds a call an eval cell made, and on
 * Cursor omp appends a turn's calls to it only once the turn ends, and a turn there runs the whole prompt.
 */
export function toolRuns(entries: readonly BranchEntry[], proofs?: ReadonlyMap<string, Proof>, live?: ReadonlyMap<string, ToolRun>, beside?: ReadonlySet<string>, written?: ReadonlySet<string>): ToolRun[] {
	const inputs = new Map<string, Record<string, unknown>>();
	const runs: { at: number; run: ToolRun }[] = [];
	const held = new Set<string>();
	const finished = new Map<string, number>();
	for (const id of live?.keys() ?? []) finished.set(id, finished.size);
	const ends = jobEnds(entries);
	const proven = (id: string, at: number, call: ToolRun) => {
		const proof = proofs?.get(id);
		// A backgrounded call keeps its place from before its job ended, so an edit made while it ran comes after it.
		const end = call.background && ends.get(id);
		const run = end ? { ...call, background: "ended" as const, ok: call.ok && end === "completed" } : call;
		const marked = beside?.has(id) ? { ...run, beside: true as const, ...(written?.has(id) ? { written: true as const } : {}) } : run;
		runs.push({ at, run: proof === undefined ? marked : { ...marked, ...proof } });
	};
	// The latest finish among the branch calls read so far, which a call `live` lacks takes as its own.
	let latest = -1;
	for (const { type, message } of entries) {
		if (type !== "message" || !message) continue;
		if (message.role === "assistant" && Array.isArray(message.content)) {
			for (const block of message.content) {
				if (block?.type === "toolCall" && typeof block.id === "string") inputs.set(block.id, block.arguments ?? {});
			}
		} else if (message.role === "toolResult" && message.toolName) {
			const id = message.toolCallId ?? "";
			if (id) held.add(id);
			const at = finished.get(id) ?? latest;
			latest = Math.max(latest, at);
			proven(id, at, { name: message.toolName, input: inputs.get(id) ?? {}, ok: message.isError !== true, ...(movedToBackground(message.details) ? { background: "running" as const } : {}) });
		}
	}
	for (const [id, run] of live ?? []) if (!held.has(id)) proven(id, finished.get(id)!, run);
	return runs.sort((a, b) => a.at - b.at).map(({ run }) => run);
}
