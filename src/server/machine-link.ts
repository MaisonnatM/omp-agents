/**
 * One machine's link from this computer's server, which owns whether the machine answers on this build. Step 3.2
 * probes it once a minute; step 3.3 replaces the probe with a persistent socket that retries with backoff, behind the
 * same {@link MachineLink.state}.
 */
import { isObject, parseJson } from "../json";
import { SOCKET_PROTOCOL, SOCKET_TOKEN_PREFIX } from "../shared/access";
import type { MachineState } from "../shared/machines";

/** What one probe of a machine found. */
export type ProbeResult = "online" | "offline" | "needs-update";

/** How often a started link probes its machine. */
const PROBE_EVERY_MS = 60_000;
/** How long a probe waits for the machine's first frame. */
const WAIT_MS = 10_000;

/** Bun's `WebSocket`, which takes headers such as `Origin`; the DOM library's declaration, which the page needs, hides that constructor from the type checker. */
const BunWebSocket = WebSocket as unknown as new (url: string, options: Bun.WebSocketOptions) => WebSocket;

/**
 * One look at the socket of the machine at `url`, signed in with its device key `token`: `online` when it greets with
 * `build`, `needs-update` when it greets with another, `offline` when it refuses, fails, or says nothing within `waitMs`.
 */
export function probeMachine(url: string, token: string, build: string, waitMs = WAIT_MS): Promise<ProbeResult> {
	const { origin } = new URL(url);
	const { promise, resolve } = Promise.withResolvers<ProbeResult>();
	let socket: WebSocket | null = null;
	const settle = (state: ProbeResult): void => {
		clearTimeout(timer);
		resolve(state);
		socket?.close();
	};
	const timer = setTimeout(() => settle("offline"), waitMs);
	try {
		socket = new BunWebSocket(`${origin.replace(/^http/, "ws")}/ws`, { headers: { origin }, protocols: [SOCKET_PROTOCOL, `${SOCKET_TOKEN_PREFIX}${token}`] });
	} catch {
		settle("offline");
		return promise;
	}
	socket.onmessage = event => {
		const frame = parseJson(String(event.data));
		// Every build sends `build` first; a first frame of any other shape is a build from before it, which also differs.
		settle(isObject(frame) && frame.t === "build" && frame.id === build ? "online" : "needs-update");
	};
	socket.onerror = () => settle("offline");
	socket.onclose = () => settle("offline");
	return promise;
}

/** The link to the machine at `url`, signed in with its device key `token`, which must serve the page build `build`. */
export class MachineLink {
	#state: MachineState = { kind: "checking" };
	/** When the machine last answered, since this server started. */
	#lastSeenAt: string | null = null;
	#timer: Timer | null = null;
	#closed = false;

	constructor(
		readonly url: string,
		readonly token: string,
		readonly build: string,
	) {}

	get state(): MachineState {
		return this.#state;
	}

	/** Probes the machine now; a link closed meanwhile keeps its last state. */
	async check(): Promise<void> {
		const found = await probeMachine(this.url, this.token, this.build);
		if (this.#closed) return;
		if (found === "online") this.#lastSeenAt = new Date().toISOString();
		const next: MachineState = found === "offline" ? { kind: "offline", lastSeenAt: this.#lastSeenAt } : { kind: found };
		if (next.kind !== this.#state.kind) console.log(`omp-agents: machine ${new URL(this.url).host} is ${next.kind === "needs-update" ? "on another build" : next.kind}`);
		this.#state = next;
	}

	/** Probes the machine every minute until {@link close}. */
	start(): void {
		this.#timer = setInterval(() => void this.check(), PROBE_EVERY_MS);
		this.#timer.unref();
	}

	close(): void {
		this.#closed = true;
		clearInterval(this.#timer ?? undefined);
		this.#timer = null;
	}
}
