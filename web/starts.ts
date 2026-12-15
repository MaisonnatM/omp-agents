import type { BranchChoice } from "../src/shared/git";
import { splitRemoteId } from "../src/shared/machines";
import type { ModelOption } from "../src/shared/models";
import type { TrustAsk } from "../src/shared/project-trust";
import type { ClientMsg } from "../src/shared/protocol";
import type { LiveView, MoveResult, PromptImage, StartFailure, StartResult, View } from "../src/shared/sessions";
import { type QuickOp, startTarget } from "./quick-actions";
import type { ForkPoint } from "./transcript-view";

/**
 * What the user asked to start. A fork keeps the message it branched at, so its pane can show the progress there, and a
 * thread the reply it starts on, as `itemId` and that reply's entry `entryId`. A
 * quick action keeps its subject, the pull request with the action, which its page shows progress
 * and failure for; the server links its session to that subject. A new pull request from the Pull requests page keeps
 * the change it describes, which its popover shows the failure for. A **Resume all** resumes each of the sidebar's
 * interrupted sessions. A move sends a live session's `/move` to `path`, which the server refuses while that project's
 * agent code is not trusted, so the trust dialog asks about it as about a start.
 */
export type StartOp =
	| {
			kind: "new";
			cwd: string;
			prompt: string;
			images: PromptImage[];
			branch: BranchChoice | null;
			model: ModelOption | null;
			thinking: string | null;
			/** The pinned skill, `null` when there is none or the draft skips it. */
			skill: string | null;
			/** The project the session joins as it starts, `null` for none. */
			projectId: string | null;
			/** The steps of that project the session claims as it starts; none without a project. */
			stepIds: string[];
			/** The session is deleted with everything it wrote when it ends. */
			private: boolean;
			/** The paired machine it starts on, `cwd` being one of that machine's own paths; `null` for this computer. */
			machine: string | null;
	  }
	/** `draft`: the text the fork's composer opens on, such as a suggested prompt of the reply it forked at. */
	| { kind: "fork"; view: View; itemId: string; point: ForkPoint; draft?: string }
	| { kind: "thread"; view: View; itemId: string; entryId: string }
	| { kind: "resume"; sessionId: string }
	/** `skill`: the skill pinned in the settings, `null` for none. `branch`: the branch whose worktree it starts in, `null` to start in `cwd`. */
	| QuickOp
	/** `repo`: the repository's name, which the prompt names. `change`: what should change. `skill`: the skill pinned in the settings, `null` for none. */
	| { kind: "pull-request-new"; cwd: string; repo: string; change: string; skill: string | null }
	| { kind: "resume-all"; sessionIds: string[] }
	| { kind: "move"; view: LiveView; path: string };

export type NewOp = Extract<StartOp, { kind: "new" }>;

export type { QuickOp };

export type StartKind = StartOp["kind"];

/**
 * A start waiting for the server's answer, or failed with the reason. A start that succeeded leaves {@link Starts}. A
 * failure has `trust` while the server refused it for untrusted project code and the trust dialog still asks, and `owner`
 * when another session already works on its task.
 */
export type Start<Op extends StartOp = StartOp> = { op: Op } & ({ phase: "starting" } | ({ phase: "failed" } & StartFailure));

/**
 * The starts of this page, by the `reqId` the server answers with. A new start drops the failure the last one of its
 * kind left, but never one still waiting, so two quick actions in a row both open their session or show their failure.
 */
export type Starts = ReadonlyMap<number, Start>;

export type StartOf<K extends StartKind> = Start<Extract<StartOp, { kind: K }>>;

/** The message that asks the server for `op`, answered with `reqId`. */
export const messageOf = (op: StartOp, reqId: number): ClientMsg => {
	switch (op.kind) {
		case "new":
			return { t: "start", reqId, machine: op.machine, kind: "new", cwd: op.cwd, prompt: op.prompt, images: op.images, branch: op.branch, model: op.model, thinking: op.thinking, skill: op.skill, subject: null, projectId: op.projectId, stepIds: op.stepIds, taskId: null, reviewDraft: false, private: op.private, reachOwner: false };
		case "quick":
			return { t: "start", reqId, machine: null, kind: "new", cwd: op.cwd, prompt: op.prompt, images: [], branch: op.branch, model: null, thinking: null, skill: op.skill, projectId: null, stepIds: [], taskId: null, private: false, ...startTarget(op.subject) };
		case "pull-request-new":
			return {
				t: "start",
				reqId,
				machine: null,
				kind: "new",
				cwd: op.cwd,
				prompt: `Make this change in ${op.repo} on a new branch, then open a pull request for it.\n\n${op.change}`,
				images: [],
				branch: null,
				model: null,
				thinking: null,
				skill: op.skill,
				subject: null,
				projectId: null,
				stepIds: [],
				taskId: null,
				reviewDraft: false,
				private: false,
				reachOwner: false,
			};
		case "fork":
			return { t: "start", reqId, machine: null, kind: "fork", view: op.view, entryId: op.point.entryId };
		case "thread":
			return { t: "start", reqId, machine: null, kind: "thread", view: op.view, entryId: op.entryId };
		case "resume":
			return { t: "start", reqId, machine: null, kind: "resume", sessionId: op.sessionId };
		case "resume-all":
			return { t: "resume-all", reqId, sessionIds: op.sessionIds };
		case "move":
			return { t: "move", reqId, view: op.view, path: op.path };
		default: {
			const never: never = op;
			return never;
		}
	}
};

