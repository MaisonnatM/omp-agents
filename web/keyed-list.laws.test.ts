import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { applyDelta } from "./keyed-list";

type Row = { id: string; v: number };
type Apply = typeof applyDelta<Row>;
const keyOf = (row: Row) => row.id;

/** One message from the server, applied to the list at `base` among the lists built so far, so an older list can be applied to again. */
type Step = { base: number; reset: boolean; changed: Row[]; removed: string[] };

const id = fc.constantFrom("a", "b", "c", "d");
const row = fc.record({ id, v: fc.nat(9) });
const step = fc.record({ base: fc.nat(), reset: fc.boolean(), changed: fc.array(row, { maxLength: 4 }), removed: fc.array(id, { maxLength: 3 }) }).map(s => (s.reset ? { ...s, changed: [...new Map(s.changed.map(r => [r.id, r])).values()], removed: [] } : s));
const history = fc.array(step, { minLength: 1, maxLength: 25 });

/**
 * Replays `steps` with `apply` and the model, a `Map`, whose `delete` then `set` order is the one `applyDelta` promises: a
 * changed key keeps its place, a new or removed-then-changed key joins the end. Throws on the first law the list breaks.
 */
function replay(apply: Apply, steps: readonly Step[]): void {
	const lists: Row[][] = [[]];
	const models: Map<string, Row>[] = [new Map()];
	for (const { base, reset, changed, removed } of steps) {
		const at = base % lists.length;
		const prev = lists[at];
		const before = [...prev];
		const next = apply(prev, reset, changed, keyOf, removed);
		const model = reset ? new Map<string, Row>() : new Map(models[at]);
		for (const key of removed) model.delete(key);
		for (const r of changed) model.set(r.id, r);
		// Law: the list equals the model, in order.
		expect(next).toEqual([...model.values()]);
		// Law: no key shows twice.
		expect(new Set(next.map(keyOf)).size).toBe(next.length);
		// Law: an entry no change touched stays the same object.
		const touched = new Set(changed.map(keyOf));
		for (const r of next) if (!touched.has(r.id)) expect(prev.includes(r)).toBe(true);
		// Law: the list applied to never changes.
		expect(prev).toEqual(before);
		lists.push(next);
		models.push(model);
	}
}

const holds = (apply: Apply) => fc.check(fc.property(history, steps => replay(apply, steps)), { numRuns: 3000 });

describe("applyDelta laws", () => {
	test("hold over random histories, older lists applied to again included", () => {
		fc.assert(fc.property(history, steps => replay(applyDelta, steps)), { numRuns: 2000 });
	});

	describe("calibration: each law rejects a broken applyDelta", () => {
		test("an index cache kept on the list it applied to places rows on top of each other", () => {
			const cache = new WeakMap<readonly Row[], Map<string, number>>();
			const stale: Apply = (prev, reset, changed, key, removed) => {
				if (reset) return [...changed];
				const gone = new Set(removed);
				const next = prev.filter(r => !gone.has(key(r)));
				const index = (gone.size === 0 && cache.get(prev)) || new Map(next.map((r, i) => [key(r), i]));
				for (const r of changed) {
					const at = index.get(key(r));
					if (at === undefined) index.set(key(r), next.push(r) - 1);
					else next[at] = r;
				}
				cache.set(next, index);
				return next;
			};
			expect(holds(stale).failed).toBe(true);
		});

		test("copying every entry breaks identity", () => {
			expect(holds((...args) => applyDelta(...args).map(r => ({ ...r }))).failed).toBe(true);
		});

		test("sorting the list applied to in place breaks it", () => {
			expect(holds((prev, ...rest) => applyDelta((prev as Row[]).sort((x, y) => y.id.localeCompare(x.id)), ...rest)).failed).toBe(true);
		});

		test("appending a changed key twice breaks key uniqueness", () => {
			expect(holds((prev, reset, changed, key, removed) => [...applyDelta(prev, reset, changed, key, removed), ...changed.slice(0, 1)]).failed).toBe(true);
		});
	});
});
