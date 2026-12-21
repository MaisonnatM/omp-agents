/**
 * Settings › Machines: the other computers whose servers this one pairs with as a phone would, and their device keys in
 * `machines.json`. Each machine's {@link MachineLink} owns whether it answers. No page ever gets a key: {@link Machines.list} leaves them out.
 */
import { hostname } from "node:os";
import { JsonFile } from "../fs";
import { errorText, isBoolean, isNonEmpty, isObject, isString } from "../json";
import type { DashboardUpdateOutcome } from "../shared/dashboard-update";
import { machinesFile } from "../paths";
import { MEDIA_KEY_PARAM, toDeviceName } from "../shared/access";
import { isMachineMediaUrl, MACHINE_GONE, type MachineView } from "../shared/machines";
import type { ProjectChange } from "../shared/projects";
import type { RosterHost } from "../shared/sessions";
import { type LinkTiming, MachineLink } from "./machine-link";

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

/** How long a change to a machine's projects waits for the machine: past the 20 seconds a home network was seen to freeze, after which the change still lands. */
const CHANGE_WAIT_MS = 30_000;

/** A machine's answer to `PUT /api/dashboard/update`, its fields checked and nothing else kept; `null` when it is not one. */
function parseUpdateOutcome(json: unknown): DashboardUpdateOutcome | null {
	if (!isObject(json)) return null;
	if (json.kind === "current") return { kind: "current" };
	const { kind, from, to, installed } = json;
	return kind === "restarting" && isString(from) && isString(to) && isBoolean(installed) ? { kind, from, to, installed } : null;
}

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
	/** Where every link hands the frames its machine sends past the roster: the relay, once it {@link listen}s. */
	#onFrame: (machineId: string, frame: Record<string, unknown>) => void = () => {};

	/** `protocol` is the frame protocol this server sends, which a machine must send too; `onChange` runs when a machine's state or rows change, so the roster pushes them; `timing`, each link's, the link's own by default. */
	constructor(
		readonly protocol: number,
		readonly onChange: () => void,
		file = machinesFile,
		readonly deviceName = thisDeviceName(),
		readonly timing?: LinkTiming,
	) {
		this.#file = new JsonFile(file, { parse: parseList, toJson: machines => ({ machines }), holds: "a machines list", onInvalid: "ignore", mode: 0o600, secret: true });
		this.#records = this.#file.load() ?? [];
		for (const record of this.#records) this.#links.set(record.id, this.#linkFor(record));
	}

	/** The machines as a page sees them, without their keys. */
	list(): MachineView[] {
		return this.#records.map(({ id, name, url }) => {
			const link = this.#links.get(id);
			return { id, name, url, state: link?.state ?? { kind: "checking" }, workspaces: link?.workspaces() ?? [] };
		});
	}

	/** Every machine's sessions as the roster merges them, with namespaced ids and `machine` set. */
	hosts(): RosterHost[] {
		return [...this.#links.values()].flatMap(link => link.rows());
	}

	/** Machine `id`'s link, `null` once it is not in the list. */
	link(id: string): MachineLink | null {
		return this.#links.get(id) ?? null;
	}

	/** Hands `handle` every frame a machine sends past its roster, with the machine's id. */
	listen(handle: (machineId: string, frame: Record<string, unknown>) => void): void {
		this.#onFrame = handle;
	}

	/**
	 * Machine `id`'s own image or video at `url`, its `/api/image?…` or `/api/media?…`, fetched with the media key its
	 * pairing gave this computer, so the page never talks to the machine; refused while the machine is not online.
	 * Only an image or a video answer goes on, with its body and type alone, never sniffed into anything else; a redirect,
	 * another type, or no answer within the link's wait is a 502 that names neither the address nor the key.
	 */
	async media(id: string, url: string): Promise<Response> {
		const record = this.#find(id);
		if (!isMachineMediaUrl(url)) throw new MachineError(400, "Expected a machine's /api/image or /api/media address");
		const link = this.#online(record);
		const failed = new MachineError(502, `${record.name} did not send the image`);
		const answer = await fetch(`${record.url}${url}&${MEDIA_KEY_PARAM}=${encodeURIComponent(record.mediaKey)}`, { redirect: "error", signal: AbortSignal.timeout(link.timing.waitMs) }).catch(() => {
			throw failed;
		});
		const type = answer.headers.get("content-type") ?? "";
		if (!answer.ok || !/^(?:image|video)\//.test(type)) {
			await answer.body?.cancel();
			throw failed;
		}
		return new Response(answer.body, { headers: { "content-type": type, "x-content-type-options": "nosniff" } });
	}

	/**
	 * Machine `id`'s JSON answer to `path` on its own API, a `GET`, or a `PUT` of `body`, signed in with the token its
	 * pairing gave this computer and sent with the machine's own origin, as its page's would be; its caller checks the
	 * answer. Refused while the machine is not online; a refusal it answers is a 502 with its error, as is a redirect or
	 * no answer within the link's wait.
	 */
	async api(id: string, path: string, body?: unknown): Promise<unknown> {
		const record = this.#find(id);
		return this.#call(record, this.#online(record), path, body);
	}

	/** Makes `change` to machine `id`'s projects over its link, as a page there would, settling once the machine saved it; refused while the machine is not online. */
	async changeProjects(id: string, change: ProjectChange): Promise<void> {
		await this.#online(this.#find(id)).request({ t: "module-change", id: "projects", change }, CHANGE_WAIT_MS);
	}

	/**
	 * Runs **Update dashboard** on machine `id`, which loads its origin's new commits and restarts when there are some,
	 * and answers what it did; allowed while the machine is online or on another frame protocol, the case it is for. After a
	 * restart the link reconnects from its shortest delay, so the machine shows its new state soon.
	 */
	async update(id: string): Promise<DashboardUpdateOutcome> {
		const record = this.#find(id);
		const link = this.#links.get(record.id);
		if (!link || (link.state.kind !== "online" && link.state.kind !== "needs-update")) throw new MachineError(503, `${record.name} is offline`);
		const json = await this.#call(record, link, "/api/dashboard/update", {});
		const outcome = parseUpdateOutcome(json);
		if (!outcome) throw new MachineError(502, `${record.name} sent an answer this dashboard cannot read`);
		if (outcome.kind === "restarting") link.reconnectSoon();
		return outcome;
	}

	/** {@link api}'s request to `path` on `record`'s machine, whose `link` sets how long it waits. */
	async #call(record: MachineRecord, link: MachineLink, path: string, body: unknown): Promise<unknown> {
		const { origin } = new URL(record.url);
		const silent = new MachineError(502, `${record.name} did not answer`);
		const answer = await fetch(`${origin}${path}`, {
			method: body === undefined ? "GET" : "PUT",
			redirect: "error",
			signal: AbortSignal.timeout(link.timing.waitMs),
			headers: { authorization: `Bearer ${record.token}`, origin, "content-type": "application/json" },
			body: body === undefined ? undefined : JSON.stringify(body),
		}).catch(() => {
			throw silent;
		});
		const json: unknown = await answer.json().catch(() => {
			throw silent;
		});
		if (!answer.ok) throw new MachineError(502, isObject(json) && typeof json.error === "string" ? `${record.name}: ${json.error}` : `${record.name} refused it`);
		return json;
	}

	/** Pairs with the machine at `url` through its one-time `code`, keeps it as `name`, and connects its link, answering once the link knows the machine's state. */
	async add(url: string, code: string, name: string): Promise<MachineView[]> {
		const { host } = new URL(url);
		if (this.#records.some(record => record.url === url)) throw new MachineError(409, `${host} is already in the list.`);
		const { token, mediaKey } = await pairWith(url, code, this.deviceName);
		const record: MachineRecord = { id: freeId(name, new Set(this.#records.map(entry => entry.id))), name, url, token, mediaKey, addedAt: new Date().toISOString() };
		this.#records = [...this.#records, record];
		this.#file.save(this.#records);
		const link = this.#linkFor(record);
		this.#links.set(record.id, link);
		link.start();
		await link.firstState();
		if (!this.#started) link.close();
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
		this.onChange();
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

	#linkFor({ id, name, url, token }: MachineRecord): MachineLink {
		const link = new MachineLink({ id, name }, url, token, this.protocol, this.onChange, this.timing);
		link.onFrame = frame => this.#onFrame(id, frame);
		return link;
	}

	#find(id: string): MachineRecord {
		const record = this.#records.find(entry => entry.id === id);
		if (!record) throw new MachineError(404, MACHINE_GONE);
		return record;
	}

	/** `record`'s link while the machine is online; a 503 with why not otherwise. */
	#online(record: MachineRecord): MachineLink {
		const link = this.#links.get(record.id);
		const refusal = link ? link.refusal() : `${record.name} is offline`;
		if (refusal !== null || !link) throw new MachineError(503, refusal ?? `${record.name} is offline`);
		return link;
	}
}
