/**
 * The Resources page's history: one {@link ResourceSample} a minute in a JSON Lines file per UTC day under
 * `~/.config/omp-agents/resources/`, kept 14 days, and the Jetsam events macOS reported, read from its diagnostic reports.
 */
import { appendFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isObject } from "../json";
import type { ProcessRow, ProcessTable } from "../process-census";
import type { Footprint, Owner, ResourceSample } from "../shared/resources";

/** How long a day's file is kept. */
export const HISTORY_DAYS = 14;
const DAY_MS = 86_400_000;
/** How often a sample is kept: the watch ticks every 15 seconds, the history keeps one a minute. */
const SAMPLE_MS = 60_000;

/** Where macOS writes its Jetsam reports, readable without root. */
export const DIAGNOSTIC_REPORTS_DIR = "/Library/Logs/DiagnosticReports";

type JetsamEvent = ResourceSample["jetsam"][number];

/** How many owners, processes of each owner, and processes of the whole computer a sample names, and the longest command line it keeps. */
const NAMED_OWNERS = 10;
const NAMED_OWNER_PROCESSES = 3;
const NAMED_PROCESSES = 15;
const COMMAND_CHARS = 300;

/** One process a kept sample names: its memory, its footprint where macOS gave one and its resident memory elsewhere, and its command line, shortened, with secrets left out. */
export interface NamedProcess {
	pid: number;
	memoryBytes: number;
	command: string;
}

/** One owner a kept sample names, with its biggest processes. */
export interface NamedOwner {
	owner: Owner;
	memoryBytes: number;
	processCount: number;
	processes: NamedProcess[];
}

/**
 * A sample as its day's file keeps it: what the Resources page reads, and the owners and the processes of the whole
 * computer that held the most memory, biggest first, which a line written before 2026-12-03 lacks and {@link ResourceHistory.read} leaves out.
 */
export interface KeptSample extends ResourceSample {
	owners?: NamedOwner[];
	processes?: NamedProcess[];
}

/** An owner's footprint, with the processes that make it up. */
export interface Held {
	footprint: Footprint;
	rows: readonly ProcessRow[];
}

/**
 * `command` with what may be a secret replaced by `…`, then cut to {@link COMMAND_CHARS}: an environment assignment's
 * value such as `TOKEN=…`, the value of a flag that names a token, secret, password, key, or auth, a URL's password,
 * and a value shaped like a provider's API key.
 */
export function redactCommand(command: string): string {
	const redacted = command
		.replace(/(^|\s)([A-Z_][A-Z0-9_]*=)\S+/g, "$1$2…")
		.replace(/(-{1,2}[\w-]*(?:token|secret|password|passwd|api[-_]?key|auth)[\w-]*)([ =])(?!-)\S+/gi, "$1$2…")
		.replace(/(\w+:\/\/[^\s/:@]+):[^\s/@]+@/g, "$1:…@")
		.replace(/\b(sk|pk|rk|ghp|gho|ghs|github_pat|xox[abprs])[-_][\w-]{12,}/g, "$1-…");
	return redacted.length > COMMAND_CHARS ? `${redacted.slice(0, COMMAND_CHARS - 1)}…` : redacted;
}

/** The `count` rows that hold the most memory, footprint where read, biggest first, each with its command line redacted. */
const biggest = (rows: Iterable<ProcessRow>, count: number): NamedProcess[] =>
	[...rows]
		.sort((a, b) => (b.footprintKb ?? b.rssKb) - (a.footprintKb ?? a.rssKb))
		.slice(0, count)
		.map(row => ({ pid: row.pid, memoryBytes: (row.footprintKb ?? row.rssKb) * 1024, command: redactCommand(row.command) }));

/**
 * What a sample names, so the history tells which processes held memory before a Jetsam kill: the owners that held the
 * most, `held` being biggest first, each with its biggest processes, and the biggest processes of the whole computer,
 * `table`, whoever owns them.
 */
export function namedIn(held: readonly Held[], table: ProcessTable): { owners: NamedOwner[]; processes: NamedProcess[] } {
	return {
		owners: held.slice(0, NAMED_OWNERS).map(({ footprint, rows }) => ({
			owner: footprint.owner,
			memoryBytes: footprint.memoryBytes,
			processCount: footprint.processCount,
			processes: biggest(rows, NAMED_OWNER_PROCESSES),
		})),
		processes: biggest(table.values(), NAMED_PROCESSES),
	};
}

const dayOf = (at: number): string => new Date(at).toISOString().slice(0, 10);
const DAY_FILE = /^(\d{4}-\d{2}-\d{2})\.jsonl$/;
const JETSAM_FILE = /^JetsamEvent-.*\.ips$/;

/** `2026-11-24 11:43:55.00 +0100`, a report header's `timestamp`, as epoch milliseconds; `NaN` for any other shape. */
function timestampOf(text: string): number {
	const match = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}(?:\.\d+)?) ([+-]\d{2})(\d{2})$/.exec(text);
	return match ? Date.parse(`${match[1]}T${match[2]}${match[3]}:${match[4]}`) : Number.NaN;
}

