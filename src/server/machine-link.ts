/**
 * One machine's link from this computer's server, which owns whether the machine answers on this build: a persistent
 * socket to its `/ws` that keeps the roster the machine pushes, and reconnects with backoff when it drops.
 */
import { isObject, parseJson } from "../json";
import { SOCKET_PROTOCOL, SOCKET_TOKEN_PREFIX } from "../shared/access";
import { type MachineState, remoteId } from "../shared/machines";
import type { RosterHost, RowMachine } from "../shared/sessions";
import { parseRemoteHost } from "./remote-host";

/** How long a connect waits for the machine's first frame. */
const WAIT_MS = 10_000;

/** How long the link waits before it reconnects: `firstMs` after the first failure, doubling up to `maxMs`; and how long a connect waits for the first frame. */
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

	/**
	 * The machine's sessions as this computer's page lists them: ids prefixed with the machine's, `machine` set, and,
	 * while it is offline, the rows last heard with when; none while it runs another build or before it first answers.
	 */
	rows(): RosterHost[] {
		if (this.#rows) return this.#rows;
		const state = this.#state;
		if (state.kind !== "online" && state.kind !== "offline") return (this.#rows = []);
		const machine: RowMachine = { ...this.machine, lastSeenAt: state.kind === "offline" ? state.lastSeenAt : null };
		this.#rows = [...this.#hosts.values()].map(host => ({ ...host, instanceId: remoteId(machine.id, host.instanceId), machine }));
		return this.#rows;
	}

	rename(name: string): void {
		this.machine.name = name;
		this.#changed();
	}

	/** Connects to the machine and stays connected until {@link close}; a closed link connects again. */
	start(): void {
		this.#closed = false;
		if (!this.#socket && !this.#retry) this.#connect();
	}

	close(): void {
		this.#closed = true;
		clearTimeout(this.#retry ?? undefined);
		this.#retry = null;
		const socket = this.#socket;
		this.#socket = null;
		socket?.close();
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
			this.#set({ kind: "online" });
		};
		socket.onclose = () => {
			clearTimeout(silence);
			if (this.#socket !== socket) return;
			this.#socket = null;
			this.#dropped();
		};
	}

	/** The socket failed or closed: the machine goes offline, keeping its rows, unless it runs another build, and the link retries after the next delay. */
	#dropped(): void {
		if (this.#closed) return;
		if (this.#state.kind === "online") this.#lastSeenAt = new Date().toISOString();
		if (this.#state.kind !== "needs-update") this.#set({ kind: "offline", lastSeenAt: this.#lastSeenAt });
		this.#retry = setTimeout(() => this.#connect(), this.#delay);
		this.#retry.unref();
		this.#delay = Math.min(this.#delay * 2, this.timing.maxMs);
	}

	/** A frame after the greeting: the roster, whole or as a change, is kept; the rest waits for the relay. */
	#heard(frame: unknown): void {
		if (!isObject(frame) || frame.t !== "roster" || !Array.isArray(frame.hosts) || !Array.isArray(frame.removed)) return;
		if (frame.reset === true) this.#hosts.clear();
		for (const id of frame.removed) if (typeof id === "string") this.#hosts.delete(id);
		// A row that fails to parse, or that the machine relays from a machine of its own, is left out.
		for (const value of frame.hosts) {
			const host = parseRemoteHost(value);
			if (host) this.#hosts.set(host.instanceId, host);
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
	}
}
