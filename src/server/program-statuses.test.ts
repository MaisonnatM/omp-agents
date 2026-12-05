import { expect, test } from "bun:test";
import { PROGRAM_STATUS_KEPT_MS, ProgramStatuses } from "./program-statuses";

/** A store on a clock the test sets, and how many changes it announced. */
function store() {
	let now = 0;
	let changes = 0;
	const statuses = new ProgramStatuses(() => void changes++, () => now);
	return { statuses, changes: () => changes, at: (ms: number) => void (now = ms) };
}

test("a report keeps its status by id, the latest first, and a reset removes it", () => {
	const { statuses, changes, at } = store();
	at(1);
	statuses.apply({ id: "deploy", status: { state: "working", progress: 10 }, app: "deployer" });
	at(2);
	statuses.apply({ id: "ci/web", status: { state: "blocked", kind: "question", msg: "Retry?" }, app: null });
	at(3);
	statuses.apply({ id: "deploy", status: { state: "done" }, app: "deployer" });
	expect(statuses.list).toEqual([
		{ id: "deploy", state: "done", app: "deployer", at: 3 },
		{ id: "ci/web", state: "blocked", kind: "question", msg: "Retry?", app: null, at: 2 },
	]);
	statuses.apply({ id: "deploy", status: null, app: null });
	expect(statuses.list.map(record => record.id)).toEqual(["ci/web"]);
	expect(changes()).toBe(4);
	statuses.apply({ id: "missing", status: null, app: null });
	expect(changes()).toBe(4);
	statuses.apply({ id: "ci/web", status: null, app: null });
});

test("a record no report renewed for a day expires", () => {
	const { statuses, changes, at } = store();
	statuses.apply({ id: "old", status: { state: "done" }, app: null });
	at(1000);
	statuses.apply({ id: "new", status: { state: "working" }, app: null });
	at(PROGRAM_STATUS_KEPT_MS - 1);
	statuses.expire();
	expect(statuses.list).toHaveLength(2);
	expect(changes()).toBe(2);
	at(PROGRAM_STATUS_KEPT_MS);
	statuses.expire();
	expect(statuses.list.map(record => record.id)).toEqual(["new"]);
	expect(changes()).toBe(3);
	at(PROGRAM_STATUS_KEPT_MS + 1000);
	statuses.apply({ id: "next", status: { state: "idle" }, app: null });
	expect(statuses.list.map(record => record.id)).toEqual(["next"]);
	statuses.apply({ id: "next", status: null, app: null });
});
