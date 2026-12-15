/**
 * The relay to paired machines' sessions: what a page sends about a `<machine>~<instanceId>` session goes over that
 * machine's {@link MachineLink} with the prefix stripped, and what the machine sends back is checked here, its ids
 * prefixed again, and handed to the pages that show the view or asked. A start that names a machine goes to it the same
 * way, and its answer opens the new session by its prefixed id. A machine that is not online refuses at once.
 */
import { errorText, isObject } from "../json";
import { isMachineMediaUrl, MACHINE_GONE, machineMediaUrl, remoteId, splitRemoteId } from "../shared/machines";
import type { ModelEntry } from "../shared/models";
import type { TrustAsk } from "../shared/project-trust";
import type { ClientMsg, ServerMsg, TextAppend } from "../shared/protocol";
import type { CompletionItem, Delivery, LiveView, RosterHost, StartRequest, StartResult, View, WithdrawnMessage } from "../shared/sessions";
import type { Turn } from "../shared/trajectory";
import type { AgentMedia, AgentSource, ChangedFile, Item } from "../shared/transcript";
import type { MachineLink } from "./machine-link";
import type { Peer, Run } from "./request-ledger";
import { mediaTopic, type Socket, turnsTopic, viewKey, viewTopic } from "./views";
import { parseView } from "./wire";

type Watch = Extract<ClientMsg, { t: "watch" }>;
type StartMsg = Extract<ClientMsg, { t: "start" }>;

/** A page's message for a machine's session: the machine, the session's id as the page knows it, and the message as the machine reads it. */
export interface Relayed {
	machineId: string;
	id: string;
	msg: ClientMsg;
}

/** The machines the relay reaches: {@link Machines} in the server. */
export interface RelayLinks {
	link(machineId: string): MachineLink | null;
	/** Every machine's link. */
	links(): MachineLink[];
	listen(handle: (machineId: string, frame: Record<string, unknown>) => void): void;
	/** Every machine's rows, prefixed, which tell the machine of a session named by its `sessionId`. */
	hosts(): RosterHost[];
}

/** `rebuild` of the bare id when `id` is a machine's session. */
function relayed(id: string, rebuild: (instanceId: string) => ClientMsg): Relayed | null {
	const remote = splitRemoteId(id);
	return remote && { machineId: remote.machineId, id, msg: rebuild(remote.instanceId) };
}

/** `msg` with its view's session id swapped for `instanceId`. */
const onInstance = <M extends { view: LiveView }>(msg: M, instanceId: string): M => ({ ...msg, view: { ...msg.view, instanceId } });

/** `msg` for the machine whose session its id names, with the session's bare id; `null` for this computer's own session, or a message never relayed. */
export function remoteMessage(msg: ClientMsg): Relayed | null {
	switch (msg.t) {
		case "prompt":
		case "dequeue":
		case "promote":
		case "interrupt":
		case "cancel-agent":
			return relayed(msg.view.instanceId, instanceId => onInstance(msg, instanceId));
		case "resync": {
			const { view } = msg;
			return view.kind === "live" ? relayed(view.instanceId, instanceId => ({ ...msg, view: { ...view, instanceId } })) : null;
		}
		case "complete": {
			const { scope } = msg;
			return scope.kind === "live" ? relayed(scope.view.instanceId, instanceId => ({ ...msg, scope: { kind: "live", view: { ...scope.view, instanceId } } })) : null;
		}
		case "flush":
		case "edit-prompt":
		case "end":
		case "read":
		case "list-models":
		case "set-model":
		case "set-thinking":
		case "set-fast":
		case "context":
		case "set-auto-compaction":
		case "set-advisor":
		case "goal":
		case "answer":
			return relayed(msg.instanceId, instanceId => ({ ...msg, instanceId }));
		// A watch is split by `splitWatch`; a rename or a dismissal names its session by `sessionId`, which
		// `MachineRelay.route` looks up; the rest are this computer's own.
		case "watch":
		case "rename-session":
		case "move-to-past":
		// A start names its machine by `machine`, which `MachineRelay.handler` reads; the page offers a move only on this computer's sessions.
		case "start":
		case "move":
		case "resume-all":
		case "clear-program-status":
		case "module-change":
		case "routine":
		case "schedule":
		case "pin":
		case "preference":
		case "review-draft":
		case "notice":
		case "dictation-start":
		case "dictation-stop":
		case "dictation-discard":
		case "activity":
			return null;
		default: {
			const never: never = msg;
			return never;
		}
	}
}

