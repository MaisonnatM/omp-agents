/** What the server does with each message a page sends over its socket. */
import { resolve } from "node:path";
import { complete } from "../commands";
import { errorText } from "../json";
import { PromptRefused, skipRefused } from "../live-session";
import { directoryOf, expandHome } from "../paths";
import { movePath } from "../shared/move-command";
import type { NoticeOp } from "../shared/notices";
import type { ClientMsg, ServerMsg } from "../shared/protocol";
import type { LiveView, StartRequest, StartResult } from "../shared/sessions";
import type { LiveSessions } from "./live-sessions";
import type { Dictation } from "./dictation";
import type { ListRegistry } from "./list-registry";
import type { Peer, Run } from "./request-ledger";
import type { Views } from "./views";
import { type MachineRelay, splitWatch } from "./machine-relay";
import type { ActivityStore } from "./activity-store";
import type { MsgOf } from "./wire";
import { refusedText, UntrustedProjectError } from "./project-trust-file";

/** Why `result` failed, as the page reads it: a refusal for untrusted project code tells whoever sits at the page to trust it, where an unattended start is told to ask them. */
const pageError = (result: StartResult): string => (result.ok ? "" : result.trust ? refusedText(result.trust) : result.error);

/** `result` as the page reads it, through {@link pageError}. */
const forPage = (result: StartResult): StartResult => (result.ok ? result : { ...result, error: pageError(result) });

/**
 * `text` as a session in `cwd` gets it: a `/move` names the directory it resolved to, once `admit` let it in, since omp
 * then runs that project's code as a start would. A move to no directory goes on as typed, for omp to refuse.
 */
async function admittedText(admit: SocketEnv["admit"], cwd: string, text: string): Promise<string> {
	const path = movePath(text);
	if (path === null) return text;
	const dir = await directoryOf(resolve(cwd, expandHome(path)));
	if (dir === null) return text;
	await admit(dir);
	return `/move ${dir}`;
}

/** Runs `send`, a prompt to `view`; a failure other than omp's refusal shows in the view's transcript before it rethrows. */
async function promptView(peer: Peer, view: LiveView, send: () => Promise<void>): Promise<void> {
	try {
		await send();
	} catch (error) {
		if (error instanceof PromptRefused) throw error;
		peer.reply(view.instanceId, {
			t: "items",
			view,
			reset: false,
			items: [{ id: `error:${Date.now()}`, kind: "notice", level: "error", text: `Could not prepare prompt: ${errorText(error)}` }],
			removed: [],
		});
		throw error;
	}
}

/** How long **Continue all** waits between the `continue` it sends each session cut off mid-turn. */
export const CONTINUE_ALL_GAP_MS = 20_000;

export interface SocketEnv {
	sessions: LiveSessions;
	views: Views;
	start(request: StartRequest): Promise<StartResult>;
	/** Lets a session run in `dir`, or throws {@link UntrustedProjectError} while its project code is not trusted as it is now. */
	admit(dir: string): Promise<void>;
	lists: ListRegistry;
	/** End live session `instanceId` as **End session** does, then remove the git worktree it worked in. */
	end(instanceId: string): Promise<void>;
	/** Move interrupted or discarded session `sessionId` to the past sessions. */
	moveToPast(sessionId: string): void;
	/** Retitle saved session `sessionId`, which no omp runs, as the user's own title. */
	renamePast(sessionId: string, title: string): Promise<void>;
	/** You looked at live session `instanceId`, so the turn it ended is no longer unread. */
	markRead(instanceId: string): void;
	/** Remove program record `id`, as **Clear** in the Inbox does. */
	clearProgramStatus(id: string): void;
	/** Whether interrupted session `sessionId` stopped while its turn ran. */
	stoppedMidTurn(sessionId: string): boolean;
	/** Cancels the continue session `sessionId` waits on. */
	cancelContinue(sessionId: string): void;
	/** Run routine `id` now, whatever its schedule. */
	runRoutine(id: string): Promise<void>;
	/** Send scheduled send `id` now, whatever its time, or try a failed one again. */
	sendScheduledNow(id: string): Promise<void>;
	/** Act on notices `ids`; every socket then gets the notices as they are after. */
	changeNotices(ids: string[], op: NoticeOp): Promise<void>;
	/** The one microphone capture under way. */
	dictation: Dictation;
	/** Whether this server holds `server.lock`, the owner lock: only it writes the files a smoke server on the user's state must leave alone. */
	owner(): boolean;
	/** The activity store, written only while {@link owner}, so a smoke server drops what it gets. */
	activity: Pick<ActivityStore, "append">;
	/** The relay to paired machines' sessions, which streams the views a `watch` names on them. */
	relay: MachineRelay;
}

