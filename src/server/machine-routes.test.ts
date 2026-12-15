/** Settings › Machines' routes: only the desktop window reads or changes the list, a change is checked whole, no answer holds a key, and a machine's folders and workspaces go through this computer. */
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "bun";
import { MACHINE_DIRECTORIES_PATH, MACHINE_TOOLS, MACHINE_WORKSPACES_PATH, type MachineFacts, machineDirectoriesUrl, SYSTEM_FACTS_PATH } from "../shared/machines";
import { SOCKET_TOKEN_PREFIX } from "../shared/access";
import { DIRECTORIES_PATH } from "../shared/workspaces";
import { guardsFor } from "./http";
import { parseChange, machineRoutes } from "./machine-routes";
import { Machines } from "./machines";
import { PhoneAccess } from "./phone-access";

const TOKEN = "main-token";
const LOCAL = "127.0.0.1:4317";
const DNS = "mac.tailnet.ts.net";
const CODE = "c".repeat(43);
const DEVICE_TOKEN = "device-token-of-studio";
const MEDIA_KEY = "media-key-of-studio";
/** The server a handler is passed, which these routes never use. */
const server = { timeout: () => {} };

/** The routes over a list that already holds one machine, and a phone paired with this computer's own Phone access. */
function setup() {
	const dir = mkdtempSync(join(tmpdir(), "machine-routes-"));
	const file = join(dir, "machines.json");
	writeFileSync(file, JSON.stringify({ machines: [{ id: "studio", name: "Studio", url: "https://studio.tailnet.ts.net", token: DEVICE_TOKEN, mediaKey: MEDIA_KEY, addedAt: "2026-12-05T00:00:00.000Z" }] }), { mode: 0o600 });
	const phones = new PhoneAccess(join(dir, "phone-access.json"));
	phones.setEnabled(true, DNS);
	const phone = phones.exchange(phones.createCode().code, "Pixel", DNS)!;
	const route = machineRoutes(guardsFor(4317, TOKEN, phones), new Machines("build-a", () => {}, file, "Laptop"))["/api/machines"]!;
	const get = (host: string, token: string, origin: string) => route.GET!(new Request(`http://${host}/api/machines`, { headers: { host, origin, authorization: `Bearer ${token}` } }), server);
	const put = (body: unknown) =>
		route.PUT!(new Request(`http://${LOCAL}/api/machines`, { method: "PUT", headers: { host: LOCAL, origin: `http://${LOCAL}`, authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(body) }), server);
	return { get, put, phoneToken: phone.token };
}

test("a paired phone cannot read the list, and the desktop window reads it without any key", async () => {
	const { get, phoneToken } = setup();
	expect((await get(DNS, phoneToken, `https://${DNS}`)).status).toBe(403);
	const read = await get(LOCAL, TOKEN, `http://${LOCAL}`);
	expect(read.status).toBe(200);
	const text = await read.text();
	expect(JSON.parse(text)).toEqual([{ id: "studio", name: "Studio", url: "https://studio.tailnet.ts.net", state: { kind: "checking" }, facts: null, workspaces: [] }]);
	expect(text).not.toContain(DEVICE_TOKEN);
	expect(text).not.toContain(MEDIA_KEY);
});

test("rename and remove answer the list without any key, and a bad change is a 400", async () => {
	const { put } = setup();
	const renamed = await put({ op: "rename", id: "studio", name: "  Desk  " });
	const text = await renamed.text();
	expect(JSON.parse(text).map(({ name }: { name: string }) => name)).toEqual(["Desk"]);
	expect(text).not.toContain(DEVICE_TOKEN);
	expect(text).not.toContain(MEDIA_KEY);
	expect((await put({ op: "rename", id: "studio", name: "a/b" })).status).toBe(400);
	expect((await put({ op: "rename", id: "nope", name: "X" })).status).toBe(404);
	expect((await put({ op: "add", link: "https://studio.tailnet.ts.net/", name: "" })).status).toBe(400);
	expect(await (await put({ op: "remove", id: "studio" })).json()).toEqual([]);
});

const FACTS: MachineFacts = { os: "linux", ompVersion: "14.2.0", tools: MACHINE_TOOLS.map(tool => ({ tool, version: "1.0.0" })) };

/** A paired machine as far as these relays read it: its socket's greeting, its facts, its folder list, and its workspace writes. */
interface FakeMachine {
	url: string;
	server: Server<unknown>;
	/** What it answers at {@link DIRECTORIES_PATH}. */
	listing: unknown;
	/** The `?path=` each listing request asked for. */
	listed: (string | null)[];
	/** Each `PUT /api/workspaces` body it took. */
	workspaceBodies: unknown[];
}

const machinesStarted: Machines[] = [];
const fakeServers: Server<unknown>[] = [];
afterEach(() => {
	for (const machines of machinesStarted.splice(0)) machines.stop();
	for (const server of fakeServers.splice(0)) server.stop(true);
});

function fakeMachine(): FakeMachine {
	const machine: FakeMachine = { url: "", server: undefined as unknown as Server<unknown>, listing: { path: "/home/me", entries: [{ name: "code", path: "/home/me/code" }] }, listed: [], workspaceBodies: [] };
	machine.server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		async fetch(req, srv) {
			const url = new URL(req.url);
			const signedIn = req.headers.get("authorization") === `Bearer ${DEVICE_TOKEN}` && req.headers.get("origin") === url.origin;
			if (url.pathname === "/ws") {
				const offered = req.headers.get("sec-websocket-protocol") ?? "";
				if (!offered.includes(`${SOCKET_TOKEN_PREFIX}${DEVICE_TOKEN}`)) return new Response("no", { status: 401 });
				return srv.upgrade(req, { headers: { "sec-websocket-protocol": "omp-agents" }, data: undefined }) ? undefined : new Response("no", { status: 400 });
			}
			if (!signedIn) return Response.json({ error: "Not signed in" }, { status: 401 });
			if (url.pathname === SYSTEM_FACTS_PATH) return Response.json(FACTS);
			if (url.pathname === DIRECTORIES_PATH) {
				machine.listed.push(url.searchParams.get("path"));
				return Response.json(machine.listing);
			}
			if (url.pathname === "/api/workspaces" && req.method === "PUT") {
				machine.workspaceBodies.push(await req.json());
				return Response.json({});
			}
			return new Response("not found", { status: 404 });
		},
		websocket: {
			open(ws) {
				ws.send(JSON.stringify({ t: "build", id: "build-a" }));
			},
			message() {},
		},
	});
	machine.url = `http://127.0.0.1:${machine.server.port}`;
	fakeServers.push(machine.server);
	return machine;
}