const FIELDS = ["views", "trajectories", "media"] as const;
type Field = (typeof FIELDS)[number];
/** Where each kind of watched view's frames go, as `Views` publishes this computer's own. */
const TOPICS: Record<Field, (key: string) => string> = { views: viewTopic, trajectories: turnsTopic, media: mediaTopic };

/** `view` as its machine knows it, with the machine's id; `null` for this computer's own. */
function bareView(view: View): { machineId: string; view: LiveView } | null {
	const remote = view.kind === "live" ? splitRemoteId(view.instanceId) : null;
	return view.kind === "live" && remote ? { machineId: remote.machineId, view: { ...view, instanceId: remote.instanceId } } : null;
}

const emptyWatch = (): Watch => ({ t: "watch", views: [], trajectories: [], media: [] });

/** `msg` split into this computer's own views, which `Views` streams from its files, and the paired machines', which the relay streams. */
export function splitWatch(msg: Watch): { local: Watch; remote: Watch } {
	const local = emptyWatch();
	const remote = emptyWatch();
	for (const field of FIELDS) for (const view of msg[field]) (bareView(view) ? remote : local)[field].push(view);
	return { local, remote };
}

// The machine greeted with this server's own build, so nested values have this build's shape and are checked only for being objects, as roster rows are.
const isString = (value: unknown): value is string => typeof value === "string";
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const objects = <T>(value: unknown, check: (item: Record<string, unknown>) => boolean = () => true): value is T[] => Array.isArray(value) && value.every(item => isObject(item) && check(item));
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(isString);
const isError = (value: unknown): value is string | null => value === null || isString(value);
const isItem = (item: Record<string, unknown>): boolean => isString(item.id) && isString(item.kind) && (item.images === undefined || strings(item.images));
const isAppend = (append: Record<string, unknown>): boolean => isString(append.id) && isNumber(append.from) && isString(append.text);
const isMedia = (media: Record<string, unknown>): boolean => isString(media.src);

/**
 * The one rule for an image or video the machine names: its own media loads through this computer, an inline `data:`
 * image or video stays, and anything else, such as another site's address, is dropped (`null`).
 */
function ownMedia(machineId: string, src: string): string | null {
	if (isMachineMediaUrl(src)) return machineMediaUrl(machineId, src);
	return /^data:(?:image|video)\//.test(src) ? src : null;
}

/** `item` with every image it carries, whatever its kind, kept or dropped by {@link ownMedia}. */
function withOwnImages(machineId: string, item: Item): Item {
	if (!("images" in item) || !item.images) return item;
	return { ...item, images: item.images.flatMap(src => ownMedia(machineId, src) ?? []) };
}

/** The machine's live view `value` with its id prefixed again; `null` for anything else, a past view included. */
function remoteView(machineId: string, value: unknown): LiveView | null {
	const view = parseView(value)?.ok;
	return view?.kind === "live" ? { ...view, instanceId: remoteId(machineId, view.instanceId) } : null;
}

const isTrust = (value: unknown): value is TrustAsk => isObject(value) && isString(value.root) && isString(value.rootDisplay) && objects(value.code);

/** The machine's answer to a start, the new session's id prefixed; a refusal keeps its reason and the trust it asks for, never a task's owner, since a start on a machine claims no task. */
function startResult(machineId: string, value: unknown): StartResult | null {
	if (!isObject(value)) return null;
	if (value.ok === true) {
		const { instanceId, workspace, prompt } = value;
		return isString(instanceId) && isString(workspace) && isError(prompt) ? { ok: true, instanceId: remoteId(machineId, instanceId), workspace, prompt } : null;
	}
	if (value.ok !== false || !isString(value.error)) return null;
	return { ok: false, error: value.error, ...(isTrust(value.trust) ? { trust: value.trust } : {}) };
}

/**
 * `frame` from machine `machineId` as the page reads it: one of the frames a relayed view or request gets back, every
 * field checked, its ids prefixed with the machine's, and its images kept by {@link ownMedia}; `null` for anything else.
 */
