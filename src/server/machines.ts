/**
 * Settings › Machines: the other computers whose servers this one pairs with as a phone would, and their device keys in
 * `machines.json`. Each machine's {@link MachineLink} owns whether it answers. No page ever gets a key: {@link Machines.list} leaves them out.
 */
import { hostname } from "node:os";
import { JsonFile } from "../fs";
import { errorText, isNonEmpty, isObject } from "../json";
import { machinesFile } from "../paths";
import { toDeviceName } from "../shared/access";
import type { MachineView } from "../shared/machines";
import type { RosterHost } from "../shared/sessions";
import { MachineLink } from "./machine-link";

/** One machine as the file keeps it: `token` and `mediaKey` are what its Phone access pairing gave this computer, never its main token. */
export interface MachineRecord {
	id: string;
	name: string;
	url: string;
	token: string;
	mediaKey: string;
	addedAt: string;
}

/** How long a pairing waits for the machine. */
const PAIR_WAIT_MS = 10_000;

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

/** This computer as a remote's Paired phones list names it: its host name, in the characters the pairing accepts. */
export function thisDeviceName(): string {
	return toDeviceName(hostname().replace(/\.local$/, "")) || "Computer";
}

/** A slug of `name` no machine in `taken` has, which never holds the `~` a remote session's id will be prefixed with. */
export function freeId(name: string, taken: ReadonlySet<string>): string {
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
			signal: AbortSignal.timeout(PAIR_WAIT_MS),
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

/** The machines in `machines.json`, each with its link. */
export class Machines {
	readonly #file: JsonFile<MachineRecord[]>;
	#records: MachineRecord[];
	/** Each machine's link, by id. */
	readonly #links = new Map<string, MachineLink>();
	#started = false;
	/** Runs when a machine's state or rows change, so the roster pushes them. */
	#onChange: () => void = () => {};

	/** `build` is the page build this server serves, which a machine must serve too. */
	constructor(
		readonly build: string,
		file = machinesFile,
		readonly deviceName = thisDeviceName(),
	) {
		this.#file = new JsonFile(file, { parse: parseList, toJson: machines => ({ machines }), holds: "a machines list", onInvalid: "ignore", mode: 0o600, secret: true });
		this.#records = this.#file.load() ?? [];
		for (const record of this.#records) this.#links.set(record.id, this.#linkFor(record));
	}

	/** The machines as a page sees them, without their keys. */
	list(): MachineView[] {
		return this.#records.map(({ id, name, url }) => ({ id, name, url, state: this.#links.get(id)?.state ?? { kind: "checking" } }));
	}

	/** Every machine's sessions as the roster merges them, with namespaced ids and `machine` set. */
	hosts(): RosterHost[] {
		return [...this.#links.values()].flatMap(link => link.rows());
	}

	/** Calls `listener` when a machine's state or rows change. */
	onChange(listener: () => void): void {
		this.#onChange = listener;
	}

	/** Pairs with the machine at `url` through its one-time `code`, keeps it as `name`, and checks it once. */
	async add(url: string, code: string, name: string): Promise<MachineView[]> {
		const { host } = new URL(url);
		if (this.#records.some(record => record.url === url)) throw new MachineError(409, `${host} is already in the list.`);
		const { token, mediaKey } = await pairWith(url, code, this.deviceName);
		const record: MachineRecord = { id: freeId(name, new Set(this.#records.map(entry => entry.id))), name, url, token, mediaKey, addedAt: new Date().toISOString() };
		this.#records = [...this.#records, record];
		this.#file.save(this.#records);
		const link = this.#linkFor(record);
		this.#links.set(record.id, link);
		await link.check();
		if (this.#started) link.start();
		return this.list();
	}

	rename(id: string, name: string): MachineView[] {
		this.#find(id);
		this.#records = this.#records.map(record => (record.id === id ? { ...record, name } : record));
		this.#links.get(id)?.rename(name);
		this.#file.save(this.#records);
		return this.list();
	}

	/** Forgets the machine and its key here; its own Paired phones list keeps this computer until it is removed there. */
	remove(id: string): MachineView[] {
		this.#find(id);
		this.#records = this.#records.filter(record => record.id !== id);
		this.#links.get(id)?.close();
		this.#links.delete(id);
		this.#onChange();
		this.#file.save(this.#records);
		return this.list();
	}

	/** Connects every machine's link, each staying connected until {@link stop}. */
	start(): void {
		this.#started = true;
		for (const link of this.#links.values()) link.start();
	}

	stop(): void {
		this.#started = false;
		for (const link of this.#links.values()) link.close();
	}

	async checkAll(): Promise<void> {
		await Promise.all([...this.#links.values()].map(link => link.check()));
	}

	#linkFor({ id, name, url, token }: MachineRecord): MachineLink {
		return new MachineLink({ id, name }, url, token, this.build, () => this.#onChange());
	}

	#find(id: string): MachineRecord {
		const record = this.#records.find(entry => entry.id === id);
		if (!record) throw new MachineError(404, "That machine is not in the list.");
		return record;
	}
}
