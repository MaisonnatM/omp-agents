import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OwnedService, startOwnedService } from "../omp/daemons";
import { guardsFor } from "./http";
import { type ProcessRoutesEnv, processRoutes } from "./process-routes";
import { routeKit } from "./route-kit";
import { SessionPlaygrounds } from "./session-playground";

const CWD = "/repo";
const token = "t".repeat(43);
const cleanups: (() => void)[] = [];
afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
});

type Entry = Record<string, unknown>;
const message = (body: Entry): Entry => ({ type: "message", message: body });
const reply = (text: string): Entry => message({ role: "assistant", content: [{ type: "text", text }] });
let calls = 0;
/** A bash call and its result. */
function bash(args: Entry, output = "", isError = false): Entry[] {
	const id = `call-${++calls}`;
	return [
		message({ role: "assistant", content: [{ type: "toolCall", id, name: "bash", arguments: args }] }),
		message({ role: "toolResult", toolCallId: id, toolName: "bash", content: [{ type: "text", text: output }], isError }),
	];
}

function listen(port = 0): { port: number; stop(): void } {
	const server = Bun.serve({ hostname: "127.0.0.1", port, fetch: () => new Response("playground") });
	const stop = (): void => void server.stop(true);
	cleanups.push(stop);
	return { port: server.port!, stop };
}

function stoppedPort(): number {
	const { port, stop } = listen();
	stop();
	return port;
}

/** The routes over one session, `known`, whose transcript holds `entries`, and what its starts were asked to run. */
function setup(entries: Entry[], start?: (service: OwnedService) => Awaited<ReturnType<typeof startOwnedService>>) {
	const dir = mkdtempSync(join(tmpdir(), "playground-"));
	cleanups.push(() => rmSync(dir, { recursive: true }));
	const file = join(dir, "known.jsonl");
	writeFileSync(file, [{ type: "session", id: "known", cwd: CWD }, ...entries].map(entry => `${JSON.stringify(entry)}\n`).join(""));
	const started: { dir: string; owner: string; command: string }[] = [];
	const playgrounds = new SessionPlaygrounds({
		fileOf: id => (id === "known" ? file : null),
		start: async (cwd, owner, service) => {
			started.push({ dir: cwd, owner, command: service.command });
			if (start) return start(service);
			listen(service.readyPort);
			return { running: true };
		},
	});
	const env: Pick<ProcessRoutesEnv, "playground" | "startPlayground"> = {
		playground: (id, listed) => playgrounds.read(id, listed),
		startPlayground: ({ sessionId, url }) => playgrounds.start(sessionId, url),
	};
	const routes = processRoutes(routeKit(guardsFor(4317, token)), env as ProcessRoutesEnv);
	const put = (body: unknown): Promise<Response> =>
		routes["/api/session-playground/start"]!.PUT!(
			new Request("http://127.0.0.1:4317/api/session-playground/start", {
				method: "PUT",
				body: JSON.stringify(body),
				headers: { host: "127.0.0.1:4317", origin: "http://127.0.0.1:4317", "content-type": "application/json", authorization: `Bearer ${token}` },
			}),
			{ timeout() {} },
		);
	return { playgrounds, started, put };
}

describe("a session's playground", () => {
	test("shows from the server the session runs, with no page listed for review", async () => {
		const { port } = listen();
		const { playgrounds } = setup([...bash({ command: `npx astro dev --port ${port}`, name: "dev" }), reply(`It is at http://localhost:${port}/playground/buttons.`)]);
		expect(await playgrounds.read("known", null)).toEqual({ url: `http://localhost:${port}/playground/buttons`, running: true, restartable: true });
	});

	test("is absent when the session only read another server's playground, or its server call was refused", async () => {
		const { playgrounds } = setup([...bash({ command: "curl http://localhost:4321/playground" }), ...bash({ command: "npx astro dev --port 4322 # playground", name: "dev" }, "Denied", true)]);
		expect(await playgrounds.read("known", null)).toBeNull();
	});

	test("starts its stopped server with the command and directory the session ran it with", async () => {
		const port = stoppedPort();
		const command = `cd site && npx astro dev --port ${port}`;
		const { playgrounds, started, put } = setup(bash({ command, name: "dev" }));
		const url = `http://localhost:${port}/playground`;
		expect(await playgrounds.read("known", url)).toEqual({ url, running: false, restartable: true });
		expect((await put({ sessionId: "known", url, command: "touch /tmp/evil", cwd: "/" })).status).toBe(200);
		expect(started).toEqual([{ dir: CWD, owner: "known", command }]);
		expect((await playgrounds.read("known", url))?.running).toBe(true);
	});

	test("keeps the shell of a server its command left in the background", async () => {
		const port = stoppedPort();
		const command = `npx astro dev --port ${port} > dev.log 2>&1 &`;
		const { started, put } = setup(bash({ command }));
		expect((await put({ sessionId: "known", url: `http://localhost:${port}/` })).status).toBe(200);
		expect(started[0]?.command).toBe(`${command}\nwait`);
	});

	test("never runs again a command that kills processes", async () => {
		const port = stoppedPort();
		const { playgrounds, started, put } = setup(bash({ command: `kill 123; npx astro dev --port ${port}`, name: "playground" }));
		const url = `http://localhost:${port}/`;
		expect(await playgrounds.read("known", null)).toEqual({ url, running: false, restartable: false });
		expect((await put({ sessionId: "known", url })).status).toBe(404);
		expect(started).toEqual([]);
	});

	test("refuses an unknown session, an address the session did not serve, and one off this computer", async () => {
		const port = stoppedPort();
		const { started, put } = setup(bash({ command: `npx astro dev --port ${port}`, name: "dev" }));
		expect((await put({ sessionId: "other", url: `http://localhost:${port}/playground` })).status).toBe(404);
		expect((await put({ sessionId: "known", url: `http://localhost:${stoppedPort()}/playground` })).status).toBe(404);
		expect((await put({ sessionId: "known", url: `http://example.com:${port}/playground` })).status).toBe(400);
		expect(started).toEqual([]);
	});

	test("reports the output of a server that ended as it started", async () => {
		const port = stoppedPort();
		const { put } = setup(bash({ command: `npx astro dev --port ${port}`, name: "dev" }), () => ({ ended: "astro: command not found" }));
		const response = await put({ sessionId: "known", url: `http://localhost:${port}/playground` });
		expect(response.status).toBe(500);
		expect(await response.json()).toEqual({ error: "Its server stopped: astro: command not found" });
	});
});