export function parseRelayed(machineId: string, frame: Record<string, unknown>): ServerMsg | null {
	const reset = frame.reset;
	switch (frame.t) {
		case "items": {
			const view = remoteView(machineId, frame.view);
			const { items, removed, appends } = frame;
			if (!view || typeof reset !== "boolean" || !objects<Item>(items, isItem) || !strings(removed)) return null;
			if (appends !== undefined && !objects<TextAppend>(appends, isAppend)) return null;
			return { t: "items", view, reset, items: items.map(item => withOwnImages(machineId, item)), removed, ...(appends ? { appends } : {}) };
		}
		case "work": {
			const view = remoteView(machineId, frame.view);
			return view && typeof reset === "boolean" && objects<ChangedFile>(frame.files) ? { t: "work", view, reset, files: frame.files } : null;
		}
		case "media": {
			const view = remoteView(machineId, frame.view);
			const { media, sources } = frame;
			if (!view || typeof reset !== "boolean" || !objects<AgentMedia>(media, isMedia) || !objects<AgentSource>(sources)) return null;
			return { t: "media", view, reset, media: media.flatMap(entry => {
				const src = ownMedia(machineId, entry.src);
				return src === null ? [] : [{ ...entry, src }];
			}), sources };
		}
		case "turns": {
			const view = remoteView(machineId, frame.view);
			return view && typeof reset === "boolean" && objects<Turn>(frame.turns) ? { t: "turns", view, reset, turns: frame.turns } : null;
		}
		case "withdrawn": {
			const view = remoteView(machineId, frame.view);
			return view && isNumber(frame.reqId) && objects<WithdrawnMessage>(frame.messages) ? { t: "withdrawn", view, reqId: frame.reqId, messages: frame.messages } : null;
		}
		case "completions": {
			const view = isObject(frame.scope) && frame.scope.kind === "live" ? remoteView(machineId, frame.scope.view) : null;
			return view && isNumber(frame.reqId) && objects<CompletionItem>(frame.items) && isError(frame.error) ? { t: "completions", scope: { kind: "live", view }, reqId: frame.reqId, items: frame.items, error: frame.error } : null;
		}
		case "models":
			return isString(frame.instanceId) && objects<ModelEntry>(frame.models) && isError(frame.error) ? { t: "models", instanceId: remoteId(machineId, frame.instanceId), models: frame.models, error: frame.error } : null;
		case "started": {
			const result = startResult(machineId, frame.result);
			return isNumber(frame.reqId) && result ? { t: "started", reqId: frame.reqId, result } : null;
		}
		default:
			return null;
	}
}

/** A relayed request the machine has not answered yet, whose replies go back to the page that sent it. */
interface Asked extends Relayed {
	peer: Peer;
}

/** A start relayed to machine `machineId` under the relay's own `reqId`, whose `started` goes to `answer`. */
interface RelayedStart {
	machineId: string;
	answer: (result: StartResult) => void;
}

/** How long a start on a machine may take, as omp starts and checks out there before it answers: far past a request's wait. */
export const START_WAIT_MS = 120_000;

/** Whether `reply` answers `asked`: a `withdrawn` its `dequeue` or `interrupt`, `completions` its `complete`, `models` its `list-models`. */
function answers({ id, msg }: Asked, reply: ServerMsg): boolean {
	switch (reply.t) {
		case "withdrawn":
			return (msg.t === "dequeue" || msg.t === "interrupt") && msg.reqId === reply.reqId && reply.view.instanceId === id;
		case "completions":
			return msg.t === "complete" && msg.reqId === reply.reqId && reply.scope.kind === "live" && reply.scope.view.instanceId === id;
		case "models":
			return msg.t === "list-models" && reply.instanceId === id;
		default:
			return false;
	}
}

export class MachineRelay {
	/** The page sockets that show a view of a machine's session, each with its views in its `data.machines`. */
	readonly #sockets = new Set<Socket>();
	readonly #asked = new Set<Asked>();
	/** The starts sent to a machine, by the relay's own `reqId`: each page counts its own, so a machine is asked under this one count instead. */
	readonly #starts = new Map<number, RelayedStart>();
	#nextReqId = 0;

