/**
 * One machine's link from this computer's server, which owns whether the machine answers on this build: a persistent
 * socket to its `/ws` that keeps the roster the machine pushes, relays what a page sends to the machine's sessions, reads
 * what the machine says of itself each time it connects, and reconnects with backoff when it drops.
 */
import { isObject, parseJson } from "../json";
import { SOCKET_PROTOCOL, SOCKET_TOKEN_PREFIX } from "../shared/access";
import { type MachineFacts, type MachineState, machineRefusal, parseMachineFacts, remoteId, SYSTEM_FACTS_PATH } from "../shared/machines";
import type { ClientMsg } from "../shared/protocol";
import type { RosterHost, RowMachine } from "../shared/sessions";
import { inOrder, type Workspace, type WorkspaceList } from "../shared/workspaces";
import { parseRemoteHost } from "./remote-host";

/** How long a connect waits for the machine's first frame, a relayed request for its `done`, and a fetch of its media or its facts for an answer. */
const WAIT_MS = 10_000;

/** How long the link waits before it reconnects: `firstMs` after the first failure, doubling up to `maxMs`; and how long a connect, a relayed request, or a fetch of its media or its facts waits for the machine. */
export interface LinkTiming {
	firstMs: number;
	maxMs: number;
	waitMs: number;
}

const TIMING: LinkTiming = { firstMs: 1_000, maxMs: 60_000, waitMs: WAIT_MS };

/** Bun's `WebSocket`, which takes headers such as `Origin`; the DOM library's declaration, which the page needs, hides that constructor from the type checker. */
const BunWebSocket = WebSocket as unknown as new (url: string, options: Bun.WebSocketOptions) => WebSocket;

/** A socket to the `/ws` of the machine at `url`, signed in as a paired device with `token` and sent with the machine's own origin, as `admitSocket` wants. */
function openSocket(url: string, token: string): WebSocket {
	const { origin } = new URL(url);
	return new BunWebSocket(`${origin.replace(/^http/, "ws")}/ws`, { headers: { origin }, protocols: [SOCKET_PROTOCOL, `${SOCKET_TOKEN_PREFIX}${token}`] });
}

/** Whether `frame`, a machine's first, is the `build` frame of `build`; any other first frame is a build from before it, which also differs. */
const greetsWith = (frame: unknown, build: string): boolean => isObject(frame) && frame.t === "build" && frame.id === build;

const isWorkspaces = (value: unknown): value is Workspace[] => Array.isArray(value) && value.every(entry => isObject(entry) && typeof entry.cwd === "string" && typeof entry.cwdDisplay === "string");

/**
 * The link to `machine` at `url`, signed in with its device key `token`, which must serve the page build `build`. Once
 * {@link start}ed it keeps a socket open, keeps the roster the machine pushes, and calls `onChange` when its state or
 * its rows change.
 */
export class MachineLink {
	#state: MachineState = { kind: "checking" };
	/** When the machine last answered, since this server started. */
	#lastSeenAt: string | null = null;
	#socket: WebSocket | null = null;
	#retry: Timer | null = null;
	#delay: number;
	#closed = false;
	/** The machine's live sessions as it last pushed them, by its own `instanceId`. */
	readonly #hosts = new Map<string, RosterHost>();
	/** {@link rows} as last built, until the state, the name, or the hosts change. */
	#rows: RosterHost[] | null = null;
	/** The `watch` the relay last sent, which every connect sends again. */
	#watch: Extract<ClientMsg, { t: "watch" }> | null = null;
	/** The workspaces the machine last listed, added and hidden, in its own paths. */
	#workspaces: WorkspaceList<Workspace> = { added: [], hidden: [], order: [] };
	/** What the machine said of itself the last time a read of it succeeded, kept while it is offline. */
	#facts: MachineFacts | null = null;
	/** The relayed requests the machine has not answered, by the `ack` this link gave each. */
	readonly #pending = new Map<number, { settled: PromiseWithResolvers<void>; timer: Timer }>();
	/** The ids of every session the machine listed since this server started, which a tool can still resume there once it stops running. */
	readonly #ran = new Set<string>();
	/** The calls of {@link rowOf} still waiting, each told whenever the rows change. */
	readonly #rowWaits = new Set<() => void>();
	#nextAck = 1;
	/** Where each frame after the greeting goes that is neither the roster nor a `done`: the relay checks and routes it. */
	onFrame: (frame: Record<string, unknown>) => void = () => {};

	/** Settles {@link firstState} with the first state the link reaches after `checking`. */
	readonly #first = Promise.withResolvers<MachineState>();

	constructor(
		readonly machine: { id: string; name: string },
		readonly url: string,
		readonly token: string,
		readonly build: string,
		readonly onChange: () => void,
		readonly timing: LinkTiming = TIMING,
	) {
		this.#delay = timing.firstMs;
	}

	/** The state of the link's first connect: online, offline, or needs update. */
	firstState(): Promise<MachineState> {
		return this.#first.promise;
	}