/** Polls `holds`: the link connects on the real network stack. */
async function until(holds: () => boolean): Promise<void> {
	const end = Date.now() + 2_000;
	while (!holds()) {
		if (Date.now() > end) throw new Error("timed out");
		await Bun.sleep(5);
	}
}

/** The routes over a list holding machine `url`, its link started, and the desktop window's own requests to them. */
function relaysTo(url: string) {
	const dir = mkdtempSync(join(tmpdir(), "machine-relays-"));
	const file = join(dir, "machines.json");
	writeFileSync(file, JSON.stringify({ machines: [{ id: "studio", name: "Studio", url, token: DEVICE_TOKEN, mediaKey: MEDIA_KEY, addedAt: "2026-12-05T00:00:00.000Z" }] }), { mode: 0o600 });
	const machines = new Machines("build-a", () => {}, file, "Laptop", { firstMs: 20, maxMs: 80, waitMs: 1_000 });
	const routes = machineRoutes(guardsFor(4317, TOKEN), machines);
	const headers = { host: LOCAL, origin: `http://${LOCAL}`, authorization: `Bearer ${TOKEN}` };
	const get = (path: string) => routes[path.split("?")[0]!]!.GET!(new Request(`http://${LOCAL}${path}`, { headers }), server);
	const put = (path: string, body: unknown) => routes[path]!.PUT!(new Request(`http://${LOCAL}${path}`, { method: "PUT", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) }), server);
	return { machines, get, put };
}

