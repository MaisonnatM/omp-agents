/**
 * The relay to paired machines' sessions: what a page sends about a `<machine>~<instanceId>` session goes over that
 * machine's {@link MachineLink} with the prefix stripped, and what the machine sends back is checked here, its ids
 * prefixed again, and handed to the pages that show the view or asked. A machine that is not online refuses at once.
 */
import { isObject } from "../json";
import { isMachineMediaUrl, machineMediaUrl, remoteId, splitRemoteId } from "../shared/machines";
import type { ClientMsg, ServerMsg, TextAppend } from "../shared/protocol";
import type { ModelEntry } from "../shared/models";
import type { CompletionItem, LiveView, View, WithdrawnMessage } from "../shared/sessions";
import type { AgentMedia, AgentSource, ChangedFile, Item } from "../shared/transcript";
import type { Turn } from "../shared/trajectory";
import type { MachineLink } from "./machine-link";
import type { Peer } from "./request-ledger";
import { mediaTopic, type Socket, turnsTopic, viewKey, viewTopic } from "./views";
import { parseView } from "./wire";

type Watch = Extract<ClientMsg, { t: "watch" }>;

/** A page's message for a machine's session: the machine, the session's id as the page knows it, and the message as the machine reads it. */
export interface Relayed {
	machineId: string;
	id: string;
	msg: ClientMsg;
}

/** The machines the relay reaches: {@link Machines} in the server. */
export interface RelayLinks {
	link(machineId: string): MachineLink | null;
	listen(handle: (machineId: string, frame: Record<string, unknown>) => void): void;
}

/** `rebuild` of the bare id when `id` is a machine's session. */
function relayed(id: string, rebuild: (instanceId: string) => ClientMsg): Relayed | null {
	const remote = splitRemoteId(id);
	return remote && { machineId: remote.machineId, id, msg: rebuild(remote.instanceId) };
}

