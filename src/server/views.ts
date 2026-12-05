/**
 * What each socket watches: the views it shows, and for each watched view one tail that streams the view's file, shared
 * by every socket showing it. A view whose Overview some socket shows also gets one media tree that collects its images
 * and its subagents', and a view whose Trajectory some socket shows one trajectory tail, each shared the same way. The
 * last views no socket shows any more keep their tails and trees, paused, for a while, so showing one again sends what
 * they hold instead of reading the file again.
 */
import { dirname } from "node:path";
import type { ServerWebSocket } from "bun";
import { MediaTree } from "../media";
import { FileTail } from "../tail";
import type { HeavyFocus } from "./heavy-focus";
import { TrajectoryTail } from "../trajectory";
import type { StartingPrompt } from "../transcript";
import { splitRemoteId } from "../shared/machines";
import type { ServerMsg } from "../shared/protocol";
import type { View } from "../shared/sessions";

export interface SocketData {
	/** The views this socket shows, by {@link viewKey}. */
	views: Map<string, View>;
	/** The views whose Overview this socket shows, by {@link viewKey}. */
	media: Map<string, View>;
	/** The views whose Trajectory this socket shows, by {@link viewKey}. */
	trajectories: Map<string, View>;
	/** The id of the page load this socket belongs to, the same across its reconnects. */
	pageId: string;
	/** The paired phone this socket signed in as, when it did; removing that phone closes it. */
	phoneId?: string;
}
export type Socket = ServerWebSocket<SocketData>;

export const send = (ws: Socket, msg: ServerMsg): void => void ws.send(JSON.stringify(msg));

export const viewKey = (view: View): string =>
	view.kind === "past" ? `past:${view.sessionId}` : `live:${view.instanceId}:${view.agentId ?? ""}`;
/** Where a view's `items` and `work` go. */
export const viewTopic = (key: string): string => `view:${key}`;
/** Where a view's `media` go. */
export const mediaTopic = (key: string): string => `media:${key}`;
/** Where a view's `turns` go. */
export const turnsTopic = (key: string): string => `turns:${key}`;
/** Whether `view` shows a paired machine's session, whose frames the machine relay publishes: no file here backs it. */
const remote = (view: View): boolean => view.kind === "live" && splitRemoteId(view.instanceId) !== null;

/** How many views no socket shows keep their tails and trees, the page's own count of views it keeps. */
const PARKED_VIEWS = 8;
/** How long a view no socket shows keeps them. */
const PARKED_MS = 10 * 60_000;

/** The views some socket watches, by {@link viewKey}, with how many sockets watch each. */
type Watchers = Map<string, { view: View; sockets: number }>;

/**
 * Readers of views no socket shows, by {@link viewKey}, newest last: paused, never poked, until a socket shows the view
 * again or they are closed, the oldest past {@link PARKED_VIEWS} at once and each after {@link PARKED_MS}.
 */
class Parked<T extends { readonly path: string; close(): void }> {
	readonly #entries = new Map<string, { reader: T; timer: Timer }>();