	get state(): MachineState {
		return this.#state;
	}

	get facts(): MachineFacts | null {
		return this.#facts;
	}

	/**
	 * The machine's sessions as this computer's page lists them: ids prefixed with the machine's, `machine` set, and,
	 * while it is offline, the rows last heard with when; none while it runs another build or before it first answers.
	 */
	rows(): RosterHost[] {
		if (this.#rows) return this.#rows;
		const state = this.#state;
		if (state.kind !== "online" && state.kind !== "offline") return (this.#rows = []);
		const machine: RowMachine = { ...this.machine, lastSeenAt: state.kind === "offline" ? state.lastSeenAt : null, os: this.#facts?.os ?? null };
		this.#rows = [...this.#hosts.values()].map(host => ({ ...host, instanceId: remoteId(machine.id, host.instanceId), machine }));
		return this.#rows;
	}

	/** The directories a new session on the machine may start in: those its sessions run in, then the workspaces it lists, less the hidden ones, in the order it puts them. */
	workspaces(): Workspace[] {
		const hidden = new Set(this.#workspaces.hidden.map(entry => entry.cwd));
		const listed = new Map<string, Workspace>();
		for (const { cwd, cwdDisplay } of [...this.#hosts.values(), ...this.#workspaces.added]) if (!hidden.has(cwd) && !listed.has(cwd)) listed.set(cwd, { cwd, cwdDisplay });
		return inOrder(
			[...listed.values()],
			this.#workspaces.order.map(entry => entry.cwd),
		);
	}

	rename(name: string): void {
		this.machine.name = name;
		this.#changed();
	}

	/** Whether the machine listed session `sessionId` since this server started. */
	ran(sessionId: string): boolean {
		return this.#ran.has(sessionId);
	}

	/** The row of the machine's session `id`, prefixed as {@link rows} has it, once the machine lists it; `null` when it does not within `waitMs`. */
	rowOf(id: string, waitMs = this.timing.waitMs): Promise<RosterHost | null> {
		const find = () => this.rows().find(row => row.instanceId === id) ?? null;
		const found = find();
		if (found) return Promise.resolve(found);
		const { promise, resolve } = Promise.withResolvers<RosterHost | null>();
		const settle = (row: RosterHost | null) => {
			clearTimeout(timer);
			this.#rowWaits.delete(check);
			resolve(row);
		};
		const check = () => {
			const row = find();
			if (row) settle(row);
		};
		const timer = setTimeout(() => settle(null), waitMs);
		this.#rowWaits.add(check);
		return promise;
	}

	/** Why a message to the machine is refused now: offline, or on another build; `null` while it is online. */
	refusal(): string | null {
		return this.#state.kind === "online" && !this.#socket ? `${this.machine.name} is offline` : machineRefusal(this.machine.name, this.#state);
	}

	/** Sends the machine `msg`, the views some page shows on it, now while online and again on every connect. */
	watch(msg: Extract<ClientMsg, { t: "watch" }>): void {
		this.#watch = msg;
		if (this.#state.kind === "online") this.#socket?.send(JSON.stringify(msg));
	}

	/** Relays `msg`, settling once the machine handled it, with the machine's error, or failing after `waitMs`, the link's wait unless given; refused at once with {@link refusal}, never queued. */
	request(msg: ClientMsg, waitMs = this.timing.waitMs): Promise<void> {
		const refusal = this.refusal();
		const socket = this.#socket;
		if (refusal !== null || !socket) return Promise.reject(new Error(refusal ?? `${this.machine.name} is offline`));
		const ack = this.#nextAck++;
		const settled = Promise.withResolvers<void>();
		const timer = setTimeout(() => {
			this.#pending.delete(ack);
			settled.reject(new Error(`${this.machine.name} did not answer`));
		}, waitMs);
		this.#pending.set(ack, { settled, timer });
		socket.send(JSON.stringify({ ...msg, ack, floor: Math.min(...this.#pending.keys()) }));
		return settled.promise;
	}

	/** Connects to the machine and stays connected until {@link close}; a closed link connects again. */
	start(): void {
		this.#closed = false;
		if (!this.#socket && !this.#retry) this.#connect();
	}

	/** Retries the socket from the shortest delay, as after a first failure: the machine restarts on purpose, such as after an update this computer asked for. */
	reconnectSoon(): void {
		if (this.#closed || this.#socket) return;
		clearTimeout(this.#retry ?? undefined);
		this.#delay = this.timing.firstMs;
		this.#retry = setTimeout(() => this.#connect(), this.#delay);
		this.#retry.unref();
	}

	close(): void {
		this.#closed = true;
		clearTimeout(this.#retry ?? undefined);
		this.#retry = null;
		const socket = this.#socket;
		this.#socket = null;
		socket?.close();
		this.#failPending();
	}

	/** Every relayed request still waiting fails: the socket that carried it is gone, so its answer never comes. */
	#failPending(): void {
		const error = new Error(`${this.machine.name} is offline`);
		for (const { settled, timer } of this.#pending.values()) {
			clearTimeout(timer);
			settled.reject(error);
		}
		this.#pending.clear();
	}

	#connect(): void {
		this.#retry = null;
		let socket: WebSocket;
		try {
			socket = openSocket(this.url, this.token);
		} catch {
			this.#dropped();
			return;
		}
		this.#socket = socket;
		let greeted = false;
		const silence = setTimeout(() => socket.close(), this.timing.waitMs);
		socket.onmessage = event => {
			if (this.#socket !== socket) return;
			const frame = parseJson(String(event.data));
			if (greeted) {
				this.#heard(frame);
				return;
			}
			greeted = true;
			clearTimeout(silence);
			if (!greetsWith(frame, this.build)) {
				// Frame shapes change between builds, so nothing from another build reaches a page.
				this.#hosts.clear();
				this.#set({ kind: "needs-update" });
				socket.close();
				return;
			}
			this.#delay = this.timing.firstMs;
			this.#lastSeenAt = new Date().toISOString();
			// The machine's ledger answers requests only from a page that resumed, and streams only the views watched.
			socket.send(JSON.stringify({ t: "resume", frames: [] }));
			if (this.#watch) socket.send(JSON.stringify(this.#watch));
			this.#set({ kind: "online" });
			void this.#readFacts();
		};
		socket.onclose = () => {
			clearTimeout(silence);
			if (this.#socket !== socket) return;
			this.#socket = null;
			this.#dropped();
		};
	}

	/** Reads the machine's facts over HTTP, signed in as the socket is; a failed or malformed read keeps the last ones, and only a change is pushed. */
	async #readFacts(): Promise<void> {
		const { origin } = new URL(this.url);
		const json: unknown = await fetch(`${origin}${SYSTEM_FACTS_PATH}`, { redirect: "error", signal: AbortSignal.timeout(this.timing.waitMs), headers: { authorization: `Bearer ${this.token}`, origin } })
			.then(answer => (answer.ok ? answer.json() : null))
			.catch(() => null);
		const facts = parseMachineFacts(json);
		if (!facts || this.#closed || JSON.stringify(facts) === JSON.stringify(this.#facts)) return;
		this.#facts = facts;
		this.#changed();
	}

	/** The socket failed or closed: the machine goes offline, keeping its rows, unless it runs another build, and the link retries after the next delay. */
	#dropped(): void {
		this.#failPending();
		if (this.#closed) return;
		if (this.#state.kind === "online") this.#lastSeenAt = new Date().toISOString();
		if (this.#state.kind !== "needs-update") this.#set({ kind: "offline", lastSeenAt: this.#lastSeenAt });
		this.#retry = setTimeout(() => this.#connect(), this.#delay);
		this.#retry.unref();
		this.#delay = Math.min(this.#delay * 2, this.timing.maxMs);
	}

	/** A frame after the greeting: the roster, whole or as a change, and the workspaces list are kept; a `done` settles its request; the rest goes to the relay. */
	#heard(frame: unknown): void {
		if (!isObject(frame)) return;
		if (frame.t === "done") {
			const pending = typeof frame.ack === "number" ? this.#pending.get(frame.ack) : undefined;
			if (!pending || typeof frame.ack !== "number") return;
			this.#pending.delete(frame.ack);
			clearTimeout(pending.timer);
			if (typeof frame.error === "string") pending.settled.reject(new Error(frame.error));
			else pending.settled.resolve();
			return;
		}
		if (frame.t === "workspaces") {
			const { list } = frame;
			if (isObject(list) && isWorkspaces(list.added) && isWorkspaces(list.hidden)) this.#workspaces = { added: list.added, hidden: list.hidden, order: isWorkspaces(list.order) ? list.order : [] };
			return;
		}
		if (frame.t !== "roster") {
			this.onFrame(frame);
			return;
		}
		if (!Array.isArray(frame.hosts) || !Array.isArray(frame.removed)) return;
		if (frame.reset === true) this.#hosts.clear();
		for (const id of frame.removed) if (typeof id === "string") this.#hosts.delete(id);
		// A row that fails to parse, or that the machine relays from a machine of its own, is left out.
		for (const value of frame.hosts) {
			const host = parseRemoteHost(value);
			if (!host) continue;
			this.#hosts.set(host.instanceId, host);
			this.#ran.add(host.sessionId);
		}
		this.#changed();
	}

	#set(next: MachineState): void {
		const same = next.kind === this.#state.kind && (next.kind !== "offline" || this.#state.kind !== "offline" || next.lastSeenAt === this.#state.lastSeenAt);
		if (next.kind !== this.#state.kind) console.log(`omp-agents: machine ${new URL(this.url).host} is ${next.kind === "needs-update" ? "on another build" : next.kind}`);
		this.#state = next;
		if (next.kind !== "checking") this.#first.resolve(next);
		if (!same) this.#changed();
	}

	#changed(): void {
		this.#rows = null;
		this.onChange();
		for (const check of [...this.#rowWaits]) check();
	}
}
