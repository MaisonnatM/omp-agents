import { afterEach, expect, test } from "bun:test";
import type { DevServerRequest } from "../shared/processes";
import { guardsFor } from "./http";
import { type ProcessRoutesEnv, processRoutes } from "./process-routes";
import { routeKit } from "./route-kit";

const token = "t".repeat(43);
const origin = "http://127.0.0.1:4317";
const headers = { host: "127.0.0.1:4317", origin, "content-type": "application/json", authorization: `Bearer ${token}` };
const started: DevServerRequest[] = [];
const env: Pick<ProcessRoutesEnv, "startServer"> = {
	startServer: async request => {
		started.push(request);
		return { fallback: "no package.json" };
	},
};
const routes = processRoutes(routeKit(guardsFor(4317, token)), env as ProcessRoutesEnv);
const cleanups: (() => void)[] = [];
afterEach(() => {
	started.length = 0;
	for (const cleanup of cleanups.splice(0)) cleanup();
});

function listen(hostname = "127.0.0.1"): { port: number; stop(): void; requests(): number } {
	let requests = 0;
	const server = Bun.serve({
		hostname,
		port: 0,
		fetch: () => {
			requests++;
			return new Response("broken", { status: 500 });
		},
	});
	const stop = (): void => void server.stop(true);
	cleanups.push(stop);
	return { port: server.port!, stop, requests: () => requests };
}

const check = async (url: string, sent: Record<string, string> = headers): Promise<Response> =>
	routes["/api/local-page"]!.GET!(new Request(`${origin}/api/local-page?${new URLSearchParams({ url })}`, { headers: sent }), { timeout() {} });

test("a page on this computer answers while its server listens, even on IPv6 alone or with an error page, and no longer once it stops", async () => {
	const server = listen();
	expect(await (await check(`http://localhost:${server.port}/a?b=1`)).json()).toEqual({ answers: true });
	expect(server.requests()).toBe(0);
	server.stop();
	expect(await (await check(`http://localhost:${server.port}/a`)).json()).toEqual({ answers: false });
	const six = listen("::1");
	expect(await (await check(`http://localhost:${six.port}/`)).json()).toEqual({ answers: true });
	expect(await (await check(`http://[::1]:${six.port}/`)).json()).toEqual({ answers: true });
});

test("the check refuses any address off this computer, and a request without the token", async () => {
	for (const url of ["http://example.com/", "http://192.168.1.10:3000/", "http://localhost.example.com/", "http://localhost@example.com/", "file:///etc/passwd", "localhost"]) {
		expect((await check(url)).status).toBe(400);
	}
	const { authorization: _, ...unsigned } = headers;
	expect((await check("http://localhost:3000/", unsigned)).status).toBe(401);
});

test("a dev server starts on the port asked for, and a port that cannot exist is refused", async () => {
	const put = async (body: unknown): Promise<number> =>
		(await routes["/api/session-processes/start-server"]!.PUT!(new Request(`${origin}/api/session-processes/start-server`, { method: "PUT", body: JSON.stringify(body), headers }), { timeout() {} })).status;
	expect(await put({ instanceId: "i1", port: 4321 })).toBe(200);
	expect(await put({ instanceId: "i1" })).toBe(200);
	for (const port of [0, 65_536, 1.5, "4321"]) expect(await put({ instanceId: "i1", port })).toBe(400);
	expect(started).toEqual([{ instanceId: "i1", port: 4321 }, { instanceId: "i1" }]);
});
