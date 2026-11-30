import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyChange, type BoardAuthor, type BoardChange, type BoardState, branchOf, doneQuietly, emptyBoard, MAX_EXITS, MAX_OUTCOMES, MAX_ROUTINE_TEXT, MAX_TEXT, MAX_TITLE, mergePending, parseChange, readLog, startedOn, statusOf, unstartedReady, wakeTarget } from "../../templates/omp/agent/extensions/board/log";
import { BoardLog } from "./board-log";

const WS = "/work/app";
const user = { kind: "user" } as const;
const session = (sessionId: string) => ({ kind: "session", sessionId }) as const;

/** `changes` applied in order from an empty Board, each at its own time; a refusal fails the test. */
function play(changes: [number, BoardChange][], from: BoardState = emptyBoard()): BoardState {
	return changes.reduce((state, [at, change]) => {
		const applied = applyChange(state, change, at);
		if ("error" in applied) throw new Error(applied.error);
		return applied.ok;
	}, from);
}

const task = (state: BoardState, id: number) => state.tasks.find(each => each.id === id)!;

describe("the Board's projection", () => {
	test("a Board task waits on the one it needs until that one is done, then it is ready and says so", () => {
		let state = play([
			[0, { op: "post", by: user, workspace: WS, title: "Build the API" }],
			[1, { op: "post", by: user, workspace: WS, title: "Build the page", needs: [1] }],
		]);
		expect(statusOf(state, task(state, 2))).toEqual({ kind: "waiting", on: 1 });
		expect(unstartedReady(state).map(each => each.id)).toEqual([1]);
		state = play(
			[
				[2, { op: "start", task: 1, sessionId: "a" }],
				[3, { op: "claim", sessionId: "a", task: 1 }],
				[4, { op: "done", sessionId: "a", task: 1, text: "Shipped." }],
			],
			state,
		);
		expect(statusOf(state, task(state, 1))).toEqual({ kind: "done" });
		expect(statusOf(state, task(state, 2))).toEqual({ kind: "ready" });
		expect(unstartedReady(state).map(each => each.id)).toEqual([2]);
		expect(task(state, 1).replies.at(-1)).toEqual({ at: 4, by: session("a"), text: "Shipped." });
	});

	test("it refuses a claim on a waiting, held, or done Board task, done from a session that holds none, and a post that needs one that does not exist", () => {
		const state = play([
			[0, { op: "post", by: user, workspace: WS, title: "One" }],
			[0, { op: "post", by: user, workspace: WS, title: "Two", needs: [1] }],
			[1, { op: "claim", sessionId: "a", task: 1 }],
		]);
		expect(applyChange(state, { op: "claim", sessionId: "b", task: 2 }, 2)).toEqual({ error: "Board task #2 waits on #1, which is not done." });
		expect(applyChange(state, { op: "claim", sessionId: "b", task: 1 }, 2)).toEqual({ error: "Board task #1 is held by session a." });
		expect(applyChange(state, { op: "done", sessionId: "b", task: 1 }, 2)).toEqual({ error: "This session holds no claim on Board task #1; claim it first." });
		expect(applyChange(state, { op: "post", by: user, workspace: WS, title: "Three", needs: [9] }, 2)).toEqual({ error: "There is no Board task #9 to wait on." });
		const done = play([[3, { op: "done", sessionId: "a", task: 1 }]], state);
		expect(applyChange(done, { op: "claim", sessionId: "b", task: 1 }, 4)).toEqual({ error: "Board task #1 is done." });
	});

	test("the session started on a Board task holds it without claiming, and marks it done; expiring it makes the Board task ready to start again", () => {
		let state = play([
			[0, { op: "post", by: user, workspace: WS, title: "One" }],
			[1, { op: "start", task: 1, sessionId: "a", branch: "board/1" }],
		]);
		expect(statusOf(state, task(state, 1))).toEqual({ kind: "claimed", sessionId: "a" });
		expect(branchOf(task(state, 1))).toBe("board/1");
		expect(applyChange(state, { op: "claim", sessionId: "b", task: 1 }, 2)).toEqual({ error: "Board task #1 is held by session a." });
		const finished = play([[2, { op: "done", sessionId: "a", task: 1 }]], state);
		expect(statusOf(finished, task(finished, 1))).toEqual({ kind: "done" });
		state = play([[2, { op: "expire", task: 1 }]], state);
		expect(statusOf(state, task(state, 1))).toEqual({ kind: "ready" });
		expect(unstartedReady(state).map(each => each.id)).toEqual([1]);
		expect(task(state, 1).replies.at(-1)).toEqual({ at: 2, note: { kind: "unclaimed", sessionId: "a" } });
	});

	test("a renew line from when claims held a lease reads as no event", () => {
		const state = readLog(
			[
				JSON.stringify({ op: "post", by: user, workspace: WS, title: "One", at: 0, id: 1 }),
				JSON.stringify({ op: "claim", sessionId: "a", task: 1, at: 1 }),
				JSON.stringify({ op: "renew", sessionId: "a", task: 1, at: 2 }),
			].join("\n"),
		);
		expect(task(state, 1).claim).toEqual({ sessionId: "a", at: 1 });
		expect(task(state, 1).replies).toEqual([{ at: 1, note: { kind: "claimed", sessionId: "a" } }]);
	});

	test("a reply wakes the claimer, else the started session or a session author, never the replier, and nobody once done", () => {
		const posted = play([[0, { op: "post", by: session("author"), workspace: WS, title: "One" }]]);
		expect(wakeTarget(task(posted, 1), user)).toBe("author");
		expect(wakeTarget(task(posted, 1), session("author"))).toBeNull();
		const claimed = play([[1, { op: "claim", sessionId: "worker", task: 1 }]], posted);
		expect(wakeTarget(task(claimed, 1), user)).toBe("worker");
		expect(wakeTarget(task(claimed, 1), session("author"))).toBe("worker");
		expect(wakeTarget(task(claimed, 1), session("worker"))).toBeNull();
		const byUser = play([[0, { op: "post", by: user, workspace: WS, title: "Two" }]]);
		expect(wakeTarget(task(byUser, 1), user)).toBeNull();
		const started = play([[1, { op: "start", task: 1, sessionId: "fresh" }]], byUser);
		expect(wakeTarget(task(started, 1), user)).toBe("fresh");
		const done = play([[2, { op: "done", sessionId: "worker", task: 1 }]], claimed);
		expect(wakeTarget(task(done, 1), user)).toBeNull();
		expect(wakeTarget(task(done, 1), session("other"))).toBeNull();
	});

	test("the user's reply on a done Board task reopens it for a new session on the reply's launch; a session's reply does not", () => {
		const launch = { model: { provider: "anthropic", id: "claude-opus-5-5" }, thinking: "high", skill: null };
		const done = play([
			[0, { op: "post", by: user, workspace: WS, title: "One" }],
			[1, { op: "start", task: 1, sessionId: "first" }],
			[3, { op: "done", sessionId: "first", task: 1, text: "Committed.\n\nSuggestions:\n1. Merge on main" }],
		]);
		expect(unstartedReady(done)).toEqual([]);
		const bySession = play([[4, { op: "reply", by: session("other"), task: 1, text: "Noted" }]], done);
		expect(statusOf(bySession, task(bySession, 1))).toEqual({ kind: "done" });
		const reopened = play([[4, { op: "reply", by: user, task: 1, text: "Merge on main", launch }]], done);
		expect(statusOf(reopened, task(reopened, 1))).toEqual({ kind: "ready" });
		expect(unstartedReady(reopened).map(each => each.id)).toEqual([1]);
		expect(task(reopened, 1).launch).toEqual(launch);
		expect(startedOn(task(reopened, 1))).toEqual(["first"]);
	});

	test("a bare Merge on main on a done Board task with a branch keeps it done; a failed merge reopens it, a landed one does not", () => {
		const done = play([
			[0, { op: "post", by: user, workspace: WS, title: "One" }],
			[1, { op: "start", task: 1, sessionId: "first", branch: "board/1" }],
			[2, { op: "done", sessionId: "first", task: 1, text: "Committed.\n\nSuggestions:\n1. Merge on main" }],
		]);
		const asked = play([[3, { op: "reply", by: user, task: 1, text: " merge on main. " }]], done);
		expect(statusOf(asked, task(asked, 1))).toEqual({ kind: "done" });
		const more = play([[3, { op: "reply", by: user, task: 1, text: "Rename it, then merge on main" }]], done);
		expect(statusOf(more, task(more, 1))).toEqual({ kind: "ready" });
		expect(mergePending(task(more, 1))).toBeNull();
		const both = play([[3, { op: "reply", by: user, task: 1, text: "Merge on main, then update the dashboard" }]], done);
		expect(statusOf(both, task(both, 1))).toEqual({ kind: "ready" });
		expect(mergePending(task(both, 1))).toBe(task(both, 1).replies.length - 1);
		expect(mergePending(task(play([[3, { op: "reply", by: user, task: 1, text: "Merge on main once Bob approves" }]], done), 1))).toBeNull();
		const landed = play([[4, { op: "land", task: 1, outcome: "landed", text: "Landed abc." }]], asked);
		expect(statusOf(landed, task(landed, 1))).toEqual({ kind: "done" });
		expect(task(landed, 1).replies.at(-1)).toEqual({ at: 4, note: { kind: "landed", text: "Landed abc." } });
		const failed = play([[4, { op: "land", task: 1, outcome: "failed", text: "Not landed: bun test failed." }]], asked);
		expect(unstartedReady(failed).map(each => each.id)).toEqual([1]);
		expect(task(failed, 1).replies.at(-1)).toEqual({ at: 4, note: { kind: "land-failed", text: "Not landed: bun test failed." } });
		const refused = play([[4, { op: "land", task: 1, outcome: "refused", text: "Not landed: this repository has no .omp/land.json." }]], asked);
		expect(statusOf(refused, task(refused, 1))).toEqual({ kind: "done" });
		expect(task(refused, 1).replies.at(-1)).toEqual({ at: 4, note: { kind: "land-refused", text: "Not landed: this repository has no .omp/land.json." } });
	});

	test("a land line from before outcomes reads as landed or failed, and a start line's old worktree is dropped", () => {
		const state = readLog(
			[
				JSON.stringify({ op: "post", by: user, workspace: WS, title: "One", at: 0, id: 1 }),
				JSON.stringify({ op: "start", task: 1, sessionId: "a", branch: "board/1", worktree: "/work/app-wt/board-1", at: 1 }),
				JSON.stringify({ op: "done", sessionId: "a", task: 1, at: 2 }),
				JSON.stringify({ op: "reply", by: user, task: 1, text: "Merge on main", at: 3 }),
				JSON.stringify({ op: "land", task: 1, landed: false, text: "Not landed.", at: 4 }),
			].join("\n"),
		);
		expect(branchOf(task(state, 1))).toBe("board/1");
		expect(task(state, 1).replies.at(-1)).toEqual({ at: 4, note: { kind: "land-failed", text: "Not landed." } });
		expect(unstartedReady(state).map(each => each.id)).toEqual([1]);
	});

	test("a Board task whose session failed to start is failed with the reason, until the user's reply starts it again", () => {
		const failed = play([
			[0, { op: "post", by: user, workspace: WS, title: "One" }],
			[1, { op: "start", task: 1, sessionId: null, error: "No worktree" }],
		]);
		expect(statusOf(failed, task(failed, 1))).toEqual({ kind: "failed", error: "No worktree" });
		expect(unstartedReady(failed)).toEqual([]);
		const replied = play([[2, { op: "reply", by: user, task: 1, text: "Try again" }]], failed);
		expect(statusOf(replied, task(replied, 1))).toEqual({ kind: "ready" });
		expect(unstartedReady(replied).map(each => each.id)).toEqual([1]);
	});

	test("a start untrusted agent code refused keeps its trust ask, and the server's retry makes the Board task ready again", () => {
		const trust = { root: WS, rootDisplay: "~/work/app", code: [{ kind: "land-config", id: ".omp/land.json", name: ".omp/land.json", hash: "h", change: "new" as const }] };
		const change = parseChange({ op: "start", task: 1, sessionId: null, error: "Not trusted.", trust }, true);
		expect(change).toEqual({ op: "start", task: 1, sessionId: null, error: "Not trusted.", trust });
		expect(parseChange({ op: "start", task: 1, sessionId: null, error: "Not trusted.", trust: { root: WS } }, true)).toEqual({ op: "start", task: 1, sessionId: null, error: "Not trusted." });
		expect(parseChange({ op: "retry", task: 1 })).toBeNull();
		expect(parseChange({ op: "retry", task: 1 }, true)).toEqual({ op: "retry", task: 1 });
		const posted = play([[0, { op: "post", by: user, workspace: WS, title: "One" }]]);
		expect(applyChange(posted, { op: "retry", task: 1 }, 1)).toEqual({ error: "Board task #1 has no failed start to try again." });
		const failed = play([[1, change!]], posted);
		expect(statusOf(failed, task(failed, 1))).toEqual({ kind: "failed", error: "Not trusted.", trust });
		const retried = play([[2, { op: "retry", task: 1 }]], failed);
		expect(statusOf(retried, task(retried, 1))).toEqual({ kind: "ready" });
		expect(unstartedReady(retried).map(each => each.id)).toEqual([1]);
		expect(task(retried, 1).replies.map(entry => ("note" in entry ? entry.note.kind : null))).toEqual(["start-failed"]);
	});

	test(`after ${MAX_EXITS} sessions in a row exit without marking it done, a Board task fails instead of starting another; the user's reply between rounds resets the count`, () => {
		const round = (at: number, sessionId: string): [number, BoardChange][] => [
			[at, { op: "start", task: 1, sessionId }],
			[at + 1, { op: "expire", task: 1 }],
		];
		const posted = play([[0, { op: "post", by: user, workspace: WS, title: "One" }]]);
		const twice = play([...round(1, "a"), ...round(3, "b")], posted);
		expect(statusOf(twice, task(twice, 1))).toEqual({ kind: "ready" });
		const thrice = play(round(5, "c"), twice);
		expect(statusOf(thrice, task(thrice, 1))).toEqual({ kind: "failed", error: "Its last 3 sessions exited without marking it done." });
		expect(unstartedReady(thrice)).toEqual([]);
		const retried = play([[7, { op: "reply", by: user, task: 1, text: "Try again" }], ...round(8, "d")], thrice);
		expect(statusOf(retried, task(retried, 1))).toEqual({ kind: "ready" });
		const replied = play([[1, { op: "start", task: 1, sessionId: "a" }], [2, { op: "expire", task: 1 }], [3, { op: "reply", by: user, task: 1, text: "Go on" }], ...round(4, "b"), ...round(6, "c")], posted);
		expect(statusOf(replied, task(replied, 1))).toEqual({ kind: "ready" });
	});

	test("the user closes a Board task that is not done: it is done, keeps the session started on it, and their reply reopens it", () => {
		const started = play([
			[0, { op: "post", by: user, workspace: WS, title: "One" }],
			[1, { op: "start", task: 1, sessionId: "a" }],
		]);
		const closed = play([[2, { op: "close", by: user, task: 1 }]], started);
		expect(statusOf(closed, task(closed, 1))).toEqual({ kind: "done" });
		expect(task(closed, 1).start).toEqual({ sessionId: "a", at: 1 });
		expect(task(closed, 1).replies.at(-1)).toEqual({ at: 2, note: { kind: "closed" } });
		expect(applyChange(closed, { op: "close", by: user, task: 1 }, 3)).toEqual({ error: "Board task #1 is done." });
		expect(applyChange(closed, { op: "done", sessionId: "a", task: 1 }, 3)).toEqual({ error: "Board task #1 was already done, so this done changed nothing." });
		const reopened = play([[3, { op: "reply", by: user, task: 1, text: "Pick it up again" }]], closed);
		expect(unstartedReady(reopened).map(each => each.id)).toEqual([1]);
		expect(parseChange({ op: "close", by: session("a"), task: 1 })).toBeNull();
	});

	test("a start whose Board task was claimed, closed, or done meanwhile is refused", () => {
		const posted = play([[0, { op: "post", by: user, workspace: WS, title: "One" }]]);
		const claimed = play([[1, { op: "claim", sessionId: "terminal", task: 1 }]], posted);
		expect(applyChange(claimed, { op: "start", task: 1, sessionId: "auto" }, 2)).toEqual({ error: "Board task #1 is not ready to start." });
		const closed = play([[1, { op: "close", by: user, task: 1 }]], posted);
		expect(applyChange(closed, { op: "start", task: 1, sessionId: "auto" }, 2)).toEqual({ error: "Board task #1 is not ready to start." });
	});

	test("a change from an inbox file already applied changes nothing, as after a crash before the file was deleted, also once read back from the log", () => {
		const post: BoardChange = { op: "post", by: session("a"), workspace: WS, title: "One", request: "1-abc.json" };
		const first = applyChange(emptyBoard(), post, 0);
		if ("error" in first) throw new Error(first.error);
		expect(first.event).toMatchObject({ op: "post", request: "1-abc.json" });
		expect(applyChange(first.ok, post, 1)).toEqual({ ok: first.ok, event: null });
		const read = readLog(`${JSON.stringify(first.event)}\n`);
		expect(applyChange(read, post, 1)).toEqual({ ok: read, event: null });
		expect(read.tasks).toHaveLength(1);
	});

	test("a post needs an absolute workspace", () => {
		expect(applyChange(emptyBoard(), { op: "post", by: user, workspace: "app", title: "One" }, 0)).toEqual({ error: "A Board task's workspace must be an absolute path." });
	});

	test("a reply keeps the launch picked for the session it wakes", () => {
		const launch = { model: { provider: "anthropic", id: "claude-opus-5-5" }, thinking: "high", skill: null };
		const change = parseChange({ op: "reply", by: user, task: 1, text: "Go on", launch }, false);
		expect(change).toEqual({ op: "reply", by: user, task: 1, text: "Go on", launch });
		const replied = play([[1, change as BoardChange]], play([[0, { op: "post", by: user, workspace: WS, title: "One" }]]));
		expect(task(replied, 1).replies.at(-1)).toEqual({ at: 1, by: user, text: "Go on", launch });
	});

	test("the server's own changes never come from a page or a tool", () => {
		expect(parseChange({ op: "expire", task: 1 })).toBeNull();
		expect(parseChange({ op: "start", task: 1, sessionId: "a" })).toBeNull();
		expect(parseChange({ op: "land", task: 1, outcome: "landed", text: "Landed." }, false)).toBeNull();
		expect(parseChange({ op: "land", task: 1, outcome: "landed", text: "Landed." }, true)).toEqual({ op: "land", task: 1, outcome: "landed", text: "Landed." });
		expect(parseChange({ op: "renew", task: 1, sessionId: "a" }, false)).toBeNull();
		expect(parseChange({ op: "claim", task: 1, sessionId: "a" }, false)).toEqual({ op: "claim", task: 1, sessionId: "a" });
	});

	test("only the server posts as a routine, and a routine's post may be as long as a whole run's", () => {
		const routine = { kind: "routine", routineId: "r1", name: "Digest" } as const;
		const post = { op: "post", by: routine, workspace: WS, title: "Digest", text: "x".repeat(MAX_ROUTINE_TEXT) } as const;
		expect(parseChange(post, false)).toBeNull();
		expect(parseChange({ op: "reply", by: routine, task: 1, text: "Again." }, false)).toBeNull();
		expect(parseChange(post, true)).toEqual(post);
		expect(parseChange({ ...post, text: "x".repeat(MAX_ROUTINE_TEXT + 1) }, true)).toBeNull();
		expect(parseChange({ ...post, by: user, text: "x".repeat(MAX_TEXT + 1) }, true)).toBeNull();
	});

	test("only a routine's Board task keeps a quiet done, which doneQuietly reads for the session from the turn's start", () => {
		expect(parseChange({ op: "done", sessionId: "a", task: 1, text: "Nothing new.", quiet: true }, false)).toEqual({ op: "done", sessionId: "a", task: 1, text: "Nothing new.", quiet: true });
		const routine = { kind: "routine", routineId: "r1", name: "Digest" } as const;
		const started = (id: number, by: BoardAuthor): [number, BoardChange][] => [
			[0, { op: "post", by, workspace: WS, title: `Task ${id}` }],
			[1, { op: "start", task: id, sessionId: `s${id}` }],
		];
		const state = play([...started(1, routine), [2, { op: "done", sessionId: "s1", task: 1, quiet: true }], ...started(2, user), [3, { op: "done", sessionId: "s2", task: 2, quiet: true }]]);
		expect([task(state, 1).replies.at(-1), task(state, 2).replies.at(-1)]).toEqual([
			{ at: 2, note: { kind: "done", sessionId: "s1", quiet: true } },
			{ at: 3, note: { kind: "done", sessionId: "s2" } },
		]);
		expect([doneQuietly(state, "s1", 2), doneQuietly(state, "s1", 3), doneQuietly(state, "s2", 0)]).toEqual([true, false, false]);
	});

	test("a routine's reply on its Board task whose session failed to start starts it again, and one on a done Board task does not reopen it", () => {
		const routine = { kind: "routine", routineId: "r1", name: "Digest" } as const;
		const failed = play([
			[0, { op: "post", by: routine, workspace: WS, title: "Digest" }],
			[1, { op: "start", task: 1, sessionId: null, error: "No worktree" }],
		]);
		expect(unstartedReady(play([[2, { op: "reply", by: routine, task: 1, text: "Again." }]], failed)).map(each => each.id)).toEqual([1]);
		const done = play([
			[0, { op: "post", by: routine, workspace: WS, title: "Digest" }],
			[1, { op: "start", task: 1, sessionId: "a" }],
			[2, { op: "done", sessionId: "a", task: 1 }],
			[3, { op: "reply", by: routine, task: 1, text: "Again." }],
		]);
		expect(statusOf(done, task(done, 1))).toEqual({ kind: "done" });
	});
});