const isOfKind =
	<K extends StartKind>(kind: K) =>
	(start: Start): start is StartOf<K> =>
		start.op.kind === kind;

/** A start that failed, with its reason. */
export type FailedStart<K extends StartKind> = Extract<StartOf<K>, { phase: "failed" }>;

/** New session start `reqId` once it failed; `null` while it runs, once it started, or for `null`. */
export function failedNewStart(starts: Starts, reqId: number | null): FailedStart<"new"> | null {
	const start = reqId === null ? undefined : starts.get(reqId);
	return start && isOfKind("new")(start) && start.phase === "failed" ? start : null;
}

/** The start of `kind` begun last, under way or failed, if there is one. */
export const startOf = <K extends StartKind>(starts: Starts, kind: K): StartOf<K> | null => [...starts.values()].findLast(isOfKind(kind)) ?? null;

export function beginStart(starts: Starts, reqId: number, op: StartOp): Starts {
	const next = new Map([...starts].filter(([, start]) => start.phase === "starting" || start.op.kind !== op.kind));
	return next.set(reqId, { op, phase: "starting" });
}

/** Start `reqId` while it waits for the server's answer; `null` once it settled. */
export function pendingStart(starts: Starts, reqId: number): Start | null {
	const start = starts.get(reqId);
	return start?.phase === "starting" ? start : null;
}

/**
 * The server's answer to start `reqId`: a failure stays with its reason, and a started session leaves the map. A start on
 * a paired machine that failed waiting can still start late, and its session then opens in place of the failure.
 */
export function settleStart(starts: Starts, reqId: number, result: StartResult): Starts {
	const start = result.ok && splitRemoteId(result.instanceId) ? (starts.get(reqId) ?? null) : pendingStart(starts, reqId);
	return start ? settled(starts, reqId, start, result) : starts;
}

/** The server's answer to move `reqId`: it leaves the map once the `/move` reached the session, else fails with the reason. */
export function settleMove(starts: Starts, reqId: number, result: MoveResult): Starts {
	const start = pendingStart(starts, reqId);
	return start ? settled(starts, reqId, start, result) : starts;
}

function settled(starts: Starts, reqId: number, start: Start, result: StartResult | MoveResult): Starts {
	const next = new Map(starts);
	if (result.ok) next.delete(reqId);
	else {
		const { ok: _ok, ...failure } = result;
		next.set(reqId, { op: start.op, phase: "failed", ...failure });
	}
	return next;
}

/** The server's answer to **Resume all** `reqId`: it leaves the map once every session resumed, else fails with the first reason. */
export function settleResumeAll(starts: Starts, reqId: number, errors: string[], trust?: TrustAsk): Starts {
	const start = pendingStart(starts, reqId);
	if (!start) return starts;
	const next = new Map(starts);
	const [first] = errors;
	if (first === undefined) next.delete(reqId);
	else next.set(reqId, { op: start.op, phase: "failed", error: `Could not resume ${errors.length === 1 ? "1 session" : `${errors.length} sessions`}. ${first}`, ...(trust ? { trust } : {}) });
	return next;
}

/** Start `reqId`, still under way, failed for `error` before the server answered it: the server refused the request, or the page could not send it. */
export function failStart(starts: Starts, reqId: number, error: string): Starts {
	const start = pendingStart(starts, reqId);
	return start ? new Map(starts).set(reqId, { op: start.op, phase: "failed", error }) : starts;
}

/** The view a failed start shows its reason in, `null` when the reason belongs to the page rather than to a view. */
const viewOf = (op: StartOp): View | null => {
	if (op.kind === "fork" || op.kind === "thread" || op.kind === "move") return op.view;
	return op.kind === "resume" ? { kind: "past", sessionId: op.sessionId } : null;
};

/** Forget the failed starts whose op `drop` selects; one under way keeps waiting for its answer, and one the trust dialog asks about stays under it. */
function dropSettled(starts: Starts, drop: (start: Start) => boolean): Starts {
	const dropped = [...starts].filter(([, start]) => start.phase === "failed" && !start.trust && drop(start));
	if (dropped.length === 0) return starts;
	const next = new Map(starts);
	for (const [reqId] of dropped) next.delete(reqId);
	return next;
}

/** A failed start's reason goes away once no pane shows its view. */
export const dropHidden = (starts: Starts, shown: (view: View) => boolean): Starts =>
	dropSettled(starts, start => {
		const view = viewOf(start.op);
		return view !== null && !shown(view);
	});

/** The failure that the last start of `kind` left goes away. */
export const dismissSettled = (starts: Starts, kind: StartKind): Starts => dropSettled(starts, start => start.op.kind === kind);

/** A start the server refused for untrusted project code, which the trust dialog asks about. */
export interface RefusedStart {
	reqId: number;
	op: StartOp;
	trust: TrustAsk;
}

/** The refused start the trust dialog asks about: the last one begun, when several are. */
export function refusedStart(starts: Starts): RefusedStart | null {
	let refused: RefusedStart | null = null;
	for (const [reqId, start] of starts) if (start.phase === "failed" && start.trust) refused = { reqId, op: start.op, trust: start.trust };
	return refused;
}

/** The trust dialog of start `reqId` closed: its failure keeps its reason and asks no more. */
export function dismissTrust(starts: Starts, reqId: number): Starts {
	const start = starts.get(reqId);
	return start?.phase === "failed" && start.trust ? new Map(starts).set(reqId, { op: start.op, phase: "failed", error: start.error }) : starts;
}
