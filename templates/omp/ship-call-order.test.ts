import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verificationRefusal } from "./agent/extensions/ship/checks";
import { type ToolRun, toolRuns } from "./agent/extensions/ship/runs";
import { ProofTracker } from "./agent/extensions/ship/proof";
import { STATE_ENTRY } from "./agent/extensions/ship/stages";

const CHECK = "bun run check";
const run = (name: string, input: Record<string, unknown>): ToolRun => ({ name, input, ok: true });
const edit = run("edit", { path: "src/a.ts" });
const check = run("bash", { command: CHECK });
/** The branch entries of one call and its result. */
const held = (id: string, { name, input }: ToolRun) => [
	{ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id, name, arguments: input }] } },
	{ type: "message", message: { role: "toolResult", toolCallId: id, toolName: name, isError: false } },
];
const cell = run("eval", { language: "js", code: "await tool.edit(…)" });

describe("calls an eval cell made", () => {
	test("an edit that finished before the check leaves it standing", () => {
		const live = new Map([["js-edit-1", edit], ["cell", cell], ["check", check]]);
		const runs = toolRuns([...held("cell", cell), ...held("check", check)], undefined, live);
		expect(runs).toEqual([edit, cell, check]);
		expect(verificationRefusal("draft_pr", runs, [])).toBeUndefined();
	});

	test("an edit that finished after the check still cancels it", () => {
		const live = new Map([["check", check], ["js-edit-1", edit], ["cell", cell]]);
		const runs = toolRuns([...held("check", check), ...held("cell", cell)], undefined, live);
		expect(runs).toEqual([check, edit, cell]);
		expect(verificationRefusal("draft_pr", runs, [])).toContain("since the last `edit` call");
	});

	test("calls from before a resume come first, and a call the branch holds in another order counts where it finished", () => {
		const live = new Map([["check", check], ["js-edit-1", edit], ["cell", cell]]);
		expect(toolRuns([...held("old", check), ...held("cell", cell), ...held("check", check)], undefined, live)).toEqual([check, check, edit, cell]);
	});

	test("during a Cursor turn, whose calls the branch does not hold yet, the calls keep the order they finished in", () => {
		expect(toolRuns(held("old", edit), undefined, new Map([["a", edit], ["b", check]]))).toEqual([edit, edit, check]);
	});

	/** Whether ship blocks a push during a Fix CI round after `order`, each call its own turn, the edit made from an eval cell. */
	const pushBlocked = async (order: ("edit" | "check")[]) => {
		const hooks: Record<string, (event: object, ctx: object) => Promise<{ block?: boolean; reason?: string } | undefined>> = {};
		// Stands for any zod schema: every property and call gives itself, and parsing takes any value as it is.
		const parse = (data: unknown) => ({ success: true, data });
		const schema: unknown = new Proxy(() => undefined, { get: (_, key) => (key === Symbol.toPrimitive ? () => "" : key === "safeParse" ? parse : schema), apply: () => schema });
		const entries: object[] = [{ type: "custom", customType: STATE_ENTRY, data: { stage: "live", work: "fix_ci", failingChecks: ["ci"] } }];
		const extension: (pi: object) => void = (await import(join(import.meta.dir, "agent/extensions/ship.ts"))).default;
		extension({
			zod: schema, pi: { z: schema }, registerTool() {}, appendEntry() {}, sendMessage() {},
			on(name: string, handler: (typeof hooks)[string]) { hooks[name] = handler; },
			exec: async () => ({ code: 1, stdout: "", stderr: "offline" }),
		});
		const ctx = { cwd: tmpdir(), hasUI: false, sessionManager: { getBranch: () => entries, getSessionId: () => "s", getUsageStatistics: () => ({ totalTokens: 0, cost: 0 }) }, isIdle: () => true, agent: { kind: "main" } };
		await hooks.session_switch!({}, ctx);
		const call = (id: string, { name, input }: ToolRun) => hooks.tool_call!({ toolCallId: id, toolName: name, input }, ctx);
		const answer = (id: string, { name, input }: ToolRun) => hooks.tool_result!({ toolCallId: id, toolName: name, input, isError: false, content: [] }, ctx);
		for (const step of order) {
			const outer = step === "edit" ? cell : check;
			await call(step, outer);
			if (step === "edit") {
				await call("js-edit-1", edit);
				await answer("js-edit-1", edit);
			}
			await answer(step, outer);
			entries.push(...held(step, outer));
			await hooks.turn_end!({}, ctx);
		}
		return (await call("push", run("bash", { command: "git push" })))?.block === true;
	};

	test("ship places the edit across turns: before the check it lets a Fix CI push go, after it the push waits", async () => {
		expect(await pushBlocked(["edit", "check"])).toBe(false);
		expect(await pushBlocked(["check", "edit"])).toBe(true);
	});
});

describe("a check beside other calls", () => {
	/** The tracker after a check ran in `dir` beside `others`, one called before it and the rest after, all ending after it, with `meanwhile` run before it ends. */
	const beside = async (dir: string, others: string[], meanwhile = () => {}) => {
		const tracker = new ProofTracker();
		const [first, ...rest] = others;
		await tracker.called("first", undefined, undefined, first);
		await tracker.called("check", CHECK, dir);
		for (const [i, tool] of rest.entries()) await tracker.called(`rest-${i}`, undefined, undefined, tool);
		meanwhile();
		await tracker.answered({ toolCallId: "check", toolName: "bash", input: { command: CHECK } });
		await tracker.answered({ toolCallId: "first", toolName: first!, input: {} });
		return { proven: tracker.proofs.has("check"), beside: tracker.beside.has("check"), ...(tracker.written.has("check") ? { written: true } : {}) };
	};

	test("keeps its proof beside only reads and waits, and keeps none beside an edit, another command, or an eval", async () => {
		const dir = mkdtempSync(join(tmpdir(), "ship-beside-"));
		try {
			execFileSync("git", ["init", "-q", dir]);
			writeFileSync(join(dir, "a.ts"), "export {};\n");
			expect(await beside(dir, ["read", "read"])).toEqual({ proven: true, beside: false });
			expect(await beside(dir, ["wait", "read"])).toEqual({ proven: true, beside: false });
			for (const tool of ["edit", "bash", "eval"]) {
				expect(await beside(dir, ["read", tool]), tool).toEqual({ proven: false, beside: true });
				expect(await beside(dir, [tool, "read"]), tool).toEqual({ proven: false, beside: true });
			}
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("keeps its proof beside subagents only when none wrote a file while it ran, even one put back", async () => {
		const dir = mkdtempSync(join(tmpdir(), "ship-beside-task-"));
		const file = join(dir, "src/a.ts");
		try {
			execFileSync("git", ["init", "-q", dir]);
			mkdirSync(join(dir, "src"));
			writeFileSync(file, "export {};\n");
			expect(await beside(dir, ["task", "read"])).toEqual({ proven: true, beside: false });
			expect(await beside(dir, ["read", "task"])).toEqual({ proven: true, beside: false });
			expect(await beside(dir, ["task", "bash"])).toEqual({ proven: false, beside: true });
			for (const contents of [["export const b = 1;\n"], ["export {};\n", "export const b = 1;\n"]]) {
				const write = () => { for (const content of contents) writeFileSync(file, content); };
				expect(await beside(dir, ["task"], write)).toEqual({ proven: false, beside: true, written: true });
			}
			const added = join(dir, "src/b.ts");
			expect(await beside(dir, ["task"], () => { writeFileSync(added, ""); rmSync(added); })).toEqual({ proven: false, beside: true, written: true });
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