/** `msg` for the machine whose session it names, with the session's bare id; `null` for this computer's own session, or a message never relayed. */
export function remoteMessage(msg: ClientMsg): Relayed | null {
	switch (msg.t) {
		case "prompt":
			return relayed(msg.view.instanceId, instanceId => ({ ...msg, view: { ...msg.view, instanceId } }));
		case "dequeue":
			return relayed(msg.view.instanceId, instanceId => ({ ...msg, view: { ...msg.view, instanceId } }));
		case "promote":
			return relayed(msg.view.instanceId, instanceId => ({ ...msg, view: { ...msg.view, instanceId } }));
		case "interrupt":
			return relayed(msg.view.instanceId, instanceId => ({ ...msg, view: { ...msg.view, instanceId } }));
		case "cancel-agent":
			return relayed(msg.view.instanceId, instanceId => ({ ...msg, view: { ...msg.view, instanceId } }));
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
		// A watch is split by machine in `MachineRelay.watch`; the rest are this computer's own, or name a session by its
		// `sessionId`, which says nothing of the machine.
		case "watch":
		case "start":
		case "resume-all":
		case "dismiss-interrupted":
		case "rename-session":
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

/** The machine a view of a machine's session runs on, `null` for this computer's own. */
const machineOf = (view: View): string | null => (view.kind === "live" ? (splitRemoteId(view.instanceId)?.machineId ?? null) : null);

const FIELDS = ["views", "trajectories", "media"] as const;
type Field = (typeof FIELDS)[number];

// The machine greeted with this server's own build, so nested values have this build's shape and are checked only for being objects, as roster rows are.
const isString = (value: unknown): value is string => typeof value === "string";
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const objects = <T>(value: unknown, check: (item: Record<string, unknown>) => boolean = () => true): value is T[] => Array.isArray(value) && value.every(item => isObject(item) && check(item));
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(isString);
const isError = (value: unknown): value is string | null => value === null || isString(value);
const isItem = (item: Record<string, unknown>): boolean => isString(item.id) && isString(item.kind) && (item.images === undefined || strings(item.images));
const isAppend = (append: Record<string, unknown>): boolean => isString(append.id) && isNumber(append.from) && isString(append.text);
const isMedia = (media: Record<string, unknown>): boolean => isString(media.src);

/** `src` through this computer when it is the machine's own media, so the page loads it from here. */
const ownMedia = (machineId: string, src: string): string => (isMachineMediaUrl(src) ? machineMediaUrl(machineId, src) : src);

/** `item` with the images of a prompt or a tool result loaded through this computer. */
function withOwnImages(machineId: string, item: Item): Item {
	if ((item.kind !== "user" && item.kind !== "tool") || !item.images) return item;
	return { ...item, images: item.images.map(src => ownMedia(machineId, src)) };
}

/** The machine's live view `value` with its id prefixed again; `null` for anything else, a past view included. */
function remoteView(machineId: string, value: unknown): LiveView | null {
	const view = parseView(value)?.ok;
	return view?.kind === "live" ? { ...view, instanceId: remoteId(machineId, view.instanceId) } : null;
}

/**
 * `frame` from machine `machineId` as the page reads it: one of the frames a relayed view or request gets back, every
 * field checked, its ids prefixed with the machine's, and its images loaded through this computer; `null` for anything else.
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
			return { t: "media", view, reset, media: media.map(entry => ({ ...entry, src: ownMedia(machineId, entry.src) })), sources };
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
		default:
			return null;
	}
}

/** A relayed request the machine has not answered yet, whose replies go back to the page that sent it. */
interface Asked extends Relayed {
	peer: Peer;
}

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
	/** Each page socket's views of machines' sessions, as its last `watch` named them. */
	readonly #watches = new Map<Socket, Watch>();
	readonly #asked = new Set<Asked>();

	/** `publish` sends a frame to the sockets that follow a view's topic, as `Views` does for this computer's own sessions. */
	constructor(
		readonly links: RelayLinks,
		readonly publish: (topic: string, msg: ServerMsg) => void,
	) {
		links.listen((machineId, frame) => this.#heard(machineId, frame));
	}

	/** Relays `relayed`, settling once the machine handled it; its replies go to `peer`. Refused at once while the machine is not online. */
	async send(peer: Peer, relayed: Relayed): Promise<void> {
		const link = this.links.link(relayed.machineId);
		if (!link) throw new Error("That machine is not in Settings › Machines any more.");
		const asked = { ...relayed, peer };
		this.#asked.add(asked);
		try {
			await link.request(relayed.msg);
		} finally {
			this.#asked.delete(asked);
		}
	}

	/** Socket `ws` now shows `msg`'s views; each machine they name, or named before, is sent every view of it that some page shows. */
	watch(ws: Socket, msg: Watch): void {
		const prev = this.#watches.get(ws);
		const remote = (views: View[]): View[] => views.filter(view => machineOf(view) !== null);
		const next: Watch = { t: "watch", views: remote(msg.views), trajectories: remote(msg.trajectories), media: remote(msg.media) };
		if (FIELDS.some(field => next[field].length > 0)) this.#watches.set(ws, next);
		else this.#watches.delete(ws);
		const machines = new Set(FIELDS.flatMap(field => [...(prev?.[field] ?? []), ...next[field]].map(machineOf)));
		for (const machineId of machines) if (machineId !== null) this.#watchOn(machineId, ws, prev);
	}

	/** Sends machine `machineId` the views some page shows on it; a view `ws` just began to show that another page shows already is left out first, so the machine sends it from scratch. */
	#watchOn(machineId: string, ws: Socket, prev: Watch | undefined): void {
		const link = this.links.link(machineId);
		if (!link) return;
		const mine = (watch: Watch | undefined, field: Field): View[] => (watch?.[field] ?? []).filter(view => machineOf(view) === machineId);
		const shown = (field: Field, skip: Socket | null): Map<string, View> =>
			new Map([...this.#watches].flatMap(([socket, watch]) => (socket === skip ? [] : mine(watch, field))).map(view => [viewKey(view), view]));
		const bare = (view: View): View[] => {
			const remote = view.kind === "live" ? splitRemoteId(view.instanceId) : null;
			return view.kind === "live" && remote ? [{ ...view, instanceId: remote.instanceId }] : [];
		};
		const watch = (left: ReadonlySet<string>): Watch => {
			const field = (name: Field): View[] => [...shown(name, null)].flatMap(([key, view]) => (left.has(`${name}:${key}`) ? [] : bare(view)));
			return { t: "watch", views: field("views"), trajectories: field("trajectories"), media: field("media") };
		};
		const again = new Set<string>();
		for (const field of FIELDS) {
			const before = new Set(mine(prev, field).map(viewKey));
			const others = shown(field, ws);
			for (const view of mine(this.#watches.get(ws), field)) if (!before.has(viewKey(view)) && others.has(viewKey(view))) again.add(`${field}:${viewKey(view)}`);
		}
		if (again.size > 0) link.watch(watch(again));
		link.watch(watch(new Set()));
	}

	/** A frame machine `machineId` sent past its roster: checked, then published to its view's watchers or replied to the page that asked. */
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
			default:
				for (const asked of this.#asked) if (asked.machineId === machineId && answers(asked, msg)) asked.peer.reply(asked.id, msg);
		}
	}
}
