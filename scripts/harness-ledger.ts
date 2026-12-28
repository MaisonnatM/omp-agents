/**
 * The failure ledger of the Daily harness loop: one record per harness failure the loop found, with the fixes that
 * landed for it and every later sighting, so each run can report the recurrence rate after fix, the fixed failures seen
 * again after their latest fix landed over the fixed failures, against the previous run's.
 *
 * Usage: bun scripts/harness-ledger.ts --date <YYYY-MM-DD> [--update <file.json>] [--file <ledger.json>] [--json]
 * `--update` names a {@link LedgerUpdate}; without it the run only reports. Running it twice on one date records that
 * date's run once.
 */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { flushJsonFiles, JsonFile } from "../src/fs";
import { isObject } from "../src/json";
import { harnessLedgerFile } from "../src/paths";

/** The harness layers the loop blames, in the order its prompt names them; model only when every other layer held. */
export const LAYERS = ["contract", "context", "tool", "gate", "loop", "orchestration", "model"] as const;
export type Layer = (typeof LAYERS)[number];

/** A session that showed a failure, on the day it did. */
export interface Sighting {
	date: string;
	session: string;
}

/** A commit that landed on `main` to fix a failure, on the day it landed. */
export interface Fix {
	commit: string;
	date: string;
}

/** One harness failure, named by the slug of its cause, the same from one run to the next. */
export interface LedgerFailure {
	id: string;
	/** The day it was first seen, and the session that showed it. */
	date: string;
	session: string;
	layer: Layer;
	/** What went wrong, in one line. */
	what: string;
	/** Every fix landed for it, oldest first; the newest is the one whose holding the rate measures. */
	fixes: Fix[];
	/** Each later session that showed it, oldest first. */
	sightings: Sighting[];
}

/** A run's recurrence count, which the next run compares with its own. */
export interface LedgerRun {
	date: string;
	fixed: number;
	recurred: number;
}

/** What `--file` holds. */
export interface Ledger {
	failures: LedgerFailure[];
	runs: LedgerRun[];
}

/** What one loop run adds: the failures it saw, each new or seen again by its `id`, then the fixes that landed for them. */
export interface LedgerUpdate {
	failures: { id: string; date: string; session: string; layer: Layer; what: string }[];
	fixes: ({ id: string } & Fix)[];
}

