import { describe, expect, test } from "bun:test";
import { type BoardChange, type BoardState, emptyBoard } from "../../../templates/omp/agent/extensions/board/log";
import { isThreadNote } from "./board-note";
import { BOARD_PAGE } from "./module";
import { threadSession, workOf } from "./work";

const user = { kind: "user" } as const;
const workspace = "/w";

/** The Board after `changes`, applied as the page applies them before the server answers. */
function board(...changes: BoardChange[]): BoardState {
	let state = emptyBoard();
	for (const change of changes) {
		const next = BOARD_PAGE.store.apply(state, change);
		if (next === null) throw new Error(`refused: ${JSON.stringify(change)}`);
		state = next;
	}
	return state;
}

const post = (title: string): BoardChange => ({ op: "post", by: user, workspace, title });
const task = (state: BoardState, id: number) => state.tasks.find(each => each.id === id)!;

describe("a Board task whose start failed", () => {
	const failed = board(post("one"), post("two"), { op: "start", task: 1, sessionId: null, error: "setup exited 1" });

	test("shows why it did not start instead of a session starting", () => {
		expect(workOf(failed, task(failed, 1), [])).toEqual({ kind: "failed", error: "setup exited 1" });
		expect(workOf(failed, task(failed, 2), [])).toEqual({ kind: "starting" });
	});

	test("shows the failed start in its thread, and a reply starts it again", () => {
		expect(task(failed, 1).replies.flatMap(entry => ("note" in entry && isThreadNote(entry.note) ? [entry.note] : []))).toEqual([{ kind: "start-failed", error: "setup exited 1" }]);
		const retried = board(post("one"), { op: "start", task: 1, sessionId: null, error: "setup exited 1" }, { op: "reply", by: user, task: 1, text: "try again" });
		expect(workOf(retried, task(retried, 1), [])).toEqual({ kind: "starting" });
	});

	test("carries the trust ask of a start untrusted agent code refused, for the thread's Review and trust", () => {
		const trust = { root: "/w", rootDisplay: "/w", code: [{ kind: "tool" as const, id: ".omp/tools/t.ts", name: ".omp/tools/t.ts", hash: "h", change: "new" as const }] };
		const refused = board(post("one"), { op: "start", task: 1, sessionId: null, error: "Not trusted.", trust });
		expect(workOf(refused, task(refused, 1), [])).toEqual({ kind: "failed", error: "Not trusted.", trust });
	});
});

describe("a ready Board task the server holds from starting", () => {
	const reason = "Memory pressure is critical, so unattended work waits until it eases.";

	test("shows why it waits instead of a session starting, until its session starts", () => {
		const ready = board(post("one"));
		expect(workOf(ready, task(ready, 1), [], reason)).toEqual({ kind: "held", reason });
		expect(workOf(ready, task(ready, 1), [], null)).toEqual({ kind: "starting" });
		const started = board(post("one"), { op: "start", task: 1, sessionId: "s-1" });
		expect(workOf(started, task(started, 1), [], reason)?.kind).not.toBe("held");
	});

	test("shows a failed start rather than the hold", () => {
		const failed = board(post("one"), { op: "start", task: 1, sessionId: null, error: "setup exited 1" });
		expect(workOf(failed, task(failed, 1), [], reason)).toEqual({ kind: "failed", error: "setup exited 1" });
	});
});

describe("closing a Board task from the page", () => {
	test("marks it done with a closed note its thread shows, and a reply reopens it", () => {
		const closed = board(post("one"), { op: "start", task: 1, sessionId: "s1" }, { op: "close", by: user, task: 1 });
		expect(task(closed, 1).doneAt).not.toBeNull();
		expect(workOf(closed, task(closed, 1), [])).toBeNull();
		expect(task(closed, 1).replies.flatMap(entry => ("note" in entry && isThreadNote(entry.note) ? [entry.note.kind] : []))).toEqual(["closed"]);
		const reopened = board(post("one"), { op: "start", task: 1, sessionId: "s1" }, { op: "close", by: user, task: 1 }, { op: "reply", by: user, task: 1, text: "one more thing" });
		expect(task(reopened, 1).doneAt).toBeNull();
	});
});

describe("a done Board task the user asked to merge", () => {
	const done: BoardChange[] = [post("one"), { op: "start", task: 1, sessionId: "s1", branch: "board/1" }, { op: "done", task: 1, sessionId: "s1", text: "Built it." }];
	const merge: BoardChange = { op: "reply", by: user, task: 1, text: "Merge on main" };

	test("shows its branch merging from the reply until the merge's result comes in", () => {
		const asked = board(...done, merge);
		expect(workOf(asked, task(asked, 1), [])).toEqual({ kind: "merging", branch: "board/1", sessionNext: false });
		for (const outcome of ["landed", "failed", "refused"] as const) {
			const answered = board(...done, merge, { op: "land", task: 1, outcome, text: outcome });
			expect(workOf(answered, task(answered, 1), [])?.kind).not.toBe("merging");
		}
	});

	test("a reply sent while it merges shows the session starting after the merge, then starting once the merge ends", () => {
		const go: BoardChange = { op: "reply", by: user, task: 1, text: "go" };
		const waiting = board(...done, merge, go);
		expect(task(waiting, 1).doneAt).toBeNull();
		expect(workOf(waiting, task(waiting, 1), [])).toEqual({ kind: "merging", branch: "board/1", sessionNext: true });
		const merged = board(...done, merge, go, { op: "land", task: 1, outcome: "landed", text: "landed" });
		expect(workOf(merged, task(merged, 1), [])).toEqual({ kind: "starting" });
	});

	test("shows nothing in work before the user asks", () => {
		const before = board(...done);
		expect(workOf(before, task(before, 1), [])).toBeNull();
	});
});

describe("the session a Board thread shows", () => {
	const state = board(post("one"), { op: "start", task: 1, sessionId: "s1" }, { op: "expire", task: 1 }, { op: "start", task: 1, sessionId: "s2" });

	test("is the session the address picked when the Board task names it, so a sidebar link opens the session clicked", () => {
		expect(threadSession(task(state, 1), "s1")).toBe("s1");
	});

	test("is the session a reply wakes otherwise", () => {
		expect(threadSession(task(state, 1), null)).toBe("s2");
		expect(threadSession(task(state, 1), "elsewhere")).toBe("s2");
	});
});
