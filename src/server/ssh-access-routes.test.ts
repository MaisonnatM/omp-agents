/** Settings › SSH access's routes: only the desktop window reads or changes this computer's SSH server, a paired device may add its own key and nothing else, and the laptop adds its key on a paired machine through its device key. */
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "bun";
import { isObject } from "../json";
import { SOCKET_TOKEN_PREFIX } from "../shared/access";
import { MACHINE_SSH_PATH, SSH_ACCESS_DEVICE_KEY_PATH, SSH_ACCESS_INSTALL_PATH, SSH_ACCESS_KEYS_PATH, SSH_ACCESS_PATH } from "../shared/ssh-access";
import { guardsFor } from "./http";
import { Machines } from "./machines";
import { PhoneAccess } from "./phone-access";
import { listKeys, parsePublicKey, type SshHost, withKey, withoutKey } from "./ssh-access";
import { sshAccessRoutes } from "./ssh-access-routes";
import type { Tailscale } from "./tailscale";

const TOKEN = "main-token";
const LOCAL = "127.0.0.1:4317";
const DNS = "studio.tailnet.ts.net";
const PROTOCOL = 1;
const DEVICE_TOKEN = "d".repeat(43);
const KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFESgCs0hoxLbyBIK2DA2knDp1KsIhoLaITAMaODOCpy me@laptop";
const tailscale: Tailscale = { status: async () => ({ dnsName: DNS, reason: null }), serve: async () => ({ ok: true }), unserve: async () => {} };
const server = { timeout: () => {} } as never;

/** A host whose keys live in memory; `asksPermission` makes each key change wait until `grant` is called, as the permission prompt does. */
function fakeHost(asksPermission = false) {
	let keys = "";
	const pending: (() => void)[] = [];
	const adds: Promise<void>[] = [];
	const settle = (): Promise<void> => {
		if (!asksPermission) return Promise.resolve();
		const { promise, resolve } = Promise.withResolvers<void>();
		pending.push(resolve);
		return promise;
	};
	const host: SshHost = {
		user: "maxence",
		status: async () => ({ supported: true, installed: true, running: true, isAdmin: asksPermission }),
		install: async () => {},
		readKeys: async () => (asksPermission ? null : keys),
		asksPermission: async () => asksPermission,
		addKey: key => {
			const added = settle().then(() => {
				keys = withKey(keys, key);
			});
			adds.push(added);
			return added;
		},
		removeKey: async blob => {
			keys = withoutKey(keys, blob);
		},
	};
	return { host, keys: () => keys, grant: () => pending.splice(0).forEach(resolve => resolve()), added: () => Promise.all(adds) };
}

const servers: Server<unknown>[] = [];
const machinesList: Machines[] = [];
afterEach(() => {
	for (const machines of machinesList.splice(0)) machines.stop();
	for (const each of servers.splice(0)) each.stop(true);
});

