import { afterAll, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { packageDir } from "../../src/omp/install";
import type { RawOp } from "./agent/extensions/project-memory/contract";
import { FEEDBACK_TYPE, PREFERENCES_TYPE, readsAsFeedback } from "./agent/extensions/project-memory/preferences";

interface Message {
	customType: string;
	content: string;
}
interface Entry extends Partial<Message> {
	type: string;
}
type Handler = (event: object, ctx: object) => { message?: Message; continue?: boolean } | undefined;
interface Tool {
	execute(id: string, params: unknown, signal: undefined, onUpdate: undefined, ctx: object): Promise<{ isError?: boolean }>;
}

// Imported by path, not statically, as in project-memory.test.ts.
const { default: projectMemory }: { default(pi: object): void } = await import(join(import.meta.dir, "agent/extensions/project-memory.ts"));
const zod: unknown = await import(createRequire(join(packageDir, "package.json")).resolve("@oh-my-pi/omptype/zod"));

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "preferences-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

function repo(): string {
	const dir = mkdtempSync(join(scratch, "repo-"));
	const git = (...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { stdio: "ignore" });
	git("init", "-q", "-b", "main");
	git("commit", "-q", "--allow-empty", "-m", "Start");
	return dir;
}

function session(id: string, cwd: string, { kind = "main", mode = "tui", branch = [] as Entry[] } = {}) {
	const handlers: [string, Handler][] = [];
	let tool: Tool | undefined;
	let idle = false;
	const sent: string[] = [];
	const ctx = { cwd, mode, agent: { kind }, isIdle: () => idle, sessionManager: { getBranch: () => branch, getSessionId: () => id } };
	projectMemory({
		zod,
		on: (name: string, handler: Handler) => handlers.push([name, handler]),
		registerTool: (registered: Tool) => {
			tool = registered;
		},
		sendMessage: (message: Message, { deliverAs }: { deliverAs: string }) => {
			sent.push(deliverAs);
			if (deliverAs === "aside") branch.push({ type: "custom_message", ...message });
		},
	});
	const emit = (name: string, event: object) => handlers.filter(([on]) => on === name).map(([, handler]) => handler(event, ctx));
	return {
		sent,
		/** The preferences and feedback notes the prompt brings, as `[type, text]`. */
		prompt(prompt: string) {
			const messages = emit("before_agent_start", { reason: "prompt", prompt }).flatMap(result => (result?.message ? [result.message] : []));
			branch.push(...messages.map(message => ({ type: "custom_message", ...message })));
			emit("message_end", { message: { role: "user", content: prompt } });
			return messages.filter(({ customType }) => customType === PREFERENCES_TYPE || customType === FEEDBACK_TYPE);
		},
		compact(whileIdle = false) {
			idle = whileIdle;
			branch.push({ type: "compaction" });
			emit("session_compact", {});
			idle = false;
		},
		/** Ends the turn with `text`; whether the agent is sent back. */
		stop(text: string, stopReason = "stop") {
			emit("message_end", { message: { role: "assistant", content: [{ type: "text", text }], stopReason } });
			return emit("session_stop", {}).some(result => result?.continue);
		},
		edited: (path: string, isError = false) => emit("tool_result", { toolName: "edit", input: { path }, isError }),
		save: (...ops: RawOp[]) => tool?.execute("call", { ops }, undefined, undefined, ctx),
		context: () => branch.slice(branch.findLastIndex(({ type }) => type === "compaction") + 1).filter(({ customType }) => customType === PREFERENCES_TYPE).map(({ content }) => content),
	};
}

const bench: RawOp = { op: "add", slug: "pref-craft-at-bench", kind: "fact", line: "Every craft happens at the workbench, never in tabs.", body: "« les crafts se font tous à l'établi »" };

test("real corrections read as feedback, and orders to carry on do not", () => {
	const corrections = [
		"les crafts se font tous à l'établi",
		"les bras & main sont trop fines",
		"pour les settings tu m'as pas demandé mon avis, je voulais une page plutot que dans le select",
		"the arm is still way too long",
		"that's super ugly",
		"when clicking the + in the composer it should open a menu instead of opening window for file picker directly",
		"stop bots test on ending the game, only keep them for crash and fps tests",
		"C'est extrêmement moche",
		"I prefere the small one",
		"ok je veux que ça soit plus sombre",
		"pas d'araignées",
	];
	expect(corrections.filter(prompt => !readsAsFeedback(prompt))).toEqual([]);
	const orders = ["Merge on main", "Land it again now", "continue", "Stop both landings and restart them with priority", "Do 1 and 3", "where can I test the variants?"];
	expect(orders.filter(readsAsFeedback)).toEqual([]);
});

test("a saved correction returns after each compaction, in the next session, and in a subagent", async () => {
	const dir = repo();
	const me = session("mine", dir);
	expect(me.prompt("les crafts se font tous à l'établi").map(({ customType }) => customType)).toEqual([FEEDBACK_TYPE]);
	await me.save(bench);
	expect(me.stop("Done.")).toBe(false);
	for (let i = 0; i < 3; i++) {
		me.compact();
		expect(me.context()).toEqual([expect.stringContaining(bench.line!)]);
	}
	expect(me.prompt("continue")).toEqual([]);

	expect(session("next", dir).prompt("continue")).toEqual([expect.objectContaining({ content: expect.stringContaining(bench.line!) })]);
	const sub = session("sub", dir, { kind: "sub" });
	expect(sub.prompt("the arm is too long").map(({ customType }) => customType)).toEqual([PREFERENCES_TYPE]);
	expect(sub.stop("Done.")).toBe(false);
	expect(session("print", dir, { mode: "print" }).prompt("that's ugly")).toEqual([]);
});

test("a compaction between turns queues the preferences once, and the next prompt does not repeat them", async () => {
	const me = session("mine", repo());
	await me.save(bench);
	me.compact(true);
	expect(me.sent).toEqual(["nextTurn"]);
	expect(me.prompt("continue")).toEqual([]);
});

test("a changed preference is sent again, and a deleted last one is taken back", async () => {
	const me = session("mine", repo());
	await me.save(bench);
	me.prompt("continue");
	await me.save({ op: "update", slug: bench.slug, line: "Crafts happen at the forge." });
	expect(me.prompt("continue")[0]?.content).toContain("at the forge");
	await me.save({ op: "delete", slug: bench.slug });
	expect(me.prompt("continue")[0]?.content).toContain("took back every preference");
	expect(me.prompt("continue")).toEqual([]);
});

test("a turn that ends with feedback unsaved is sent back once, unless it is a one-off, saved for every repository, or cut short", () => {
	const me = session("mine", repo());
	me.prompt("that's super ugly");
	expect(me.stop("Fixed.")).toBe(true);
	expect(me.stop("Fixed.")).toBe(false);
	me.prompt("that's super ugly");
	expect(me.stop("Fixed.\nOne-off: this icon only.")).toBe(false);
	me.prompt("always answer in French");
	me.edited("~/.omp/agent/AGENTS.md", true);
	me.edited("~/.omp/agent/AGENTS.md");
	expect(me.stop("Done.")).toBe(false);
	me.prompt("that's super ugly");
	expect(me.stop("", "aborted")).toBe(false);
	me.prompt("Merge on main");
	expect(me.stop("Merged.")).toBe(true);
});
