import { fromPartial } from "@total-typescript/shoehorn";
import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import type { PullRequestSummary } from "../src/shared/github";
import { filteredInbox, type InboxFilter, type InboxItem, type InboxMarks, inboxOptions, isUnread, keptMarks, NO_MARKS, nextWake, placeOf, SNOOZE_MS, shownItems, statusKey, statusName, withDone, withOpened, withSnoozed } from "./inbox-model";

const KEYS = ["a", "b", "c", "d", "e"];
const item = (key: string, repo = "webapp", move: "review" | "merge" = "review"): InboxItem => ({
	kind: "pull-request",
	key,
	pr: fromPartial<PullRequestSummary>({ owner: "acme", repo, number: KEYS.indexOf(key) + 1 }),
	move,
	since: 0,
});

/** What you do to the Inbox, as `use-inbox.ts` does it: the roster changes and `keptMarks` runs, you open, mark done or snooze an item, or time passes. */
type Action = { kind: "roster"; keys: string[] } | { kind: "open" | "done" | "snooze"; key: string } | { kind: "wait"; ms: number };
const key = fc.constantFrom(...KEYS);
const action: fc.Arbitrary<Action> = fc.oneof(
	fc.record({ kind: fc.constant("roster" as const), keys: fc.subarray(KEYS) }),
	fc.record({ kind: fc.constantFrom("open" as const, "done" as const, "snooze" as const), key }),
	fc.record({ kind: fc.constant("wait" as const), ms: fc.constantFrom(1, SNOOZE_MS / 2, SNOOZE_MS, SNOOZE_MS + 1) }),
);

type Shown = typeof shownItems;

/**
 * Replays `actions` against the marks functions and a model of plain sets: a key you marked done or opened keeps its
 * mark while its item stays in the roster, and a snooze hides its item until it ends. Throws on the first law broken.
 */
function replay(shown: Shown, actions: readonly Action[]): void {
	let now = 1_000;
	let items: InboxItem[] = KEYS.map(k => item(k));
	let marks: InboxMarks = NO_MARKS;
	const opened = new Set<string>();
	const done = new Set<string>();
	const snoozed = new Map<string, number>();
	for (const a of actions) {
		if (a.kind === "roster") {
			items = a.keys.map(k => item(k));
			marks = keptMarks(marks, items, now);
			for (const set of [opened, done]) for (const k of set) if (!a.keys.includes(k)) set.delete(k);
			for (const [k, until] of snoozed) if (!a.keys.includes(k) || until <= now) snoozed.delete(k);
		} else if (a.kind === "wait") now += a.ms;
		else if (a.kind === "open") (marks = withOpened(marks, a.key)), opened.add(a.key);
		else if (a.kind === "done") (marks = withDone(marks, a.key)), done.add(a.key);
		else (marks = withSnoozed(marks, a.key, now)), snoozed.set(a.key, now + SNOOZE_MS);
		const live = items.map(i => i.key);
		// Law: an item shows unless marked done or snoozed past now, in roster order.
		expect(shown(items, marks, now).map(i => i.key)).toEqual(live.filter(k => !done.has(k) && !((snoozed.get(k) ?? 0) > now)));
		// Law: with snoozed shown too, only done items leave.
		expect(shown(items, marks, now, true).map(i => i.key)).toEqual(live.filter(k => !done.has(k)));
		// Law: an item opened stays read while it stays in the roster.
		for (const i of items) expect(isUnread(i, marks)).toBe(!opened.has(i.key));
		// Law: the next wake is the earliest snooze still running.
		const running = [...snoozed.values()].filter(until => until > now);
		expect(nextWake(marks, now)).toBe(running.length ? Math.min(...running) : null);
	}
}

const actions = fc.array(action, { minLength: 1, maxLength: 30 });
const holds = (shown: Shown) => fc.check(fc.property(actions, as => replay(shown, as)), { numRuns: 500 });

describe("Inbox marks laws", () => {
	test("hold over random histories", () => {
		fc.assert(fc.property(actions, as => replay(shownItems, as)), { numRuns: 2000 });
	});

	test("calibration: a snooze that never hides breaks the show law", () => {
		expect(holds((items, marks, now) => shownItems(items, marks, now, true)).failed).toBe(true);
	});

	test("calibration: hiding snoozed items for good breaks the show law", () => {
		expect(holds((items, marks, now, withSnooze) => shownItems(items, marks, withSnooze ? now : 0, withSnooze)).failed).toBe(true);
	});
});

const pick = <T>(values: readonly T[]) => fc.subarray([...values]).map(v => new Set(v));
const inbox = fc.array(fc.record({ key, repo: fc.constantFrom("webapp", "api"), move: fc.constantFrom("review" as const, "merge" as const) }), { maxLength: 8 }).map(rows => rows.map(r => item(r.key, r.repo, r.move)));
const filter: fc.Arbitrary<InboxFilter> = fc.record({ kinds: pick(["session", "pull-request"] as const), statuses: pick(["review", "merge", "ask"] as const), places: pick(["webapp", "api"]), reads: pick(["read", "unread"] as const) });
const openedMarks = fc.subarray(KEYS).map(opened => ({ ...NO_MARKS, opened }));

describe("Inbox filter laws", () => {
	test("filtering keeps, in order, exactly the items every field keeps one by one", () => {
		fc.assert(
			fc.property(inbox, filter, openedMarks, (items, f, marks) => {
				const keeps = <T>(set: ReadonlySet<T>, v: T) => set.size === 0 || set.has(v);
				const expected = items.filter(i => keeps(f.kinds, i.kind) && keeps(f.statuses, statusKey(i)) && keeps(f.places, placeOf(i)) && keeps(f.reads, isUnread(i, marks) ? "unread" : "read"));
				expect(filteredInbox(items, f, marks)).toEqual(expected);
			}),
			{ numRuns: 2000 },
		);
	});

	test("each option counts the items holding its value, and the counts add up to the list", () => {
		fc.assert(
			fc.property(inbox, pick(["review", "merge", "answer"] as const), (items, checked) => {
				const options = inboxOptions(items, ["merge", "fix-ci"], checked, statusKey, statusName);
				for (const o of options) expect(o.count).toBe(items.filter(i => statusKey(i) === o.key).length);
				expect(options.reduce((sum, o) => sum + (o.count ?? 0), 0)).toBe(items.length);
				expect(new Set(options.map(o => o.key)).size).toBe(options.length);
			}),
			{ numRuns: 2000 },
		);
	});
});