/** Each socket message's handler, by its `t`, so a {@link ClientMsg} variant without one does not compile. A message naming a session that is gone does nothing. */
const clientHandlers: { [T in ClientMsg["t"]]: (env: SocketEnv, peer: Peer, msg: MsgOf<T>) => Promise<void> | void } = {
	watch({ views, relay }, peer, msg) {
		const { local, remote } = splitWatch(msg);
		views.watch(peer.socket, local.views, local.trajectories, local.media);
		relay.watch(peer.socket, remote);
	},
	async prompt({ sessions, admit }, peer, { view, text, images, delivery }) {
		const session = sessions.get(view.instanceId);
		if (!session) return;
		// A subagent takes a `/move` as chat; only the session's own agent runs it.
		await promptView(peer, view, async () => session.prompt(view.agentId, view.agentId === null ? await admittedText(admit, session.cwd, text) : text, images, delivery));
	},
	async move({ sessions, admit }, peer, { reqId, view, path }) {
		const session = sessions.get(view.instanceId);
		if (!session) {
			peer.send({ t: "moved", reqId, result: { ok: false, error: "This session is no longer running." } });
			return;
		}
		let text: string;
		try {
			text = await admittedText(admit, session.cwd, `/move ${path}`);
		} catch (error) {
			if (!(error instanceof UntrustedProjectError)) throw error;
			peer.send({ t: "moved", reqId, result: { ok: false, error: refusedText(error.ask), trust: error.ask } });
			return;
		}
		await promptView(peer, view, () => session.prompt(view.agentId, text, [], "steer"));
		peer.send({ t: "moved", reqId, result: { ok: true } });
	},
	async dequeue({ sessions }, peer, { view, reqId, queue, text }) {
		const message = await sessions.get(view.instanceId)?.dequeue(view.agentId, queue, text);
		if (message) peer.reply(view.instanceId, { t: "withdrawn", view, reqId, messages: [message] });
	},
	async promote({ sessions }, _peer, { view, text }) {
		await sessions.get(view.instanceId)?.promote(view.agentId, text);
	},
	async interrupt({ sessions }, peer, { view, reqId }) {
		const messages = (await sessions.get(view.instanceId)?.interrupt()) ?? [];
		if (messages.length > 0) peer.reply(view.instanceId, { t: "withdrawn", view, reqId, messages });
	},
	async complete({ sessions }, peer, { scope, reqId, text, cursor }) {
		// A live view completes as its session; a draft as a session not started yet in its cwd.
		let target: { instanceId: string | null; cwd: string };
		if (scope.kind === "new") {
			const cwd = await directoryOf(scope.cwd);
			if (!cwd) {
				peer.send({ t: "completions", scope, reqId, items: [], error: `${scope.cwd.trim()} is not a directory.` });
				return;
			}
			target = { instanceId: null, cwd };
		} else {
			const session = sessions.get(scope.view.instanceId);
			if (!session) return;
			target = session;
		}
		const { instanceId, cwd } = target;
		const deliver = (msg: ServerMsg): void => (instanceId === null ? peer.send(msg) : peer.reply(instanceId, msg));
		try {
			deliver({ t: "completions", scope, reqId, items: await complete(instanceId, cwd, text, cursor), error: null });
		} catch (error) {
			deliver({ t: "completions", scope, reqId, items: [], error: errorText(error) });
		}
	},
	flush: ({ sessions }, _peer, { instanceId }) => sessions.get(instanceId)?.flush(),
	async "edit-prompt"({ sessions, cancelContinue }, _peer, { instanceId, entryId, text }) {
		const session = sessions.started(instanceId);
		if (!session) return;
		// The edit moves the session to a new id, whose turn start cannot cancel the old id's continue.
		const { sessionId } = session;
		await session.editPrompt(entryId, text);
		cancelContinue(sessionId);
	},
	"cancel-agent": ({ sessions }, _peer, { view }) => sessions.get(view.instanceId)?.cancelAgent(view.agentId),
	resync: ({ views }, peer, { view }) => views.resync(peer.socket, view),
	async start({ start }, peer, msg) {
		peer.send({ t: "started", reqId: msg.reqId, result: forPage(await start(msg)) });
	},
	async "resume-all"({ sessions, start, stoppedMidTurn }, peer, { reqId, sessionIds }) {
		// One at a time, and each cut-off turn's `continue` CONTINUE_ALL_GAP_MS after the one before, so a Continue all after a
		// restart under memory pressure does not start every omp and every turn at once and push the computer back over.
		const results: { sessionId: string; result: StartResult }[] = [];
		let continued = 0;
		for (const sessionId of sessionIds) {
			// Read before the resume, which takes the session off the interrupted list.
			const midTurn = stoppedMidTurn(sessionId);
			const result = await start({ kind: "resume", sessionId });
			// omp records the cut-off turn as aborted on resume; a plain prompt picks the work back up.
			if (result.ok && midTurn) {
				const send = () => void sessions.get(result.instanceId)?.prompt(null, "continue", [], "steer").catch(skipRefused);
				if (continued === 0) send();
				else setTimeout(send, continued * CONTINUE_ALL_GAP_MS);
				continued++;
			}
			results.push({ sessionId, result });
		}
		// The dialog asks about one project at a time; trusting it and resuming again asks about the next.
		const [trust] = results.flatMap(({ result }) => (!result.ok && result.trust ? [result.trust] : []));
		peer.send({
			t: "resumed-all",
			reqId,
			started: results.flatMap(({ sessionId, result }) => (result.ok ? [{ sessionId, instanceId: result.instanceId }] : [])),
			errors: results.flatMap(({ result }) => (result.ok ? [] : [pageError(result)])),
			...(trust ? { trust } : {}),
		});
	},
	"move-to-past": ({ moveToPast }, _peer, { sessionId }) => moveToPast(sessionId),
	async "rename-session"({ sessions, renamePast }, _peer, { sessionId, title }) {
		const live = sessions.bySessionId(sessionId);
		if (!live) return renamePast(sessionId, title);
		const session = sessions.started(live.instanceId);
		if (!session) throw new Error("Only sessions started from this dashboard can be renamed while they run. Use /rename in its terminal.");
		await session.rename(title);
	},
	end: ({ end }, _peer, { instanceId }) => end(instanceId),
	read: ({ markRead }, _peer, { instanceId }) => markRead(instanceId),
	"clear-program-status": ({ clearProgramStatus }, _peer, { id }) => clearProgramStatus(id),
	async "list-models"({ sessions }, peer, { instanceId }) {
		const session = sessions.started(instanceId);
		if (!session) {
			peer.reply(instanceId, { t: "models", instanceId, models: [], error: "Only sessions started from this dashboard can switch models." });
			return;
		}
		try {
			peer.reply(instanceId, { t: "models", instanceId, models: await session.models(), error: null });
		} catch (error) {
			peer.reply(instanceId, { t: "models", instanceId, models: [], error: errorText(error) });
		}
	},
	"set-model": ({ sessions }, _peer, { instanceId, model, thinking }) => sessions.started(instanceId)?.setModel(model, thinking),
	"set-thinking": ({ sessions }, _peer, { instanceId, level }) => sessions.started(instanceId)?.setThinking(level),
	"set-fast": ({ sessions }, _peer, { instanceId, enabled }) => sessions.started(instanceId)?.setFast(enabled),
	context: ({ sessions }, _peer, { instanceId, action }) => sessions.started(instanceId)?.contextAction(action),
	"set-auto-compaction": ({ sessions }, _peer, { instanceId, enabled }) => sessions.started(instanceId)?.setAutoCompaction(enabled),
	"set-advisor": ({ sessions }, _peer, { instanceId, enabled }) => sessions.started(instanceId)?.setAdvisor(enabled),
	goal: ({ sessions }, _peer, { instanceId, change }) => sessions.started(instanceId)?.changeGoal(change),
	answer: ({ sessions }, _peer, { instanceId, requestId, answer }) => sessions.get(instanceId)?.answer(requestId, answer),
	"module-change": ({ lists }, peer, { id, change }) => void lists.applyModule(id, change, peer),
	routine: ({ lists, runRoutine }, peer, { change }) => (change.op === "run-now" ? runRoutine(change.id) : void lists.apply("routines", change, peer)),
	schedule: ({ lists, sendScheduledNow }, peer, { change }) => (change.op === "send-now" ? sendScheduledNow(change.id) : void lists.apply("scheduled", change, peer)),
	pin: ({ lists }, peer, { change }) => void lists.apply("pins", change, peer),
	preference: ({ lists }, peer, { change }) => void lists.apply("preferences", change, peer),
	"review-draft": ({ lists }, peer, { change }) => void lists.apply("review-drafts", change, peer),
	notice: ({ changeNotices }, _peer, { ids, op }) => changeNotices(ids, op),
	"dictation-start": ({ dictation }, peer, { captureId, cwd }) => dictation.start(peer, captureId, cwd),
	"dictation-stop": ({ dictation }, peer, { captureId }) => dictation.stop(peer.socket, captureId),
	"dictation-discard": ({ dictation }, peer, { captureId }) => dictation.discard(peer.socket, captureId),
	activity({ activity, owner }, _peer, { client, first, events }) {
		if (owner()) activity.append(client, first, events);
	},
};

/** `t` keys the handler that takes `msg`; spelled apart so TypeScript pairs them. */
async function dispatch<T extends ClientMsg["t"]>(env: SocketEnv, peer: Peer, t: T, msg: MsgOf<T>): Promise<void> {
	await clientHandlers[t](env, peer, msg);
}

/** Runs each message's handler over `env`. */
export const createClientHandler =
	(env: SocketEnv): Run =>
	(peer, msg) =>
		dispatch(env, peer, msg.t, msg);
