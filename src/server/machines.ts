/**
 * Settings › Machines: the other computers whose servers this one pairs with as a phone would, their device keys in
 * `machines.json`, and whether each answers on this build. No page ever gets a key: {@link Machines.list} leaves them out.
 */
import { statSync } from "node:fs";
import { hostname } from "node:os";
import { JsonFile } from "../fs";
import { errorText, isNonEmpty, isObject, parseJson } from "../json";
import { machinesFile } from "../paths";
import { SOCKET_PROTOCOL, SOCKET_TOKEN_PREFIX } from "../shared/access";
import { MACHINE_NAME_MAX, type MachineState, type MachineView } from "../shared/machines";

/** One machine as the file keeps it: `token` and `mediaKey` are what its Phone access pairing gave this computer, never its main token. */
export interface MachineRecord {
	id: string;
	name: string;
	url: string;
	token: string;
	mediaKey: string;
	addedAt: string;
}

/** What one check of a machine found. */
export type CheckResult = "online" | "offline" | "needs-update";

/** How often the server checks every machine. */
const CHECK_EVERY_MS = 60_000;
/** How long a pairing or a check waits for the machine. */
const WAIT_MS = 10_000;

/** Bun's `WebSocket`, which takes headers such as `Origin`; the DOM library's declaration, which the page needs, hides that constructor from the type checker. */
const BunWebSocket = WebSocket as unknown as new (url: string, options: Bun.WebSocketOptions) => WebSocket;

/** A change the machines list refuses, with the HTTP status its route answers. */
export class MachineError extends Error {
	constructor(
		readonly status: number,
		message: string,
	) {
		super(message);
	}
}

function parseRecord(json: unknown): MachineRecord | null {
	if (!isObject(json)) return null;
	const { id, name, url, token, mediaKey, addedAt } = json;
	if (!isNonEmpty(id) || !isNonEmpty(name) || !isNonEmpty(url) || !isNonEmpty(token) || !isNonEmpty(mediaKey) || !isNonEmpty(addedAt)) return null;
	return { id, name, url, token, mediaKey, addedAt };
}

function parseList(json: unknown): MachineRecord[] | null {
	if (!isObject(json) || !Array.isArray(json.machines)) return null;
	const records = json.machines.map(parseRecord);
	return records.every(record => record !== null) ? records : null;
}

/** Whether an account other than the user's could read `path`, whose keys may then be known; a missing file is private. */
function readableByOthers(path: string): boolean {
	try {
		return (statSync(path).mode & 0o077) !== 0;
	} catch (err) {
		return !(isObject(err) && err.code === "ENOENT");
	}
}