/** The recurrence rate after fix at one run, with the failures behind it. */
export interface LedgerReport {
	run: LedgerRun;
	/** `recurred / fixed`, or `null` while nothing is fixed. */
	rate: number | null;
	previous: (LedgerRun & { rate: number | null }) | null;
	/** The fixed failures seen again after their newest fix landed, each with those sightings. */
	recurrences: { failure: LedgerFailure; after: Sighting[] }[];
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (value: unknown): value is string => typeof value === "string" && DATE.test(value);
const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const isLayer = (value: unknown): value is Layer => (LAYERS as readonly unknown[]).includes(value);
const isSighting = (value: unknown): value is Sighting => isObject(value) && isDate(value.date) && isText(value.session);
const isFix = (value: unknown): value is Fix => isObject(value) && isText(value.commit) && isDate(value.date);
const isFailure = (value: unknown): value is LedgerFailure =>
	isObject(value) &&
	isText(value.id) &&
	isDate(value.date) &&
	isText(value.session) &&
	isLayer(value.layer) &&
	isText(value.what) &&
	Array.isArray(value.fixes) &&
	value.fixes.every(isFix) &&
	Array.isArray(value.sightings) &&
	value.sightings.every(isSighting);
const isRun = (value: unknown): value is LedgerRun =>
	isObject(value) && isDate(value.date) && Number.isInteger(value.fixed) && Number.isInteger(value.recurred);

export function parseLedger(value: unknown): Ledger | null {
	if (!isObject(value) || !Array.isArray(value.failures) || !Array.isArray(value.runs)) return null;
	return value.failures.every(isFailure) && value.runs.every(isRun) ? { failures: value.failures, runs: value.runs } : null;
}

/** `value` as a {@link LedgerUpdate}; throws, naming the first entry it cannot take, so the run fixes its file. */
export function parseUpdate(value: unknown): LedgerUpdate {
	if (!isObject(value)) throw new Error("the update is not a JSON object with failures and fixes");
	const failures = value.failures ?? [];
	const fixes = value.fixes ?? [];
	if (!Array.isArray(failures) || !Array.isArray(fixes)) throw new Error("failures and fixes must be lists");
	for (const failure of failures) {
		if (!isObject(failure) || !isText(failure.id) || !isDate(failure.date) || !isText(failure.session) || !isText(failure.what))
			throw new Error(`failure ${JSON.stringify(failure)} needs id, date (YYYY-MM-DD), session, and what`);
		if (!isLayer(failure.layer)) throw new Error(`failure ${failure.id} has layer ${JSON.stringify(failure.layer)}, not one of ${LAYERS.join(", ")}`);
	}
	for (const fix of fixes) if (!isObject(fix) || !isText(fix.id) || !isFix(fix)) throw new Error(`fix ${JSON.stringify(fix)} needs id, commit, and date (YYYY-MM-DD)`);
	return { failures, fixes } as LedgerUpdate;
}

/**
 * `ledger` with `update` added: a failure with a new `id` gets a record, one already recorded gets a sighting unless its
 * session is already listed on that day, and each fix joins its failure's fixes unless its commit is listed. Throws on a fix whose
 * failure is in neither.
 */
export function applyUpdate(ledger: Ledger, update: LedgerUpdate): Ledger {
	const failures = ledger.failures.map(failure => ({ ...failure, fixes: [...failure.fixes], sightings: [...failure.sightings] }));
	const byId = new Map(failures.map(failure => [failure.id, failure]));
	for (const { id, date, session, layer, what } of update.failures) {
		const known = byId.get(id);
		if (known === undefined) {
			const failure: LedgerFailure = { id, date, session, layer, what, fixes: [], sightings: [] };
			failures.push(failure);
			byId.set(id, failure);
		} else if (![known, ...known.sightings].some(sighting => sighting.session === session && sighting.date === date)) {
			known.sightings.push({ date, session });
			known.sightings.sort((a, b) => a.date.localeCompare(b.date));
		}
	}
	for (const { id, commit, date } of update.fixes) {
		const failure = byId.get(id);
		if (failure === undefined) throw new Error(`fix ${commit} names failure ${id}, which neither the ledger nor this update records`);
		if (failure.fixes.some(fix => fix.commit === commit)) continue;
		failure.fixes.push({ commit, date });
		failure.fixes.sort((a, b) => a.date.localeCompare(b.date));
	}
	return { failures, runs: ledger.runs };
}

/** The sightings of `failure` on a day after its newest fix landed; none while it has no fix. */
export function recurrencesOf(failure: LedgerFailure): Sighting[] {
	const fix = failure.fixes.at(-1);
	return fix === undefined ? [] : failure.sightings.filter(sighting => sighting.date > fix.date);
}

const rateOf = ({ fixed, recurred }: LedgerRun): number | null => (fixed === 0 ? null : recurred / fixed);

/** The recurrence rate after fix on `date`, against the newest run before it, and the ledger with `date`'s run recorded once. */
export function report(ledger: Ledger, date: string): { ledger: Ledger; report: LedgerReport } {
	const fixed = ledger.failures.filter(failure => failure.fixes.length > 0);
	const recurrences = fixed.map(failure => ({ failure, after: recurrencesOf(failure) })).filter(({ after }) => after.length > 0);
	const run: LedgerRun = { date, fixed: fixed.length, recurred: recurrences.length };
	const before = ledger.runs.filter(past => past.date < date).at(-1);
	const runs = [...ledger.runs.filter(past => past.date !== date), run].sort((a, b) => a.date.localeCompare(b.date));
	return {
		ledger: { failures: ledger.failures, runs },
		report: { run, rate: rateOf(run), previous: before === undefined ? null : { ...before, rate: rateOf(before) }, recurrences },
	};
}

const percent = (rate: number | null): string => (rate === null ? "no fixed failure yet" : `${Math.round(rate * 100)}%`);

export function formatReport({ run, rate, previous, recurrences }: LedgerReport): string {
	const lines = [`Recurrence rate after fix on ${run.date}: ${run.recurred} of ${run.fixed} fixed failures seen again (${percent(rate)}).`];
	if (previous === null) lines.push("Previous run: none recorded.");
	else {
		const change = rate === null || previous.rate === null ? "" : `, ${rate === previous.rate ? "unchanged" : `${rate > previous.rate ? "up" : "down"} ${Math.abs(Math.round((rate - previous.rate) * 100))} points`}`;
		lines.push(`Previous run on ${previous.date}: ${previous.recurred} of ${previous.fixed} (${percent(previous.rate)})${change}.`);
	}
	for (const { failure, after } of recurrences) {
		const fix = failure.fixes.at(-1)!;
		lines.push(`- ${failure.id} (${failure.layer}): fixed by ${fix.commit} on ${fix.date}, seen again in ${after.map(s => `${s.session} on ${s.date}`).join(", ")}.`);
	}
	return lines.join("\n");
}

if (import.meta.main) {
	const { values } = parseArgs({ options: { date: { type: "string" }, update: { type: "string" }, file: { type: "string" }, json: { type: "boolean" } } });
	if (!isDate(values.date)) {
		console.error("usage: bun scripts/harness-ledger.ts --date <YYYY-MM-DD> [--update <file.json>] [--file <ledger.json>] [--json]");
		process.exit(2);
	}
	const file = new JsonFile<Ledger>(values.file ?? harnessLedgerFile, { parse: parseLedger, holds: "a harness failure ledger", onInvalid: "aside", indent: "\t" });
	let ledger = file.load() ?? { failures: [], runs: [] };
	try {
		if (values.update !== undefined) ledger = applyUpdate(ledger, parseUpdate(JSON.parse(readFileSync(values.update, "utf8"))));
	} catch (err) {
		console.error(`harness-ledger: ${err instanceof Error ? err.message : String(err)}; the ledger is unchanged`);
		process.exit(1);
	}
	const result = report(ledger, values.date);
	file.save(result.ledger);
	flushJsonFiles();
	console.log(values.json ? JSON.stringify(result.report, null, "\t") : formatReport(result.report));
}