	park(key: string, reader: T): void {
		this.#entries.get(key)?.reader.close();
		this.#take(key);
		const timer = setTimeout(() => this.#take(key)?.close(), PARKED_MS);
		timer.unref();
		this.#entries.set(key, { reader, timer });
		for (const old of this.#entries.keys()) {
			if (this.#entries.size <= PARKED_VIEWS) break;
			this.#take(old)?.close();
		}
	}

	/** The reader view `key` left, when it still reads `path`; a reader of another file is closed. */
	resume(key: string, path: string): T | undefined {
		const reader = this.#take(key);
		if (reader?.path === path) return reader;
		reader?.close();
		return undefined;
	}

	#take(key: string): T | undefined {
		const entry = this.#entries.get(key);
		if (!entry) return undefined;
		clearTimeout(entry.timer);
		this.#entries.delete(key);
		return entry.reader;
	}
}

/**
 * Make `views` the socket's whole set in `field`: it follows each new view's `topic` and leaves the dropped ones', and a
 * view no socket watches any more is handed to `drop`. Returns the views it added.
 */
function rejoin(ws: Socket, field: "views" | "media" | "trajectories", views: View[], watchers: Watchers, topic: (key: string) => string, drop: (key: string) => void): [string, View][] {
	const next = new Map(views.map(view => [viewKey(view), view]));
	const prev = ws.data[field];
	ws.data[field] = next;
	for (const key of prev.keys()) {
		if (next.has(key)) continue;
		ws.unsubscribe(topic(key));
		const entry = watchers.get(key);
		if (entry && --entry.sockets === 0) {
			watchers.delete(key);
			drop(key);
		}
	}
	const added = [...next].filter(([key]) => !prev.has(key));
	for (const [key, view] of added) {
		ws.subscribe(topic(key));
		const entry = watchers.get(key);
		if (entry) entry.sockets++;
		else watchers.set(key, { view, sockets: 1 });
	}
	return added;
}

/** Whether the socket shows a view of live session `instanceId`, or of one of its subagents. */
export const watching = (ws: Socket, instanceId: string): boolean =>
	[...ws.data.views.values()].some(view => view.kind === "live" && view.instanceId === instanceId);

/** The messages that show `view`'s transcript from scratch: `tail`'s items and work once read, empty without a file. A tail still loading gives none: its first read publishes to every subscriber. */
function snapshot(view: View, tail: FileTail | undefined): ServerMsg[] {
	if (!tail) {
		return [
			{ t: "items", view, reset: true, items: [], removed: [] },
			{ t: "work", view, reset: true, files: [] },
		];
	}
	if (!tail.loaded) return [];
	return [
		{ t: "items", view, reset: true, items: tail.snapshot(), removed: [] },
		{ t: "work", view, reset: true, files: tail.files },
	];
}

/** The message that shows `view`'s images from scratch, the same way as {@link snapshot}. */
function mediaSnapshot(view: View, media: MediaTree | undefined): ServerMsg[] {
	if (!media) return [{ t: "media", view, reset: true, media: [], sources: [] }];
	return media.loaded ? [{ t: "media", view, reset: true, media: media.media, sources: media.sources }] : [];
}

export class Views {
	/** Views some socket shows, with how many sockets show each; each has a tail while its file is known. */
	readonly #watched: Watchers = new Map();
	readonly #tails = new Map<string, FileTail>();
	readonly #parkedTails = new Parked<FileTail>();
	/** Views some socket shows the Overview of; each has a media tree while its file is known. */
	readonly #mediaWatched: Watchers = new Map();
	readonly #media = new Map<string, MediaTree>();
	readonly #parkedMedia = new Parked<MediaTree>();
	/** Views some socket shows the Trajectory of; each has a trajectory tail while its file is known. */
	readonly #trajectoryWatched: Watchers = new Map();
	readonly #trajectories = new Map<string, TrajectoryTail>();
	readonly #pathFor: (view: View) => string | null;
	readonly #publish: (topic: string, msg: ServerMsg) => void;
	readonly #startingFor: (instanceId: string) => StartingPrompt | null;
	readonly #focus: HeavyFocus | undefined;

	/**
	 * `pathFor` names the file a view reads, or `null` while it is not known (not listed yet, or no such session).
	 * `startingFor` names a session's starting prompt, which its main view shows last.
	 * `focus` learns the live sessions some socket shows, at each {@link sync}.
	 */
	constructor(pathFor: (view: View) => string | null, publish: (topic: string, msg: ServerMsg) => void, startingFor: (instanceId: string) => StartingPrompt | null, focus?: HeavyFocus) {
		this.#pathFor = pathFor;
		this.#publish = publish;
		this.#startingFor = startingFor;
		this.#focus = focus;
	}

