import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyUpdate, formatReport, type Ledger, type LedgerUpdate, parseLedger, parseUpdate, report } from "./harness-ledger";

const empty: Ledger = { failures: [], runs: [] };
const seen = (id: string, date: string, session: string): LedgerUpdate["failures"][number] => ({ id, date, session, layer: "gate", what: `${id} let a defect through` });

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

test("the rate counts a fixed failure seen again only on a day after its newest fix landed", () => {
	let ledger = applyUpdate(empty, {
		failures: [seen("a", "2026-12-14", "s1"), seen("b", "2026-12-14", "s2"), seen("c", "2026-12-14", "s3")],
		fixes: [
			{ id: "a", commit: "aaa1", date: "2026-12-15" },
			{ id: "b", commit: "bbb1", date: "2026-12-15" },
		],
	});
	// a comes back the day its fix landed and the day after; b only the day it landed; c was never fixed.
	ledger = applyUpdate(ledger, { failures: [seen("a", "2026-12-15", "s4"), seen("a", "2026-12-16", "s5"), seen("b", "2026-12-15", "s6"), seen("c", "2026-12-16", "s7")], fixes: [] });
	const { report: result } = report(ledger, "2026-12-16");
	expect(result.run).toEqual({ date: "2026-12-16", fixed: 2, recurred: 1 });
	expect(result.rate).toBe(0.5);
	expect(result.recurrences.map(({ failure, after }) => [failure.id, after])).toEqual([["a", [{ date: "2026-12-16", session: "s5" }]]]);
});

test("a second fix restarts the count: sightings before it no longer recur", () => {
	let ledger = applyUpdate(empty, { failures: [seen("a", "2026-12-10", "s1")], fixes: [{ id: "a", commit: "aaa1", date: "2026-12-11" }] });
	ledger = applyUpdate(ledger, { failures: [seen("a", "2026-12-12", "s2")], fixes: [] });
	expect(report(ledger, "2026-12-12").report.run.recurred).toBe(1);
	ledger = applyUpdate(ledger, { failures: [], fixes: [{ id: "a", commit: "aaa2", date: "2026-12-13" }] });
	expect(report(ledger, "2026-12-13").report.run).toEqual({ date: "2026-12-13", fixed: 1, recurred: 0 });
});

test("each run compares with the newest earlier run, and a rerun on the same date replaces its record", () => {
	let ledger = applyUpdate(empty, { failures: [seen("a", "2026-12-14", "s1"), seen("b", "2026-12-14", "s2")], fixes: [{ id: "a", commit: "aaa1", date: "2026-12-14" }] });
	ledger = report(ledger, "2026-12-14").ledger;
	ledger = applyUpdate(ledger, { failures: [seen("a", "2026-12-15", "s3")], fixes: [{ id: "b", commit: "bbb1", date: "2026-12-15" }] });
	const first = report(ledger, "2026-12-15");
	const again = report(first.ledger, "2026-12-15");
	expect(again.ledger.runs).toEqual([
		{ date: "2026-12-14", fixed: 1, recurred: 0 },
		{ date: "2026-12-15", fixed: 2, recurred: 1 },
	]);
	expect(again.report.previous).toEqual({ date: "2026-12-14", fixed: 1, recurred: 0, rate: 0 });
	expect(formatReport(again.report)).toContain("1 of 2 fixed failures seen again (50%).\nPrevious run on 2026-12-14: 0 of 1 (0%), up 50 points.");
});

test("with nothing fixed the rate is not a number but says so, and the first run has no previous one", () => {
	const { report: result } = report(applyUpdate(empty, { failures: [seen("a", "2026-12-14", "s1")], fixes: [] }), "2026-12-14");
	expect(result.rate).toBeNull();
	expect(formatReport(result)).toBe("Recurrence rate after fix on 2026-12-14: 0 of 0 fixed failures seen again (no fixed failure yet).\nPrevious run: none recorded.");
});

test("a session seen twice and a fix recorded twice count once", () => {
	const update: LedgerUpdate = { failures: [seen("a", "2026-12-14", "s1"), seen("a", "2026-12-16", "s2")], fixes: [{ id: "a", commit: "aaa1", date: "2026-12-15" }] };
	const ledger = applyUpdate(applyUpdate(empty, update), update);
	expect(ledger.failures).toEqual([{ ...seen("a", "2026-12-14", "s1"), fixes: [{ commit: "aaa1", date: "2026-12-15" }], sightings: [{ date: "2026-12-16", session: "s2" }] }]);
});

test("a failure back on a later day in a session already listed counts as seen again, once a day", () => {
	const update: LedgerUpdate = { failures: [seen("a", "2026-12-14", "s1"), seen("a", "2026-12-14", "s1"), seen("a", "2026-12-16", "s1"), seen("a", "2026-12-16", "s1")], fixes: [{ id: "a", commit: "aaa1", date: "2026-12-15" }] };
	const ledger = applyUpdate(empty, update);
	expect(ledger.failures[0]?.sightings).toEqual([{ date: "2026-12-16", session: "s1" }]);
	expect(report(ledger, "2026-12-16").report.run.recurred).toBe(1);
});

test("an update with an unknown layer, a bad date, or a fix for an unrecorded failure is refused", () => {
	expect(() => parseUpdate({ failures: [{ ...seen("a", "2026-12-14", "s1"), layer: "agent" }] })).toThrow("not one of contract, context");
	expect(() => parseUpdate({ fixes: [{ id: "a", commit: "aaa1", date: "Dec 15" }] })).toThrow("date (YYYY-MM-DD)");
	expect(() => applyUpdate(empty, parseUpdate({ fixes: [{ id: "a", commit: "aaa1", date: "2026-12-15" }] }))).toThrow("neither the ledger nor this update records");
	expect(parseLedger({ failures: [{ id: "a" }], runs: [] })).toBeNull();
});

test("the script appends to the ledger file run after run and refuses a bad update without touching it", () => {
	const dir = mkdtempSync(join(tmpdir(), "harness-ledger-"));
	dirs.push(dir);
	const file = join(dir, "ledger.json");
	const update = join(dir, "update.json");
	const run = (date: string, withUpdate = true) =>
		Bun.spawnSync(["bun", join(import.meta.dir, "harness-ledger.ts"), "--date", date, "--file", file, ...(withUpdate ? ["--update", update] : [])]);
	writeFileSync(update, JSON.stringify({ failures: [seen("a", "2026-12-14", "s1")], fixes: [{ id: "a", commit: "aaa1", date: "2026-12-14" }] }));
	expect(run("2026-12-14").exitCode).toBe(0);
	writeFileSync(update, JSON.stringify({ failures: [seen("a", "2026-12-15", "s2")] }));
	const second = run("2026-12-15");
	expect(second.stdout.toString()).toContain("1 of 1 fixed failures seen again (100%).\nPrevious run on 2026-12-14: 0 of 1 (0%), up 100 points.\n- a (gate): fixed by aaa1 on 2026-12-14, seen again in s2 on 2026-12-15.");
	const saved = readFileSync(file, "utf8");
	writeFileSync(update, JSON.stringify({ fixes: [{ id: "zzz", commit: "z1", date: "2026-12-16" }] }));
	const refused = run("2026-12-16");
	expect(refused.exitCode).toBe(1);
	expect(refused.stderr.toString()).toContain("the ledger is unchanged");
	expect(readFileSync(file, "utf8")).toBe(saved);
	expect(run("2026-12-16", false).stdout.toString()).toContain("Previous run on 2026-12-15: 1 of 1 (100%), unchanged.");
});
