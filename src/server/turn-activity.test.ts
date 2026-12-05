import { describe, expect, test } from "bun:test";
import { TurnActivity } from "./turn-activity";

const start = (toolCallId: string, args: unknown, intent?: string) => ({ type: "tool_execution_start", toolCallId, toolName: "bash", args, intent });

describe("TurnActivity", () => {
	test("shows the latest call's intent, else its telling argument, keeps it between calls, and clears when the turn ends", () => {
		const turns = new TurnActivity();
		expect(turns.heard("i1", start("c1", { command: "bun test" }))).toBe(true);
		expect(turns.activity("i1")).toBe("bun test");
		expect(turns.heard("i1", start("c2", { path: "a.ts" }, "Reading the roster"))).toBe(true);
		expect(turns.activity("i1")).toBe("Reading the roster");
		expect(turns.heard("i1", { type: "tool_execution_end", toolCallId: "c2" })).toBe(false);
		expect(turns.heard("i1", start("c3", {}))).toBe(false);
		expect(turns.activity("i1")).toBe("Reading the roster");
		expect(turns.activity("i2")).toBe(null);
		expect(turns.heard("i1", { type: "agent_end" })).toBe(true);
		expect(turns.activity("i1")).toBe(null);
	});

	test("times the running turn from its start until it ends, and a new turn restarts the clock", () => {
		const turns = new TurnActivity();
		expect(turns.heard("i1", { type: "agent_start" }, 1000)).toBe(true);
		turns.heard("i1", start("c1", { command: "bun test" }), 5000);
		expect(turns.startedAt("i1")).toBe(1000);
		expect(turns.heard("i1", { type: "agent_end" }, 9000)).toBe(true);
		expect(turns.startedAt("i1")).toBe(null);
		turns.heard("i1", { type: "agent_start" }, 20_000);
		expect(turns.startedAt("i1")).toBe(20_000);
	});
});