	/**
	 * Make `views` the socket's whole watch set, `media` the views whose images it shows, and `trajectories` the views
	 * whose turns it shows. Views it already shows keep streaming without a fresh transcript, fresh images, or fresh turns.
	 */
	watch(ws: Socket, views: View[], trajectories: View[], media: View[]): void {
		const added = rejoin(ws, "views", views, this.#watched, viewTopic, key => this.#dropTail(key));
		const addedMedia = rejoin(ws, "media", media, this.#mediaWatched, mediaTopic, key => this.#dropMedia(key));
		const addedTrajectories = rejoin(ws, "trajectories", trajectories, this.#trajectoryWatched, turnsTopic, key => {
			this.#trajectories.get(key)?.close();
			this.#trajectories.delete(key);
		});
		this.sync();
		for (const [key, view] of added) if (!remote(view)) for (const msg of snapshot(view, this.#tails.get(key))) send(ws, msg);
		for (const [key, view] of addedMedia) if (!remote(view)) for (const msg of mediaSnapshot(view, this.#media.get(key))) send(ws, msg);
		for (const [key, view] of addedTrajectories) {
			const tail = this.#trajectories.get(key);
			// A tail still loading gives none: its first read publishes to every subscriber.
			if (!remote(view) && (!tail || tail.loaded)) send(ws, { t: "turns", view, reset: true, turns: tail?.turns() ?? [] });
		}
	}

	/** Pause view `key`'s tail, which then stops publishing until a socket shows the view again. */
	#dropTail(key: string): void {
		const tail = this.#tails.get(key);
		if (!tail) return;
		this.#tails.delete(key);
		this.#parkedTails.park(key, tail);
	}

	#dropMedia(key: string): void {
		const media = this.#media.get(key);
		if (!media) return;
		this.#media.delete(key);
		this.#parkedMedia.park(key, media);
	}

	/**
	 * Point every watched view's tail, media tree, and trajectory tail at its current file: the file shows up, the host
	 * switches sessions, a subagent registers. A paused tail or tree of the same file resumes, and reads what it missed.
	 * Then tell the focus which live sessions the sockets show, whose session ids may have changed with them.
	 */
	sync(): void {
		this.#focus?.show(new Set([...this.#watched.values()].flatMap(({ view }) => (view.kind === "live" ? [view.instanceId] : []))));
		for (const [key, { view }] of this.#watched) {
			const path = this.#pathFor(view);
			const previous = this.#tails.get(key);
			if (previous?.path === path) continue;
			previous?.close();
			this.#tails.delete(key);
			if (!path) {
				if (previous) for (const msg of snapshot(view, undefined)) this.#publish(viewTopic(key), msg);
				continue;
			}
			const tail =
				this.#parkedTails.resume(key, path) ??
				new FileTail(
					path,
					(reset, items, removed, appends) => this.#publish(viewTopic(key), { t: "items", view, reset, items, removed, ...(appends.length > 0 ? { appends } : {}) }),
					(reset, files) => this.#publish(viewTopic(key), { t: "work", view, reset, files }),
				);
			this.#tails.set(key, tail);
			tail.poke();
			if (view.kind === "live" && view.agentId === null) this.starting(view.instanceId);
		}
		for (const [key, { view }] of this.#mediaWatched) {
			const path = this.#pathFor(view);
			const previous = this.#media.get(key);
			if (previous?.path === path) continue;
			previous?.close();
			this.#media.delete(key);
			if (!path) {
				if (previous) for (const msg of mediaSnapshot(view, undefined)) this.#publish(mediaTopic(key), msg);
				continue;
			}
			const media =
				this.#parkedMedia.resume(key, path) ??
				new MediaTree(path, view.kind === "live" ? view.agentId : null, (reset, list, sources) => this.#publish(mediaTopic(key), { t: "media", view, reset, media: list, sources }));
			this.#media.set(key, media);
			media.poke(path);
		}
		for (const [key, { view }] of this.#trajectoryWatched) {
			const path = this.#pathFor(view);
			const previous = this.#trajectories.get(key);
			if (previous?.path === path) continue;
			previous?.close();
			this.#trajectories.delete(key);
			if (!path) {
				if (previous) this.#publish(turnsTopic(key), { t: "turns", view, reset: true, turns: [] });
				continue;
			}
			const tail = new TrajectoryTail(path, (reset, turns) => this.#publish(turnsTopic(key), { t: "turns", view, reset, turns }));
			this.#trajectories.set(key, tail);
			tail.poke();
		}
	}

	/** The whole text under `key` of the trajectory of `view`, while some socket shows its Trajectory. */
	stepText(view: View, key: string): string | null {
		return this.#trajectories.get(viewKey(view))?.fullText(key) ?? null;
	}

	/** Let go of what would outlive the server: the focus file. */
	close(): void {
		this.#focus?.close();
	}

	/** Send the socket `view`'s transcript from scratch again, when it shows the view: its copy fell out of step with the server's. */
	resync(ws: Socket, view: View): void {
		const key = viewKey(view);
		if (ws.data.views.has(key)) for (const msg of snapshot(view, this.#tails.get(key))) send(ws, msg);
	}

	/**
	 * The watcher does not report every append: on macOS a burst of writes can surface
	 * only as events for omp's `.<file>.lock` sidecar. Any change in a directory therefore
	 * re-reads every tail in it; a re-read with nothing new costs one `stat`.
	 */
	poke(changedPath: string): void {
		const dir = dirname(changedPath);
		for (const tail of this.#tails.values()) if (dirname(tail.path) === dir) tail.poke();
		for (const media of this.#media.values()) if (media.covers(changedPath)) media.poke(changedPath);
		for (const tail of this.#trajectories.values()) if (dirname(tail.path) === dir) tail.poke();
	}

	/** A live agent event of session `instanceId`'s main agent. */
	applyEvent(instanceId: string, event: unknown): void {
		this.#tails.get(viewKey({ kind: "live", instanceId, agentId: null }))?.live(t => [...t.applyEvent(event), ...t.setStarting(this.#startingFor(instanceId))]);
	}

	/** Session `instanceId`'s starting prompt changed. */
	starting(instanceId: string): void {
		this.#tails.get(viewKey({ kind: "live", instanceId, agentId: null }))?.live(t => t.setStarting(this.#startingFor(instanceId)));
	}

	/** An out-of-band line for session `instanceId` (`agentId` null) or one of its subagents. */
	note(instanceId: string, agentId: string | null, level: "info" | "warning" | "error", text: string): void {
		this.#tails.get(viewKey({ kind: "live", instanceId, agentId }))?.live(t => t.note(level, text));
	}
}