/** A Jetsam report's event: its time from the header line, and from the body the largest process and how many processes macOS killed for memory, not for being idle. */
function jetsamOf(report: string): JetsamEvent | null {
	const newline = report.indexOf("\n");
	if (newline < 0) return null;
	const header: unknown = JSON.parse(report.slice(0, newline));
	const at = isObject(header) && typeof header.timestamp === "string" ? timestampOf(header.timestamp) : Number.NaN;
	if (Number.isNaN(at)) return null;
	const body: unknown = JSON.parse(report.slice(newline + 1));
	if (!isObject(body)) return null;
	const processes = Array.isArray(body.processes) ? body.processes : [];
	const killed = processes.filter(process => isObject(process) && typeof process.reason === "string" && process.reason !== "idle-exit").length;
	return { at, largestProcess: typeof body.largestProcess === "string" ? body.largestProcess : "", killed };
}

export class ResourceHistory {
	readonly #dir: string;
	readonly #reportsDir: string;
	readonly #now: () => number;
	/** The day the last append wrote, so old days are pruned once a day. */
	#day: string | null = null;
	/** Each Jetsam report read, by file name, `null` for one that would not parse; reports never change. */
	readonly #reports = new Map<string, JetsamEvent | null>();
	/** When the last kept sample was taken; `undefined` until the first record reads it from disk. */
	#lastAt: number | null | undefined;

	constructor(dir: string, { reportsDir = DIAGNOSTIC_REPORTS_DIR, now = Date.now }: { reportsDir?: string; now?: () => number } = {}) {
		this.#dir = dir;
		this.#reportsDir = reportsDir;
		this.#now = now;
	}

	/**
	 * Keeps `sample` when a minute passed since the last kept one, with the Jetsam events since it, or since a minute
	 * before `sample` when none is kept; the process watch calls it every tick.
	 */
	async record(sample: KeptSample): Promise<void> {
		if (this.#lastAt === undefined) this.#lastAt = (await this.read(24)).at(-1)?.at ?? null;
		if (this.#lastAt !== null && sample.at - this.#lastAt < SAMPLE_MS) return;
		const jetsam = (await this.jetsamSince(this.#lastAt ?? sample.at - SAMPLE_MS)).filter(event => event.at <= sample.at);
		this.#lastAt = sample.at;
		this.append({ ...sample, jetsam });
	}

	/** Adds `sample` to its day's file, and on the first append of a day deletes the files older than {@link HISTORY_DAYS}. */
	append(sample: KeptSample): void {
		const day = dayOf(sample.at);
		if (day !== this.#day) {
			mkdirSync(this.#dir, { recursive: true });
			this.#prune();
			this.#day = day;
		}
		appendFileSync(join(this.#dir, `${day}.jsonl`), `${JSON.stringify(sample)}\n`);
	}

	/** The samples of the last `hours`, oldest first, without the owners and processes they name, which only the files keep; a line that does not parse is skipped. */
	async read(hours: number): Promise<ResourceSample[]> {
		const now = this.#now();
		const since = now - hours * 3_600_000;
		const days = this.#days().filter(day => day >= dayOf(since) && day <= dayOf(now));
		const samples: ResourceSample[] = [];
		for (const day of days) {
			const text = await readFile(join(this.#dir, `${day}.jsonl`), "utf8").catch(() => "");
			for (const line of text.split("\n")) {
				if (!line) continue;
				try {
					const sample: unknown = JSON.parse(line);
					if (!isObject(sample) || typeof sample.at !== "number" || sample.at < since || sample.at > now) continue;
					const { owners: _owners, processes: _processes, ...shown } = sample as unknown as KeptSample;
					samples.push(shown);
				} catch {
					// A line cut short by a crash mid-append.
				}
			}
		}
		return samples.sort((a, b) => a.at - b.at);
	}

	/** The Jetsam events after `at`, oldest first; a report it cannot read or parse, or a reports folder it cannot list, adds none. */
	async jetsamSince(at: number): Promise<JetsamEvent[]> {
		let names: string[];
		try {
			names = readdirSync(this.#reportsDir).filter(name => JETSAM_FILE.test(name));
		} catch {
			return [];
		}
		const events: JetsamEvent[] = [];
		for (const name of names) {
			if (!this.#reports.has(name)) {
				const report = await readFile(join(this.#reportsDir, name), "utf8").catch(() => null);
				if (report === null) continue;
				try {
					this.#reports.set(name, jetsamOf(report));
				} catch {
					this.#reports.set(name, null);
				}
			}
			const event = this.#reports.get(name);
			if (event && event.at > at) events.push(event);
		}
		return events.sort((a, b) => a.at - b.at);
	}

	/** The days that have a file, oldest first. */
	#days(): string[] {
		try {
			return readdirSync(this.#dir).flatMap(name => DAY_FILE.exec(name)?.[1] ?? []).sort();
		} catch {
			return [];
		}
	}

	#prune(): void {
		const oldest = dayOf(this.#now() - HISTORY_DAYS * DAY_MS);
		for (const day of this.#days()) if (day < oldest) rmSync(join(this.#dir, `${day}.jsonl`), { force: true });
	}
}