	/** `publish` sends a frame to the sockets that follow a view's topic, as `Views` does for this computer's own sessions. */
	constructor(
		readonly links: RelayLinks,
		readonly publish: (topic: string, msg: ServerMsg) => void,
	) {
		links.listen((machineId, frame) => this.#heard(machineId, frame));
	}

	/** `local`, the socket's own handlers, with every message about a paired machine's session, and every start on one, sent to that machine instead. */
	handler(local: Run): Run {
		return (peer, msg) => {
			if (msg.t === "start" && msg.machine !== null) return this.start(peer, msg, msg.machine);
			const remote = this.route(msg);
			return remote ? this.send(peer, remote) : local(peer, msg);
		};
	}

	/** `msg` for the machine whose session it names, by its id or, for a rename or a dismissal, by its `sessionId`; `null` for this computer's own. */
	route(msg: ClientMsg): Relayed | null {
		if (msg.t !== "rename-session" && msg.t !== "move-to-past") return remoteMessage(msg);
		const host = this.links.hosts().find(row => row.sessionId === msg.sessionId);
		return host?.machine ? { machineId: host.machine.id, id: host.instanceId, msg } : null;
	}

	/** Relays `relayed`, settling once the machine handled it; its replies go to `peer`. Refused at once while the machine is not online. */
	async send(peer: Peer, relayed: Relayed): Promise<void> {
		const link = this.links.link(relayed.machineId);
		if (!link) throw new Error(MACHINE_GONE);
		const asked = { ...relayed, peer };
		this.#asked.add(asked);
		try {
			await link.request(relayed.msg);
		} finally {
			this.#asked.delete(asked);
		}
	}

	/**
	 * Relays start `msg` to machine `machineId` as a start of its own, with the paths the page picked from the machine's
	 * workspaces as they are; the machine's `started` goes to `peer` under the page's `reqId`, the new session's id
	 * prefixed. Refused at once while the machine is not online; it settles once the machine has answered within `waitMs`.
	 * A start that fails waiting still hears the machine for another `waitMs`, so a session that starts late reaches the
	 * page, which opens it in place of the failure rather than leaving a retry to start a second one.
	 */
	start(peer: Peer, msg: StartMsg, machineId: string, waitMs = START_WAIT_MS): Promise<void> {
		return this.#start(msg, machineId, result => peer.send({ t: "started", reqId: msg.reqId, result }), waitMs);
	}

	/**
	 * Starts `request` on machine `machineId` for one of this server's own tools, as {@link start} does for a page: the
	 * machine's answer, the new session's id prefixed. Refused at once while the machine is not online.
	 */
	async startOn(machineId: string, request: StartRequest, waitMs = START_WAIT_MS): Promise<StartResult> {
		let answered: StartResult | null = null;
		await this.#start({ t: "start", reqId: 0, machine: machineId, ...request }, machineId, result => (answered = result), waitMs);
		// The machine sends `started` before the `done` that settled the start, so a start it handled has answered by now.
		return answered ?? { ok: false, error: `${this.links.link(machineId)?.machine.name ?? machineId} did not say how the start went` };
	}

	/** The omp session id of machine session `instanceId`, prefixed, once its machine lists it; `null` when it does not within the link's wait. */
	async sessionIdOf(instanceId: string): Promise<string | null> {
		const machineId = splitRemoteId(instanceId)?.machineId;
		const link = machineId === undefined ? null : this.links.link(machineId);
		return (await link?.rowOf(instanceId))?.sessionId ?? null;
	}

	/**
	 * Hands `text`, unless null, to session `session` on the machine that runs it, named by its omp session id or its prefixed
	 * instance id, resuming it there first when the machine listed it since this server started but no longer runs it. The
	 * session's id and its machine's name, `null` when no machine knows it; rejects with why the machine cannot take it.
	 */
	async promptOn(session: string, text: string | null, delivery: Delivery): Promise<{ sessionId: string; machine: string } | null> {
		const row = this.links.hosts().find(host => host.sessionId === session || host.instanceId === session);
		const link = row?.machine ? this.links.link(row.machine.id) : (this.links.links().find(link => link.ran(session)) ?? null);
		if (!link) return null;
		const sessionId = row?.sessionId ?? session;
		const refusal = link.refusal();
		if (refusal !== null) throw new Error(`${refusal}, so session ${sessionId} there cannot get the message`);
		let instanceId = row ? splitRemoteId(row.instanceId)?.instanceId : undefined;
		if (instanceId === undefined) {
			const resumed = await this.startOn(link.machine.id, { kind: "resume", sessionId });
			if (!resumed.ok) throw new Error(`Cannot resume session ${sessionId} on ${link.machine.name}: ${resumed.error}`);
			instanceId = splitRemoteId(resumed.instanceId)?.instanceId ?? resumed.instanceId;
		}
		if (text !== null) await link.request({ t: "prompt", view: { kind: "live", instanceId, agentId: null }, text, images: [], delivery });
		return { sessionId, machine: link.machine.name };
	}

	/**
	 * Ends session `session`, an omp session id or a prefixed instance id, on the machine that runs it, as **End session**
	 * does there; that machine's name, or `null` when no machine runs it. Throws why when the machine cannot take the end.
	 */
	async endOn(session: string): Promise<string | null> {
		const row = this.links.hosts().find(host => host.sessionId === session || host.instanceId === session);
		const remote = row && splitRemoteId(row.instanceId);
		const link = remote && this.links.link(remote.machineId);
		if (!row || !link) return null;
		const refusal = link.refusal();
		if (refusal !== null) throw new Error(`${refusal}, so session ${row.sessionId} there cannot be ended now`);
		await link.request({ t: "end", instanceId: remote.instanceId });
		return link.machine.name;
	}

	async #start(msg: StartMsg, machineId: string, answer: (result: StartResult) => void, waitMs: number): Promise<void> {
		const link = this.links.link(machineId);
		if (!link) throw new Error(MACHINE_GONE);
		const refusal = link.refusal();
		if (refusal !== null) throw new Error(refusal);
		const reqId = this.#nextReqId++;
		this.#starts.set(reqId, { machineId, answer });
		try {
			await link.request({ ...msg, reqId, machine: null }, waitMs);
			this.#starts.delete(reqId);
		} catch (err) {
			setTimeout(() => this.#starts.delete(reqId), waitMs).unref();
			throw new Error(`${errorText(err)}; the session may still start there, so look for it under ${link.machine.name} before you try again`);
		}
	}

	/**
	 * Socket `ws` now shows `watch`'s views, all on paired machines: it follows their topics, and each machine they name,
	 * or named before, is sent one `watch` of every view some page shows on it. A view another page already showed
	 * changes no machine's `watch`, so the machine is asked to `resync` it, which sends its items again from scratch.
	 */
	watch(ws: Socket, watch: Watch): void {
		const prev = ws.data.machines ?? emptyWatch();
		if (FIELDS.some(field => watch[field].length > 0)) {
			ws.data.machines = watch;
			this.#sockets.add(ws);
		} else {
			delete ws.data.machines;
			this.#sockets.delete(ws);
		}
		const joined: View[] = [];
		for (const field of FIELDS) {
			const before = new Set(prev[field].map(viewKey));
			const after = new Set(watch[field].map(viewKey));
			for (const key of before) if (!after.has(key)) ws.unsubscribe(TOPICS[field](key));
			for (const view of watch[field]) {
				const key = viewKey(view);
				if (before.has(key)) continue;
				ws.subscribe(TOPICS[field](key));
				if (field === "views") joined.push(view);
			}
		}
		const machines = new Set(FIELDS.flatMap(field => [...prev[field], ...watch[field]]).flatMap(view => bareView(view)?.machineId ?? []));
		for (const machineId of machines) this.links.link(machineId)?.watch(this.#union(machineId));
		for (const view of joined) {
			const key = viewKey(view);
			const bare = bareView(view);
			const link = bare && this.links.link(bare.machineId);
			const elsewhere = [...this.#sockets].some(socket => socket !== ws && socket.data.machines?.views.some(shown => viewKey(shown) === key));
			if (!bare || !link || !elsewhere || link.refusal() !== null) continue;
			link.request({ t: "resync", view: bare.view }).catch((error: unknown) => console.error(`omp-agents: resync on ${link.machine.name} failed: ${errorText(error)}`));
		}
	}

	/** The `watch` machine `machineId` gets: every view some page shows on it, once, with its bare id. */
	#union(machineId: string): Watch {
		const union = emptyWatch();
		for (const field of FIELDS) {
			const shown = new Map<string, LiveView>();
			for (const { data } of this.#sockets)
				for (const view of data.machines?.[field] ?? []) {
					const bare = bareView(view);
					if (bare?.machineId === machineId) shown.set(viewKey(view), bare.view);
				}
			union[field] = [...shown.values()];
		}
		return union;
	}

	/** A frame machine `machineId` sent past its roster: checked, then published to its view's watchers or sent to the page that asked. */
	#heard(machineId: string, frame: Record<string, unknown>): void {
		const msg = parseRelayed(machineId, frame);
		if (!msg) return;
		switch (msg.t) {
			case "items":
			case "work":
				this.publish(viewTopic(viewKey(msg.view)), msg);
				return;
			case "media":
				this.publish(mediaTopic(viewKey(msg.view)), msg);
				return;
			case "turns":
				this.publish(turnsTopic(viewKey(msg.view)), msg);
				return;
			case "started": {
				const start = this.#starts.get(msg.reqId);
				if (start?.machineId !== machineId) return;
				this.#starts.delete(msg.reqId);
				start.answer(msg.result);
				return;
			}
			default:
				for (const asked of this.#asked) if (asked.machineId === machineId && answers(asked, msg)) asked.peer.reply(asked.id, msg);
		}
	}
}
