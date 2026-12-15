import { describe, expect, test, } from "bun:test";
import type { ClientMsg, ServerMsg } from "../shared/protocol";
import type { TrustAsk } from "../shared/project-trust";
import type { StartRequest, StartResult } from "../shared/sessions";
import { createClientHandler, type SocketEnv } from "./socket";
import { ProgramStatuses } from "./program-statuses";
import { refusedText, untrustedText } from "./project-trust-file";
import type { Peer } from "./request-ledger";

const ask: TrustAsk = { root: "/repo", rootDisplay: "/repo", code: [{ kind: "tool", id: ".omp/tools/t.ts", name: ".omp/tools/t.ts", hash: "h", change: "new" }] };

/** The frames one message's handler sent, run over an env of `start` and nothing else it reaches. */
async function send(start: (request: StartRequest) => Promise<StartResult>, msg: ClientMsg): Promise<ServerMsg[]> {
	const frames: ServerMsg[] = [];
	const peer = { send: (frame: ServerMsg) => frames.push(frame) } as unknown as Peer;
	const env = { start } as unknown as SocketEnv;
	await createClientHandler(env)(peer, msg);
	return frames;
}

describe("a start the page asked for", () => {
	test("reads its untrusted project refusal as a thing to trust here, not as advice to find a dashboard", async () => {
		const [frame] = await send(async () => ({ ok: false, error: untrustedText(ask), trust: ask }), { t: "start", reqId: 1, machine: null, kind: "resume", sessionId: "s1" });
		expect(frame).toEqual({ t: "started", reqId: 1, result: { ok: false, error: refusedText(ask), trust: ask } });
		expect(refusedText(ask)).not.toBe(untrustedText(ask));
	});

	test("keeps any other failure as the server wrote it", async () => {
		const [frame] = await send(async () => ({ ok: false, error: "Cannot resume: no file" }), { t: "start", reqId: 2, machine: null, kind: "resume", sessionId: "s1" });
		expect(frame).toEqual({ t: "started", reqId: 2, result: { ok: false, error: "Cannot resume: no file" } });
	});
});

describe("a prompt to a conversation", () => {
	test("wakes a conversation no omp runs and delivers the text to it", async () => {
		const reached: string[] = [];
		const prompts: unknown[][] = [];
		const env = {
			sessions: { bySessionId: () => undefined },
			reach: async (sessionId: string) => {
				reached.push(sessionId);
				return { prompt: async (...args: unknown[]) => void prompts.push(args) };
			},
		} as unknown as SocketEnv;
		await createClientHandler(env)({ send: () => {}, reply: () => {} } as unknown as Peer, { t: "prompt", view: { sessionId: "s1", agentId: null }, text: "hello", images: [], delivery: "steer" });
		expect(reached).toEqual(["s1"]);
		expect(prompts).toEqual([[null, "hello", [], "steer"]]);
	});

	test("tells the page why a conversation that does not wake took no message", async () => {
		const frames: ServerMsg[] = [];
		const env = { sessions: { bySessionId: () => undefined }, reach: async () => Promise.reject(new Error("Cannot resume the session: no file")) } as unknown as SocketEnv;
		const handled = createClientHandler(env)({ send: (frame: ServerMsg) => frames.push(frame), reply: (_sessionId: string, frame: ServerMsg) => frames.push(frame) } as unknown as Peer, { t: "prompt", view: { sessionId: "s1", agentId: null }, text: "hello", images: [], delivery: "steer" });
		await expect(handled).rejects.toThrow("no file");
		expect(frames).toMatchObject([{ t: "items", view: { sessionId: "s1", agentId: null }, items: [{ kind: "notice", level: "error", text: "Could not send the message: Cannot resume the session: no file" }] }]);
	});
});

test("Clear removes the program record the page names, and every page then gets the statuses without it", async () => {
	const pushed: string[] = [];
	const statuses = new ProgramStatuses(() => pushed.push("program-statuses"), () => 1);
	statuses.apply({ id: "ci/web", status: { state: "blocked" }, app: null });
	statuses.apply({ id: "deploy", status: { state: "done" }, app: null });
	const env = { clearProgramStatus: (id: string) => statuses.apply({ id, status: null, app: null }) } as unknown as SocketEnv;
	await createClientHandler(env)({ send: () => {} } as unknown as Peer, { t: "clear-program-status", id: "ci/web" });
	expect(statuses.list.map(record => record.id)).toEqual(["deploy"]);
	expect(pushed).toHaveLength(3);
});