/** The routes over `host`, with Phone access on and one paired device, and a machines list holding Studio at `url`. */
function setup(host: SshHost, url = "https://studio.tailnet.ts.net") {
	const dir = mkdtempSync(join(tmpdir(), "ssh-routes-"));
	const phones = new PhoneAccess(join(dir, "phone-access.json"));
	phones.setEnabled(true, DNS);
	const device = phones.exchange(phones.createCode().code, "Laptop", DNS)!;
	const file = join(dir, "machines.json");
	writeFileSync(file, JSON.stringify({ machines: [{ id: "studio", name: "Studio", url, token: DEVICE_TOKEN, mediaKey: "m", addedAt: "2026-12-05T00:00:00.000Z" }] }), { mode: 0o600 });
	const machines = new Machines(PROTOCOL, () => {}, file, "Laptop");
	machinesList.push(machines);
	const routes = sshAccessRoutes(guardsFor(4317, TOKEN, phones), { host, tailscale, ownKey: async () => parsePublicKey(KEY)! }, machines);
	const call = (path: string, method: "GET" | "PUT", who: "desktop" | "device", body?: unknown) => {
		const [hostName, origin, token] = who === "desktop" ? [LOCAL, `http://${LOCAL}`, TOKEN] : [DNS, `https://${DNS}`, device.token];
		const headers = { host: hostName, origin, authorization: `Bearer ${token}`, "content-type": "application/json" };
		return routes[path]![method]!(new Request(`http://${hostName}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), server);
	};
	return { call, machines };
}

test("a paired device can neither read nor change this computer's SSH access, and adds its own key only through its own route", async () => {
	const fake = fakeHost();
	const { call } = setup(fake.host);
	expect((await call(SSH_ACCESS_PATH, "GET", "device")).status).toBe(403);
	expect((await call(SSH_ACCESS_INSTALL_PATH, "PUT", "device", {})).status).toBe(403);
	expect((await call(SSH_ACCESS_KEYS_PATH, "PUT", "device", { op: "add", key: KEY })).status).toBe(403);
	expect((await call(MACHINE_SSH_PATH, "PUT", "device", { machine: "studio" })).status).toBe(403);
	expect(fake.keys()).toBe("");
	expect((await call(SSH_ACCESS_DEVICE_KEY_PATH, "PUT", "device", { key: "not a key" })).status).toBe(400);
	const added = await call(SSH_ACCESS_DEVICE_KEY_PATH, "PUT", "device", { key: KEY });
	expect(await added.json()).toEqual({ user: "maxence", running: true, asksPermission: false });
	expect(fake.keys()).toBe(`${KEY}\n`);
});

test("the desktop window reads the view, with the tailnet name to sign in at, and adds and removes keys by fingerprint", async () => {
	const { call } = setup(fakeHost().host);
	expect(await (await call(SSH_ACCESS_PATH, "GET", "desktop")).json()).toEqual({ supported: true, installed: true, running: true, isAdmin: false, user: "maxence", keys: [], asksPermission: false, hosts: [DNS] });
	expect((await call(SSH_ACCESS_KEYS_PATH, "PUT", "desktop", { op: "add", key: `${KEY}\nssh-rsa AAAA` })).status).toBe(400);
	const added = await (await call(SSH_ACCESS_KEYS_PATH, "PUT", "desktop", { op: "add", key: KEY })).json();
	expect(added.keys).toEqual(listKeys(KEY));
	expect((await call(SSH_ACCESS_KEYS_PATH, "PUT", "desktop", { op: "remove", fingerprint: "SHA256:nope" })).status).toBe(404);
	const removed = await (await call(SSH_ACCESS_KEYS_PATH, "PUT", "desktop", { op: "remove", fingerprint: added.keys[0].fingerprint })).json();
	expect(removed.keys).toEqual([]);
});

test("where a key change shows the permission prompt, a device's key is answered at once, says so, and lands once the prompt is accepted", async () => {
	const fake = fakeHost(true);
	const { call } = setup(fake.host);
	const answer = await call(SSH_ACCESS_DEVICE_KEY_PATH, "PUT", "device", { key: KEY });
	expect(await answer.json()).toEqual({ user: "maxence", running: true, asksPermission: true });
	expect(fake.keys()).toBe("");
	fake.grant();
	await fake.added();
	expect(fake.keys()).toBe(`${KEY}\n`);
});

/** A remote on this frame protocol that answers its device-key route with `answer` to the device key sent with its own origin, and records the key it got. */
function fakeRemote(answer: unknown) {
	const keys: string[] = [];
	const remote: Server<unknown> = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		async fetch(req, srv) {
			const url = new URL(req.url);
			if (url.pathname === SSH_ACCESS_DEVICE_KEY_PATH) {
				if (req.headers.get("authorization") !== `Bearer ${DEVICE_TOKEN}` || req.headers.get("origin") !== url.origin) return Response.json({ error: "Sign in again" }, { status: 401 });
				const body: unknown = await req.json();
				keys.push(isObject(body) && typeof body.key === "string" ? body.key : "");
				return Response.json(answer);
			}
			if (!(req.headers.get("sec-websocket-protocol") ?? "").includes(`${SOCKET_TOKEN_PREFIX}${DEVICE_TOKEN}`)) return new Response("no", { status: 401 });
			return srv.upgrade(req, { headers: { "sec-websocket-protocol": "omp-agents" }, data: undefined }) ? undefined : new Response("no", { status: 400 });
		},
		websocket: {
			open(ws) {
				ws.send(JSON.stringify({ t: "build", id: "any-build", protocol: PROTOCOL }));
				ws.send(JSON.stringify({ t: "roster", reset: true, hosts: [], removed: [], error: null }));
			},
			message() {},
		},
	});
	servers.push(remote);
	return { url: `http://127.0.0.1:${remote.port}`, keys };
}

/** Polls `holds`: the link's socket work runs on the real network stack, which fake timers do not drive. */
async function until(holds: () => boolean, ms = 2_000): Promise<void> {
	const end = Date.now() + ms;
	while (!holds()) {
		if (Date.now() > end) throw new Error("timed out");
		await Bun.sleep(5);
	}
}

test("Allow SSH sends this computer's key to the online machine and answers the command, refusing an offline machine and an answer it cannot read", async () => {
	const { call: offline } = setup(fakeHost().host);
	const refused = await offline(MACHINE_SSH_PATH, "PUT", "desktop", { machine: "studio" });
	expect(refused.status).toBe(503);
	expect((await offline(MACHINE_SSH_PATH, "PUT", "desktop", { machine: "gone" })).status).toBe(404);

	const remote = fakeRemote({ user: "maxence", running: true, asksPermission: true });
	const { call, machines } = setup(fakeHost().host, remote.url);
	machines.start();
	await until(() => machines.link("studio")?.refusal() === null);
	const allowed = await call(MACHINE_SSH_PATH, "PUT", "desktop", { machine: "studio" });
	expect(await allowed.json()).toEqual({ command: "ssh maxence@127.0.0.1", asksPermission: true, running: true });
	expect(remote.keys).toEqual([KEY]);

	const garbled = fakeRemote({ user: 5 });
	const second = setup(fakeHost().host, garbled.url);
	second.machines.start();
	await until(() => second.machines.link("studio")?.refusal() === null);
	expect((await second.call(MACHINE_SSH_PATH, "PUT", "desktop", { machine: "studio" })).status).toBe(502);
});