test("a machine's folder list and a workspace added on it go through this computer to the online machine, and the list carries its facts", async () => {
	const fake = fakeMachine();
	const { machines, get, put } = relaysTo(fake.url);
	machines.start();
	machinesStarted.push(machines);
	await until(() => machines.list()[0]?.facts !== null);
	expect(machines.list()[0]?.facts).toEqual(FACTS);

	const listed = await get(machineDirectoriesUrl("studio", "~/code"));
	expect(listed.status).toBe(200);
	expect(await listed.json()).toEqual(fake.listing);
	expect(fake.listed).toEqual(["~/code"]);

	expect(await (await put(MACHINE_WORKSPACES_PATH, { machine: "studio", change: { op: "add", cwd: "~/code/new", create: true } })).json()).toEqual({});
	expect(await (await put(MACHINE_WORKSPACES_PATH, { machine: "studio", change: { op: "add", cwd: "/srv/app" } })).json()).toEqual({});
	expect(fake.workspaceBodies).toEqual([
		{ op: "add", cwd: "~/code/new", create: true },
		{ op: "add", cwd: "/srv/app", create: false },
	]);
	expect((await put(MACHINE_WORKSPACES_PATH, { machine: "studio", change: { op: "hide", cwd: "/srv/app" } })).status).toBe(400);
	expect((await put(MACHINE_WORKSPACES_PATH, { machine: "studio", change: { op: "add", cwd: "/srv/app", create: "yes" } })).status).toBe(400);
	expect(fake.workspaceBodies).toHaveLength(2);

	fake.listing = { path: "/home/me", entries: [{ name: "code" }] };
	const malformed = await get(machineDirectoriesUrl("studio", "~"));
	expect(malformed.status).toBe(502);
	expect((await malformed.json()).error).toBe("studio sent a list this dashboard cannot read");
});

test("a machine that is not online is refused its folder list and its workspaces", async () => {
	const fake = fakeMachine();
	const { get, put } = relaysTo(fake.url);
	const listed = await get(`${MACHINE_DIRECTORIES_PATH}?machine=studio&path=~`);
	expect(listed.status).toBe(503);
	expect((await listed.json()).error).toBe("Studio is offline");
	expect((await put(MACHINE_WORKSPACES_PATH, { machine: "studio", change: { op: "add", cwd: "/srv/app" } })).status).toBe(503);
	expect(fake.listed).toEqual([]);
	expect(fake.workspaceBodies).toEqual([]);
});

test("a change is checked whole: the link split, the name trimmed or taken from the DNS name, and one name rule", () => {
	const link = `https://studio.tailnet.ts.net/#pair=${CODE}`;
	expect(parseChange({ op: "add", link, name: " Studio Mac " })).toEqual({ op: "add", url: "https://studio.tailnet.ts.net", code: CODE, name: "Studio Mac" });
	expect(parseChange({ op: "add", link, name: "  " })).toEqual({ op: "add", url: "https://studio.tailnet.ts.net", code: CODE, name: "studio" });
	expect(parseChange({ op: "add", link: "studio.tailnet.ts.net", name: "" })).toStartWith("Paste the whole link");
	expect(parseChange({ op: "rename", id: "a", name: "x".repeat(60) })).toEqual({ op: "rename", id: "a", name: "x".repeat(60) });
	const badName = parseChange({ op: "rename", id: "a", name: "x".repeat(61) });
	expect(badName).toStartWith("A name has 1 to 60");
	expect(parseChange({ op: "rename", id: "a", name: " " })).toBe(badName);
	expect(parseChange({ op: "rename", id: "a", name: "<b>" })).toBe(badName);
	expect(parseChange({ op: "remove", id: "a" })).toEqual({ op: "remove", id: "a" });
	expect(parseChange({ op: "remove" })).toStartWith("Expected");
	expect(parseChange(null)).toStartWith("Expected");
});