/** This computer as a remote's Paired phones list names it: its host name, in the characters the pairing accepts. */
export function thisDeviceName(): string {
	return (
		hostname()
			.replace(/\.local$/, "")
			.replace(/[^\p{L}\p{N} .'_-]/gu, "")
			.slice(0, MACHINE_NAME_MAX) || "Computer"
	);
}

/** A slug of `name` no machine in `taken` has, which never holds the `~` a remote session's id will be prefixed with. */
function freeId(name: string, taken: ReadonlySet<string>): string {
	const base =
		name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, "")
			.slice(0, 24) || "machine";
	let id = base;
	for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
	return id;
}

/**
 * Trades the one-time `code` of the machine at `url` for this computer's own device key, as a phone does: a POST to its
 * `/api/phone-access/pair` with its own origin, naming this computer `name`.
 */
export async function pairWith(url: string, code: string, name: string): Promise<{ token: string; mediaKey: string }> {
	const { origin, host } = new URL(url);
	let res: Response;
	try {
		res = await fetch(`${origin}/api/phone-access/pair`, {
			method: "POST",
			headers: { origin, "content-type": "application/json" },
			body: JSON.stringify({ code, name }),
			redirect: "error",
			signal: AbortSignal.timeout(WAIT_MS),
		});
	} catch (err) {
		throw new MachineError(502, `Cannot reach ${host}: ${errorText(err)}`);
	}
	const body: unknown = await res.json().catch(() => null);
	if (res.status === 401) throw new MachineError(400, "That pairing link does not work: it was used, expired, or mistyped. Click Pair a phone on that machine for a new one.");
	if (res.status === 403) throw new MachineError(409, `${host} refused the pairing. Turn on Phone access there and try again.`);
	if (res.ok && isObject(body) && isNonEmpty(body.token) && isNonEmpty(body.mediaKey)) return { token: body.token, mediaKey: body.mediaKey };
	throw new MachineError(502, `${host} did not pair: ${isObject(body) && typeof body.error === "string" ? body.error : `HTTP ${res.status}`}`);
}

/**
 * One look at the machine's socket, signed in with its device key: `online` when it greets with `build`, `needs-update`
 * when it greets with another, `offline` when it refuses, fails, or says nothing within `waitMs`.
 */
export function checkMachine({ url, token }: Pick<MachineRecord, "url" | "token">, build: string, waitMs = WAIT_MS): Promise<CheckResult> {
	const { origin } = new URL(url);
	const { promise, resolve } = Promise.withResolvers<CheckResult>();
	let socket: WebSocket | null = null;
	const settle = (state: CheckResult): void => {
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

/** The machines in `machines.json`, and the state each was last checked in. */
export class Machines {
	readonly #file: JsonFile<MachineRecord[]>;
	#records: MachineRecord[];
	readonly #states = new Map<string, MachineState>();
	/** When each machine last answered, since this server started. */
	readonly #lastSeen = new Map<string, string>();
	#timer: Timer | null = null;

	/** `build` is the page build this server serves, which a machine must serve too. */
	constructor(
		readonly build: string,
		file = machinesFile,
		readonly deviceName = thisDeviceName(),
	) {
		this.#file = new JsonFile(file, { parse: parseList, toJson: machines => ({ machines }), holds: "a machines list", onInvalid: "ignore", mode: 0o600 });
		if (readableByOthers(file)) {
			// Another account may already have read these keys: start empty, so the next save replaces the file at 0600, rather than use them.
			console.error(`omp-agents: ignoring ${file}, which other accounts can read; pair the machines again`);
			this.#records = [];
		} else this.#records = this.#file.load() ?? [];
	}

	/** The machines as a page sees them, without their keys. */
	list(): MachineView[] {
		return this.#records.map(({ id, name, url }) => ({ id, name, url, state: this.#states.get(id) ?? { kind: "checking" } }));
	}

	/** Pairs with the machine at `url` through its one-time `code`, keeps it as `name`, and checks it once. */
	async add(url: string, code: string, name: string): Promise<MachineView[]> {
		const { host } = new URL(url);
		if (this.#records.some(record => record.url === url)) throw new MachineError(409, `${host} is already in the list.`);
		const { token, mediaKey } = await pairWith(url, code, this.deviceName);
		const record: MachineRecord = { id: freeId(name, new Set(this.#records.map(entry => entry.id))), name, url, token, mediaKey, addedAt: new Date().toISOString() };
		this.#records = [...this.#records, record];
		this.#file.save(this.#records);
		await this.#check(record);
		return this.list();
	}

	rename(id: string, name: string): MachineView[] {
		this.#find(id);
		this.#records = this.#records.map(record => (record.id === id ? { ...record, name } : record));
		this.#file.save(this.#records);
		return this.list();
	}

	/** Forgets the machine and its key here; its own Paired phones list keeps this computer until it is removed there. */
	remove(id: string): MachineView[] {
		this.#find(id);
		this.#records = this.#records.filter(record => record.id !== id);
		this.#states.delete(id);
		this.#lastSeen.delete(id);
		this.#file.save(this.#records);
		return this.list();
	}

	/** Checks every machine now, then every minute until {@link stop}. */
	start(): void {
		void this.checkAll();
		this.#timer = setInterval(() => void this.checkAll(), CHECK_EVERY_MS);
		this.#timer.unref();
	}

	stop(): void {
		clearInterval(this.#timer ?? undefined);
		this.#timer = null;
	}

	async checkAll(): Promise<void> {
		await Promise.all(this.#records.map(record => this.#check(record)));
	}

	#find(id: string): MachineRecord {
		const record = this.#records.find(entry => entry.id === id);
		if (!record) throw new MachineError(404, "That machine is not in the list.");
		return record;
	}

	async #check(record: MachineRecord): Promise<void> {
		const found = await checkMachine(record, this.build);
		const current = this.#records.find(entry => entry.id === record.id);
		// Removed, or removed and added again under the same id, while the check ran.
		if (!current || current.token !== record.token) return;
		if (found === "online") this.#lastSeen.set(record.id, new Date().toISOString());
		const next: MachineState = found === "offline" ? { kind: "offline", lastSeenAt: this.#lastSeen.get(record.id) ?? null } : { kind: found };
		if (this.#states.get(record.id)?.kind !== next.kind) console.log(`omp-agents: machine ${current.name} (${current.url}) is ${next.kind === "needs-update" ? "on another build" : next.kind}`);
		this.#states.set(record.id, next);
	}
}