describe("outcomes", () => {
	const posted = (): BoardState =>
		play([
			[0, { op: "post", by: user, workspace: WS, title: "Dark mode", outcomes: ["The switch shows", "  ", "The  theme follows it"] }],
			[1, { op: "start", task: 1, sessionId: "s1" }],
		]);
	const report = (index: number, met: boolean, proof: string, sessionId = "s1"): BoardChange => ({ op: "outcome", sessionId, task: 1, index, met, proof });
	const refused = (state: BoardState, change: BoardChange): string => {
		const applied = applyChange(state, change, 9);
		return "error" in applied ? applied.error : "";
	};

	test("a post's outcomes start unreported, one per non-blank line, and a post from an older log reads with none", () => {
		expect(task(posted(), 1).outcomes).toEqual([
			{ text: "The switch shows", met: null, proof: "" },
			{ text: "The theme follows it", met: null, proof: "" },
		]);
		const old = readLog(`${JSON.stringify({ op: "post", by: user, workspace: WS, title: "Old", at: 0, id: 1 })}\n`);
		expect(task(old, 1).outcomes).toEqual([]);
	});

	test("done is refused while an outcome is unreported, listing each; one reported not met does not block it", () => {
		let state = posted();
		const done: BoardChange = { op: "done", sessionId: "s1", task: 1, text: "Shipped." };
		const both = refused(state, done);
		expect(both).toContain("2 outcomes nobody reported");
		expect(both).toContain("1. The switch shows");
		expect(both).toContain("2. The theme follows it");
		state = play([[2, report(0, true, "  `bun test` passed  ")]], state);
		const one = refused(state, done);
		expect(one).toContain("an outcome nobody reported");
		expect(one).not.toContain("1. The switch shows");
		state = play([[3, report(1, false, "It needs a reload.")], [4, done]], state);
		expect(statusOf(state, task(state, 1))).toEqual({ kind: "done" });
		expect(task(state, 1).outcomes).toEqual([
			{ text: "The switch shows", met: true, proof: "`bun test` passed" },
			{ text: "The theme follows it", met: false, proof: "It needs a reload." },
		]);
	});

	test("only the session that holds the Board task reports an outcome it has, with proof, while it is not done", () => {
		const state = posted();
		expect(refused(state, report(0, true, "ok", "s2"))).toContain("holds no claim");
		expect(refused(state, report(2, true, "ok"))).toBe("Board task #1 has no outcome 3; it has 2.");
		expect(refused(state, report(0, true, "  "))).toContain("needs its proof");
		const done = play([[2, report(0, true, "ok")], [3, report(1, true, "ok")], [4, { op: "done", sessionId: "s1", task: 1 }]], state);
		expect(refused(done, report(0, false, "Broke."))).toBe("Board task #1 is done.");
		// A Board task without outcomes is done as before.
		const plain = play([[0, { op: "post", by: user, workspace: WS, title: "Plain" }], [1, { op: "start", task: 1, sessionId: "s1" }], [2, { op: "done", sessionId: "s1", task: 1 }]]);
		expect(statusOf(plain, task(plain, 1))).toEqual({ kind: "done" });
	});

	test("the user's reply on a done Board task makes each outcome not met unreported again, and keeps the met ones", () => {
		const state = play([[2, report(0, true, "Seen.")], [3, report(1, false, "Waits on your answer.")], [4, { op: "done", sessionId: "s1", task: 1 }], [5, { op: "reply", by: user, task: 1, text: "Yes, build that" }]], posted());
		expect(task(state, 1).doneAt).toBeNull();
		expect(task(state, 1).outcomes).toEqual([
			{ text: "The switch shows", met: true, proof: "Seen." },
			{ text: "The theme follows it", met: null, proof: "" },
		]);
	});

	test("a post's outcomes and an outcome report parse from the page, the tool, and the log; anything else is refused", () => {
		const post = { op: "post", by: user, workspace: WS, title: "T", outcomes: ["A", "B"] };
		expect(parseChange(post)).toEqual(post as BoardChange);
		expect(parseChange({ ...post, outcomes: [] })).toEqual({ op: "post", by: user, workspace: WS, title: "T" });
		expect(parseChange({ ...post, outcomes: Array.from({ length: MAX_OUTCOMES + 1 }, () => "A") })).toBeNull();
		expect(parseChange({ ...post, outcomes: [1] })).toBeNull();
		expect(parseChange({ ...post, outcomes: ["x".repeat(MAX_TITLE + 1)] })).toBeNull();
		const outcome = { op: "outcome", sessionId: "s1", task: 1, index: 0, met: false, proof: "Why." };
		expect(parseChange(outcome)).toEqual(outcome as BoardChange);
		expect(parseChange({ ...outcome, index: -1 })).toBeNull();
		expect(parseChange({ ...outcome, met: "yes" })).toBeNull();
		expect(parseChange({ ...outcome, proof: undefined })).toBeNull();
		const applied = applyChange(posted(), report(0, true, "ok"), 5);
		if ("error" in applied || !applied.event) throw new Error("refused");
		const log = [{ ...post, at: 0, id: 1 }, { op: "start", task: 1, sessionId: "s1", at: 1 }, applied.event].map(line => JSON.stringify(line)).join("\n");
		expect(task(readLog(log), 1).outcomes).toEqual([
			{ text: "A", met: true, proof: "ok" },
			{ text: "B", met: null, proof: "" },
		]);
	});
});

