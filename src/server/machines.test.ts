/** Settings › Machines: the file keeps the keys private, pairing trades a remote's code for a device key, and a check reads the remote's frame protocol. */
import { afterEach, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "bun";
import { flushJsonFiles } from "../fs";
import { DEVICE_NAME, DEVICE_NAME_MAX, SOCKET_TOKEN_PREFIX, toDeviceName } from "../shared/access";
import { parsePairingLink } from "../shared/machines";
import { freeId, MachineError, Machines, thisDeviceName } from "./machines";

/** Polls `ready` until it holds: a link connects and drops on its own timers, so the test waits on the state they reach. */
async function until(ready: () => boolean): Promise<void> {
	for (let tries = 0; !ready(); tries++) {
		if (tries > 200) throw new Error("timed out");
		// A short sleep between polls; the link's own timers decide when the state changes.
		await Bun.sleep(10);
	}
}

const PROTOCOL = 1;
const CODE = "c".repeat(43);
const DEVICE_TOKEN = "t".repeat(43);

const tempFile = (): string => join(mkdtempSync(join(tmpdir(), "machines-")), "machines.json");

/** A remote server as far as pairing and the socket's first frame go, with Phone access on at its own address. */
interface FakeRemote {
	url: string;
	/** The pairing requests it took, as sent. */
	pairs: { origin: string | null; body: unknown }[];
	/** The Update dashboard requests it took, with the origin and key each came with. */
	updates: { origin: string | null; authorization: string | null }[];
	server: Server<unknown>;
}

const remotes: FakeRemote[] = [];
afterEach(() => {
	for (const remote of remotes.splice(0)) remote.server.stop(true);
});

function fakeRemote(protocol = PROTOCOL): FakeRemote {
	const pairs: FakeRemote["pairs"] = [];
	const updates: FakeRemote["updates"] = [];
	let used = false;
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		async fetch(req, srv) {
			const { pathname } = new URL(req.url);
			const origin = req.headers.get("origin");
			if (pathname === "/api/phone-access/pair") {
				const body = (await req.json()) as { code: string; name: string };
				pairs.push({ origin, body });
				if (origin !== `http://${req.headers.get("host")}`) return Response.json({ error: "forbidden origin" }, { status: 403 });
				if (body.code !== CODE || used) return Response.json({ error: "That pairing code does not work." }, { status: 401 });
				used = true;
				return Response.json({ token: DEVICE_TOKEN, mediaKey: "media-key" });
			}
			if (pathname === "/api/dashboard/update" && req.method === "PUT") {
				updates.push({ origin, authorization: req.headers.get("authorization") });
				return Response.json({ kind: "restarting", from: "a".repeat(40), to: "b".repeat(40), installed: false });
			}
			if (pathname === "/ws") {
				const offered = req.headers.get("sec-websocket-protocol") ?? "";
				if (!offered.includes(`${SOCKET_TOKEN_PREFIX}${DEVICE_TOKEN}`) || origin !== `http://${req.headers.get("host")}`) return new Response("no", { status: 401 });
				return srv.upgrade(req, { headers: { "sec-websocket-protocol": "omp-agents" } }) ? undefined : new Response("no", { status: 400 });
			}
			return new Response("not found", { status: 404 });
		},
		websocket: {
			open(ws) {
				ws.send(JSON.stringify({ t: "build", id: "any-build", protocol }));
			},
			message() {},
		},
	});
	const remote = { url: `http://127.0.0.1:${server.port}`, pairs, updates, server };
	remotes.push(remote);
	return remote;
}

/** An address nothing listens on: a server started and stopped. */
function deadUrl(): string {
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
	const url = `http://127.0.0.1:${server.port}`;
	server.stop(true);
	return url;
}

test("a pairing link gives the https address and the code, and anything else is refused", () => {
	expect(parsePairingLink(` https://mac.tail.ts.net/#pair=${CODE} `)).toEqual({ url: "https://mac.tail.ts.net", code: CODE });
	expect(parsePairingLink(`http://mac.tail.ts.net/#pair=${CODE}`)).toBeNull();
	expect(parsePairingLink("https://mac.tail.ts.net/")).toBeNull();
	expect(parsePairingLink("mac.tail.ts.net")).toBeNull();
});

test("pairing posts the code as the remote's own origin under this computer's name, keeps the device key at 0600, and the page never sees it", async () => {
	const remote = fakeRemote();
	const file = tempFile();
	const machines = new Machines(PROTOCOL, () => {}, file, "Laptop");
	const list = await machines.add(remote.url, CODE, "Studio Mac");
	expect(remote.pairs).toEqual([{ origin: remote.url, body: { code: CODE, name: "Laptop" } }]);
	expect(list).toEqual([{ id: "studio-mac", name: "Studio Mac", url: remote.url, state: { kind: "online" }, workspaces: [] }]);
	expect(JSON.stringify(list)).not.toContain(DEVICE_TOKEN);
	expect(JSON.stringify(list)).not.toContain("media-key");

	flushJsonFiles();
	if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
	const again = new Machines(PROTOCOL, () => {}, file, "Laptop");
	expect(again.list()).toEqual([{ id: "studio-mac", name: "Studio Mac", url: remote.url, state: { kind: "checking" }, workspaces: [] }]);
	again.start();
	await until(() => again.list()[0]?.state.kind === "online");
	again.stop();
});

