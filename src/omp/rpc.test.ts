import { expect, test } from "bun:test";
import { parseRpcGoal, parseRpcLoop } from "./rpc";

test("reads omp's loop state as repeats done, a deadline, and the condition", () => {
	expect(parseRpcLoop({ state: "running", limit: { kind: "iterations", initial: 10, remaining: 7 }, condition: { command: "bun test", until: true } })).toEqual({ state: "running", limit: { kind: "repeats", done: 3, total: 10 }, condition: { command: "bun test", until: true } });
	expect(parseRpcLoop({ state: "paused", limit: { kind: "duration", durationMs: 60_000, deadlineMs: 90_000 } })).toEqual({ state: "paused", limit: { kind: "time", deadline: 90_000 }, condition: null });
	expect(parseRpcLoop({ state: "waiting" })).toEqual({ state: "waiting", limit: null, condition: null });
	for (const value of [undefined, null, {}, { state: "unknown" }]) expect(parseRpcLoop(value)).toBeNull();
});

test("parses native goal events without importing dashboard goal shapes", () => {
	const goal = { objective: "ship", status: "complete" as const, tokensUsed: 42, timeUsedSeconds: 3 };
	expect(parseRpcGoal(goal)).toEqual(goal);
	for (const status of ["active", "paused", "budget-limited", "complete", "dropped"] as const) expect(parseRpcGoal({ ...goal, status, tokenBudget: 100000 })).toEqual({ ...goal, status, tokenBudget: 100000 });
	for (const value of [null, {}, { ...goal, status: "unknown" }, { ...goal, objective: 1 }, { ...goal, tokensUsed: NaN }, { ...goal, timeUsedSeconds: Infinity }, { ...goal, tokenBudget: "100" }]) expect(parseRpcGoal(value)).toBeNull();
});
