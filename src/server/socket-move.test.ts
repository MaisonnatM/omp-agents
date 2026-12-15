import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fromPartial } from "@total-typescript/shoehorn";
import type { ServerMsg } from "../shared/protocol";
import type { LiveView } from "../shared/sessions";
import { UntrustedProjectError } from "./project-trust-file";
import type { Peer } from "./request-ledger";
import { createClientHandler, type SocketEnv } from "./socket";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const view: LiveView = { kind: "live", instanceId: "inst-1", agentId: null };

/** A session in `cwd` beside directories `trusted` and `untrusted`, with what it was prompted and what the page was sent. */
function setup() {
	const cwd = mkdtempSync(join(tmpdir(), "omp-agents-move-"));
	dirs.push(cwd);
	const trusted = join(cwd, "trusted");
	const untrusted = join(cwd, "untrusted");
	mkdirSync(trusted);
	mkdirSync(untrusted);
	const prompts: string[] = [];
	const sent: ServerMsg[] = [];
	const session = { cwd, prompt: async (_agentId: string | null, text: string) => void prompts.push(text) };
	const ask = { root: untrusted, rootDisplay: untrusted, code: [{ kind: "land-config" as const, id: ".omp/land.json", name: ".omp/land.json", hash: "h", change: "new" as const }] };
	const run = createClientHandler(
		fromPartial<SocketEnv>({
			sessions: { get: (id: string) => (id === view.instanceId ? session : undefined) },
			admit: async (dir: string) => {
				if (dir === untrusted) throw new UntrustedProjectError(ask);
			},
		}),
	);
	const peer = fromPartial<Peer>({ send: (msg: ServerMsg) => void sent.push(msg), reply: (_id: string, msg: ServerMsg) => void sent.push(msg) });
	return { run: (msg: Parameters<typeof run>[1]) => run(peer, msg), trusted, untrusted, ask, prompts, sent };
}

describe("moving a session to another directory", () => {
	test("a move into untrusted project code sends no /move and answers with the trust it asks for", async () => {
		const { run, untrusted, ask, prompts, sent } = setup();
		await run({ t: "move", reqId: 3, view, path: untrusted });
		expect(prompts).toEqual([]);
		expect(sent).toEqual([{ t: "moved", reqId: 3, result: { ok: false, error: expect.stringContaining("not trusted yet"), trust: ask } }]);
	});

	test("a move into trusted code sends /move with the directory resolved against the session's", async () => {
		const { run, trusted, prompts, sent } = setup();
		await run({ t: "move", reqId: 4, view, path: "trusted" });
		expect(prompts).toEqual([`/move ${trusted}`]);
		expect(sent).toEqual([{ t: "moved", reqId: 4, result: { ok: true } }]);
	});

	test("a typed /cd into untrusted project code never reaches the session", async () => {
		const { run, untrusted, prompts } = setup();
		await expect(run({ t: "prompt", view, text: `/cd ${untrusted}`, images: [], delivery: "steer" })).rejects.toBeInstanceOf(UntrustedProjectError);
		expect(prompts).toEqual([]);
	});

	test("a subagent takes a /move as chat, unchecked", async () => {
		const { run, untrusted, prompts } = setup();
		await run({ t: "prompt", view: { ...view, agentId: "a1" }, text: `/move ${untrusted}`, images: [], delivery: "steer" });
		expect(prompts).toEqual([`/move ${untrusted}`]);
	});
});
