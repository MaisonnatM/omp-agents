import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sessionRunTurn } from "./routine-turns";

const T0 = Date.parse("2026-10-05T08:00:00Z");

/** A session file of `messages`, each at its time. */
function sessionFile(messages: readonly [at: number, message: Record<string, unknown>][]): string {
	const path = join(mkdtempSync(join(tmpdir(), "routine-turns-")), "session.jsonl");
	const lines = [{ type: "session", timestamp: new Date(T0 - 1).toISOString() }, ...messages.map(([at, message]) => ({ type: "message", timestamp: new Date(at).toISOString(), message }))];
	writeFileSync(path, lines.map(line => JSON.stringify(line)).join("\n") + "\n");
	return path;
}

const usage = (input: number, total: number) => ({ input, output: 1, cacheRead: 0, cacheWrite: 0, cost: { total } });

test("a run's turn runs from its prompt to the next prompt, with what it spent and how long it took", () => {
	const path = sessionFile([
		[T0, { role: "user", content: "Check the deploys." }],
		[T0 + 10, { role: "assistant", stopReason: "toolUse", usage: usage(10, 0.5) }],
		[T0 + 30, { role: "assistant", stopReason: "stop", usage: usage(20, 0.25) }],
		[T0 + 50, { role: "user", content: "And the staging ones?" }],
		[T0 + 60, { role: "assistant", stopReason: "error", usage: usage(100, 1) }],
	]);
	expect(sessionRunTurn(path, T0, false)).toEqual({ failed: false, ms: 30, usage: { tokens: 32, cost: 0.75 } });
});

test("a run has no turn while its session works, before it replied, or without a file", () => {
	const path = sessionFile([[T0, { role: "user", content: "Check the deploys." }]]);
	expect(sessionRunTurn(path, T0, false)).toBeNull();
	expect(sessionRunTurn(sessionFile([[T0 + 5, { role: "assistant", stopReason: "stop" }]]), T0, true)).toBeNull();
	expect(sessionRunTurn(null, T0, false)).toBeNull();
});

test("a turn a provider's error ended failed", () => {
	const path = sessionFile([
		[T0, { role: "user", content: "Check the deploys." }],
		[T0 + 5, { role: "assistant", stopReason: "error", provider: "anthropic", errorMessage: "529 overloaded" }],
	]);
	expect(sessionRunTurn(path, T0, false)?.failed).toBe(true);
});