describe("quick links", () => {
	const link = (url: string, title: string, replaces?: string): BoardChange => ({ op: "link", by: user, workspace: WS, url, title, ...(replaces ? { replaces } : {}) });

	test("a Workspace keeps its links in the order added, an edit keeps its place, and a removal drops only that Workspace's link", () => {
		const state = play([
			[0, link("https://linear.app/team", "Linear")],
			[1, link("https://github.com/org/app", "Repo")],
			[2, { op: "link", by: user, workspace: "/work/other", url: "https://linear.app/team", title: "Other Linear" }],
			[3, link("https://linear.app/team/cycle", "  Cycle  ", "https://linear.app/team")],
			[4, { op: "unlink", by: user, workspace: WS, url: "https://github.com/org/app" }],
		]);
		expect(state.links).toEqual([
			{ workspace: WS, url: "https://linear.app/team/cycle", title: "Cycle" },
			{ workspace: "/work/other", url: "https://linear.app/team", title: "Other Linear" },
		]);
	});

	test("refuses an address that is not http or https, a second link to the same address, and a removal of a missing link", () => {
		const state = play([[0, link("https://linear.app/team", "Linear")]]);
		expect(applyChange(state, link("javascript:alert(1)", "Bad"), 1)).toEqual({ error: "A quick link needs an http or https address." });
		expect(applyChange(state, link("https://linear.app/team", "Again"), 1)).toEqual({ error: "This Workspace already has a quick link to https://linear.app/team." });
		expect(applyChange(state, { op: "unlink", by: user, workspace: WS, url: "https://nope.dev" }, 1)).toEqual({ error: "There is no quick link to https://nope.dev." });
	});

	test("only the user's link changes parse, so a session's board tool cannot add one", () => {
		expect(parseChange({ op: "link", by: session("s1"), workspace: WS, url: "https://a.dev", title: "A" })).toBeNull();
		expect(parseChange({ op: "link", by: user, workspace: WS, url: "https://a.dev", title: "A" })).toEqual({ op: "link", by: user, workspace: WS, url: "https://a.dev", title: "A" });
	});
});