test("rename and remove change the file, and an unknown id is refused", async () => {
	const remote = fakeRemote();
	const file = tempFile();
	const machines = new Machines(PROTOCOL, () => {}, file, "Laptop");
	await machines.add(remote.url, CODE, "Studio");
	expect(machines.rename("studio", "Desk").map(({ name }) => name)).toEqual(["Desk"]);
	flushJsonFiles();
	expect(new Machines(PROTOCOL, () => {}, file).list().map(({ id, name }) => ({ id, name }))).toEqual([{ id: "studio", name: "Desk" }]);
	expect(() => machines.rename("nope", "X")).toThrow(MachineError);
	expect(machines.remove("studio")).toEqual([]);
	flushJsonFiles();
	expect(new Machines(PROTOCOL, () => {}, file).list()).toEqual([]);
	expect(() => machines.remove("studio")).toThrow(MachineError);
});

// Windows has no mode bits to read it from.
test.skipIf(process.platform === "win32")("a file other accounts can read is not trusted", async () => {
	const file = tempFile();
	writeFileSync(file, JSON.stringify({ machines: [{ id: "a", name: "A", url: "https://a.ts.net", token: "x", mediaKey: "y", addedAt: "2026-12-05T00:00:00.000Z" }] }));
	chmodSync(file, 0o644);
	expect(new Machines(PROTOCOL, () => {}, file).list()).toEqual([]);
	chmodSync(file, 0o600);
	expect(new Machines(PROTOCOL, () => {}, file).list().map(({ id }) => id)).toEqual(["a"]);
});

test("a used or wrong code is refused and nothing is kept", async () => {
	const remote = fakeRemote();
	const machines = new Machines(PROTOCOL, () => {}, tempFile(), "Laptop");
	const refused = await machines.add(remote.url, "w".repeat(43), "Studio").catch((err: unknown) => err);
	expect(refused).toBeInstanceOf(MachineError);
	expect((refused as MachineError).status).toBe(400);
	expect((refused as MachineError).message).toContain("pairing link does not work");
	expect(machines.list()).toEqual([]);
});

test("an unreachable machine fails to pair with why", async () => {
	const machines = new Machines(PROTOCOL, () => {}, tempFile(), "Laptop");
	const refused = await machines.add(deadUrl(), CODE, "Gone").catch((err: unknown) => err);
	expect(refused).toBeInstanceOf(MachineError);
	expect((refused as MachineError).status).toBe(502);
	expect((refused as MachineError).message).toStartWith("Cannot reach 127.0.0.1:");
	expect(machines.list()).toEqual([]);
});

test("a machine on another frame protocol pairs but shows Needs update", async () => {
	const remote = fakeRemote(2);
	const machines = new Machines(PROTOCOL, () => {}, tempFile(), "Laptop");
	expect((await machines.add(remote.url, CODE, "Old"))[0]?.state).toEqual({ kind: "needs-update" });
});

test("a machine on another frame protocol updates from here with its device key and its own origin, and an offline one is refused", async () => {
	const remote = fakeRemote(2);
	const machines = new Machines(PROTOCOL, () => {}, tempFile(), "Laptop");
	const [old] = await machines.add(remote.url, CODE, "Old");
	expect(await machines.update(old?.id ?? "")).toEqual({ kind: "restarting", from: "a".repeat(40), to: "b".repeat(40), installed: false });
	expect(remote.updates).toEqual([{ origin: remote.url, authorization: `Bearer ${DEVICE_TOKEN}` }]);
	remote.server.stop(true);
	machines.stop();

	const gone = fakeRemote();
	const offline = new Machines(PROTOCOL, () => {}, tempFile(), "Laptop");
	offline.start();
	const [studio] = await offline.add(gone.url, CODE, "Studio");
	gone.server.stop(true);
	await until(() => offline.list()[0]?.state.kind === "offline");
	await expect(offline.update(studio?.id ?? "")).rejects.toThrow(new MachineError(503, "Studio is offline"));
	offline.stop();
});

test("a started machine goes offline with when it was last seen once it stops answering, and the roster hears of it", async () => {
	const remote = fakeRemote();
	let changes = 0;
	const machines = new Machines(PROTOCOL, () => changes++, tempFile(), "Laptop");
	machines.start();
	await machines.add(remote.url, CODE, "Studio");
	expect(machines.list()[0]?.state).toEqual({ kind: "online" });
	remote.server.stop(true);
	await until(() => machines.list()[0]?.state.kind === "offline");
	const state = machines.list()[0]?.state;
	expect(state?.kind === "offline" && state.lastSeenAt !== null && Date.now() - Date.parse(state.lastSeenAt) < 60_000).toBe(true);
	expect(changes).toBeGreaterThan(0);
	machines.stop();
});

test("an id is a slug of the name, numbered past one taken, and a name of no letters gets a stand-in", () => {
	expect(freeId("Studio Mac", new Set())).toBe("studio-mac");
	expect(freeId("Studio Mac", new Set(["studio-mac", "studio-mac-2"]))).toBe("studio-mac-3");
	expect(freeId("~~~", new Set())).toBe("machine");
});

test("this computer's name is its host name in the characters a pairing accepts", () => {
	expect(toDeviceName("Max's MacBook (2)/x")).toBe("Max's MacBook 2x");
	expect(toDeviceName("a".repeat(80))).toHaveLength(DEVICE_NAME_MAX);
	expect(DEVICE_NAME.test(thisDeviceName())).toBe(true);
});
