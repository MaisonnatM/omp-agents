/** A checkout and a session for the tests of the recheck extension, driven by the events omp sends. */
import { expect } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const dirs: string[] = [];
/** Removes the checkouts a test file made, once its tests end. */
export const removeCheckouts = () => {
	for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
};

export const git = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { stdio: "pipe", encoding: "utf8" });

export const ONE_CHECK = { "check:price": "bun ../judge/price.ts" };

/** A checkout whose `price.ts` a script outside it judges, as an approved acceptance test does. */
export function checkout(scripts: Record<string, string> = ONE_CHECK, files: Record<string, string> = {}): string {
	const parent = realpathSync(mkdtempSync(join(tmpdir(), "recheck-")));
	dirs.push(parent);
	const dir = join(parent, "shop");
	const all = { "package.json": JSON.stringify({ scripts }), "src/price.ts": "export const price = 1;\n", "src/price.test.ts": "// approved\n", "README.md": "# Shop\n", "../judge/price.ts": "// judge\n", ...files };
	for (const [path, content] of Object.entries(all)) {
		mkdirSync(dirname(join(dir, path)), { recursive: true });
		writeFileSync(join(dir, path), content);
	}
	git(dir, "init", "-q");
	git(dir, "add", ".");
	git(dir, "commit", "-qm", "base");
	return dir;
}

/** What a handler answers omp, whichever event it handles. */
interface Answer { reason?: string; message?: { content: string }; content?: { text: string }[]; continue?: boolean; additionalContext?: string }
type Handler = (event: object, ctx: object) => Promise<Answer | undefined> | undefined;
interface Ran { exit?: number; text?: string; trace?: object; job?: string }

/** A session in `cwd` with the extension loaded, driven by the events omp sends; `setting` is OMP_RECHECK, the checkout itself by default. */
export async function session(cwd: string, { setting = cwd, kind = "main", hasUI = true }: { setting?: string; kind?: string; hasUI?: boolean } = {}) {
	// The extension imports omp's own package, which does not resolve in this repository's typecheck.
	const extension = (await import(join(import.meta.dir, "agent/extensions/recheck.ts"))).default;
	const handlers = new Map<string, Handler>();
	const before = process.env.OMP_RECHECK;
	process.env.OMP_RECHECK = setting;
	try {
		extension({ on: (name: string, handler: Handler) => handlers.set(name, handler), appendEntry: (customType: string, data: object) => entries.push({ type: "custom", customType, data }) });
	} finally {
		if (before === undefined) delete process.env.OMP_RECHECK;
		else process.env.OMP_RECHECK = before;
	}
	const entries: { type: string; customType?: string; data?: object }[] = [];
	const notices: string[] = [];
	const ctx = { cwd, hasUI, agent: { kind }, ui: { notify: (text: string) => notices.push(text) }, sessionManager: { getBranch: () => entries } };
	const emit = async (name: string, event: object) => handlers.get(name)?.(event, ctx);
	let calls = 0;
	const call = async (toolName: string, input: object): Promise<{ id: string; reason?: string }> => {
		const id = `call-${++calls}`;
		return { id, reason: (await emit("tool_call", { toolCallId: id, toolName, input }))?.reason };
	};
	/** What the agent is told beside `prompt`, the user's words or the relaunch that omp hands back as one. */
	const beside = async (prompt: string): Promise<string | undefined> => (await emit("before_agent_start", { reason: "prompt", prompt }))?.message?.content;
	return {
		listens: handlers.size > 0,
		notices,
		entries,
		/** What the extension left in the session file. */
		states: () => entries.filter(entry => entry.customType === "recheck-state").map(entry => entry.data),
		call,
		beside,
		/** Sends the user's `text`, and returns what the agent is told beside it. */
		say: async (text: string): Promise<string | undefined> => {
			const told = await beside(text);
			await emit("message_end", { message: { role: "user", content: text } });
			return told;
		},
		write: (path: string, content: string) => writeFileSync(join(cwd, path), content),
		/** Runs `command`, whose output and exit code the test chooses; returns why it was refused, or what was added to its result. */
		bash: async (command: string, { exit = 0, text = "", trace, job }: Ran = {}, during?: () => void): Promise<{ reason?: string; note?: string }> => {
			const { id, reason } = await call("bash", { command });
			if (reason) return { reason };
			during?.();
			const details = { ...(exit ? { exitCode: exit } : {}), trace, ...(job ? { async: { state: "running", jobId: job, type: "bash" } } : {}) };
			const answer = await emit("tool_result", { toolCallId: id, toolName: "bash", input: { command }, isError: exit !== 0, details, content: [{ type: "text", text }] });
			return { note: answer?.content?.at(-1)?.text };
		},
		/** Leaves the session waiting for its own background work, whose result opens the next turn. */
		awaits: () => emit("agent_end", { willContinue: true, awaitingAsyncWork: true }),
		settle: (job: string, status: string, text: string) => emit("message_end", { message: { role: "custom", customType: "async-result", content: text, details: { jobs: [{ jobId: job, type: "bash", status }] } } }),
		/**
		 * Ends the reply, and returns the relaunch it gets, if any, which must start its turn with nothing beside it. `meanwhile` runs once omp has
		 * the answer to `session_stop`, and before `agent_end`, which it does not wait for; `awaiting` says that the session's own background work
		 * goes on. omp sends no `session_stop` then, nor for an aborted reply.
		 */
		end: async (reply = "Done.", stopReason = "stop", { meanwhile, awaiting = false }: { meanwhile?: () => unknown; awaiting?: boolean } = {}): Promise<string | undefined> => {
			await emit("message_end", { message: { role: "assistant", content: [{ type: "text", text: reply }], stopReason } });
			const answer = stopReason === "aborted" || awaiting ? undefined : await emit("session_stop", {});
			await meanwhile?.();
			await emit("agent_end", { ...(answer || awaiting ? { willContinue: true } : {}), ...(awaiting ? { awaitingAsyncWork: true } : {}) });
			if (!answer) return undefined;
			expect(Object.keys(answer).sort()).toEqual(["additionalContext", "continue"]);
			expect(await beside(answer.additionalContext!)).toBeUndefined();
			return answer.additionalContext;
		},
	};
}

export const CHECK = "bun run check:price";
export const failure = (what: string) => ({ exit: 1, text: `AssertionError: ${what}\n[took 1.${what.length}s]` });