describe("BoardLog", () => {
	const dir = mkdtempSync(join(tmpdir(), "board-log-"));
	afterAll(() => rmSync(dir, { recursive: true, force: true }));

	test("appends each change it takes as one line, reads the same Board back, and skips a half-written last line", () => {
		const path = join(dir, "board-events.jsonl");
		let now = 100;
		const log = new BoardLog(path, () => now);
		log.apply({ op: "post", by: user, workspace: WS, title: "One" });
		now = 200;
		log.apply({ op: "reply", by: user, task: 1, text: "More detail" });
		expect(() => log.apply({ op: "claim", sessionId: "a", task: 7 })).toThrow("There is no Board task #7.");
		expect(readFileSync(path, "utf8").trim().split("\n")).toHaveLength(2);
		writeFileSync(path, `${readFileSync(path, "utf8")}{"op":"cla`);
		expect(new BoardLog(path).value).toEqual(log.value);
		expect(readLog(readFileSync(path, "utf8")).tasks[0]?.replies).toEqual([{ at: 200, by: user, text: "More detail" }]);
	});

	test("a change after a half-written last line starts its own line, so reopening the log still holds it", () => {
		const path = join(dir, "torn.jsonl");
		const first = new BoardLog(path, () => 100);
		first.apply({ op: "post", by: user, workspace: WS, title: "One" });
		writeFileSync(path, `${readFileSync(path, "utf8")}{"op":"cla`);
		const after = new BoardLog(path, () => 200);
		after.apply({ op: "post", by: user, workspace: WS, title: "Two" });
		after.apply({ op: "post", by: user, workspace: WS, title: "Three" });
		expect(new BoardLog(path).value.tasks.map(task => task.title)).toEqual(["One", "Two", "Three"]);
	});

	test("reload takes the events another server appended, so a server that takes over goes on from the whole log", () => {
		const path = join(dir, "two-servers.jsonl");
		const standby = new BoardLog(path, () => 100);
		const owner = new BoardLog(path, () => 100);
		owner.apply({ op: "post", by: user, workspace: WS, title: "One" });
		expect(standby.value.tasks).toEqual([]);
		standby.reload();
		standby.apply({ op: "post", by: user, workspace: WS, title: "Two" });
		expect(new BoardLog(path).value.tasks.map(task => [task.id, task.title])).toEqual([
			[1, "One"],
			[2, "Two"],
		]);
	});

	test("a tool's change handed over again after a crash is taken without a second event", () => {
		const path = join(dir, "repeated.jsonl");
		const log = new BoardLog(path, () => 100);
		const change: BoardChange = { op: "post", by: session("a"), workspace: WS, title: "One", request: "1-a.json" };
		expect(log.apply(change)).toBe(true);
		expect(new BoardLog(path, () => 200).apply(change)).toBe(true);
		expect(readFileSync(path, "utf8").trim().split("\n")).toHaveLength(1);
		expect(new BoardLog(path).value.tasks).toHaveLength(1);
	});
});
