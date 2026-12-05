/** The relay to a paired machine's sessions, against a fake remote: subscriptions and prompts go out bare, frames come back checked and prefixed, images load through this computer, and an offline machine refuses. */
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "bun";
import { MEDIA_KEY_PARAM, SOCKET_TOKEN_PREFIX } from "../shared/access";
import { MACHINE_MEDIA_PATH, machineMediaUrl, remoteId } from "../shared/machines";
import type { ClientMsg, ServerMsg } from "../shared/protocol";
import type { LiveView } from "../shared/sessions";
import { guardsFor } from "./http";
import { MachineRelay, remoteMessage } from "./machine-relay";
import { machineRoutes } from "./machine-routes";
import { Machines } from "./machines";
import { PhoneAccess } from "./phone-access";
import type { Peer } from "./request-ledger";
import { mediaTopic, type Socket, viewKey, viewTopic } from "./views";

const BUILD = "build-a";
const TOKEN = "t".repeat(43);
const MEDIA_KEY = "media-key-of-studio";
const LOCAL_TOKEN = "main-token";
const LOCAL = "127.0.0.1:4317";
const IMAGE = "/api/image?hash=abc&type=image%2Fpng";
const PIXELS = "png-bytes";
const VIEW: LiveView = { kind: "live", instanceId: remoteId("studio", "one"), agentId: null };

/** A remote of this build: it records each frame, answers each acked one with `done`, streams the views it is told to watch, and serves its images for the media key. */
function fakeRemote() {
	const received: Record<string, unknown>[] = [];
	const server: Server<unknown> = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch(req, srv) {
			const url = new URL(req.url);
			if (url.pathname === "/api/image") return url.searchParams.get(MEDIA_KEY_PARAM) === MEDIA_KEY ? new Response(PIXELS, { headers: { "content-type": "image/png", "set-cookie": "secret=1" } }) : new Response("no", { status: 401 });
			if (!(req.headers.get("sec-websocket-protocol") ?? "").includes(`${SOCKET_TOKEN_PREFIX}${TOKEN}`)) return new Response("no", { status: 401 });
			return srv.upgrade(req, { headers: { "sec-websocket-protocol": "omp-agents" }, data: undefined }) ? undefined : new Response("no", { status: 400 });
		},
		websocket: {
			open(ws) {
				ws.send(JSON.stringify({ t: "build", id: BUILD }));
				ws.send(JSON.stringify({ t: "roster", reset: true, hosts: [], removed: [], error: null }));
			},
			message(ws, data) {
				const frame = JSON.parse(String(data)) as Record<string, unknown>;
				received.push(frame);
				if (frame.t === "watch" && Array.isArray(frame.views) && frame.views.length > 0) {
					const view = { kind: "live", instanceId: "one", agentId: null };
					// Bad frames first: each must be dropped, and the good one after them still arrive.
					ws.send(JSON.stringify({ t: "items", view: { kind: "live", instanceId: 5, agentId: null }, reset: true, items: [], removed: [] }));
					ws.send(JSON.stringify({ t: "items", view, reset: "yes", items: [], removed: [] }));
					ws.send(JSON.stringify({ t: "hello", token: TOKEN }));
					ws.send(JSON.stringify({ t: "items", view, reset: true, items: [{ id: "u1", kind: "user", text: "hi", images: [IMAGE, "data:image/png;base64,AA"] }], removed: [] }));
					ws.send(JSON.stringify({ t: "media", view, reset: true, media: [{ src: IMAGE }], sources: [] }));
				}
				if (frame.t === "list-models") ws.send(JSON.stringify({ t: "models", instanceId: frame.instanceId, models: [], error: null }));
				if (typeof frame.ack === "number") ws.send(JSON.stringify({ t: "done", ack: frame.ack, error: frame.t === "end" ? "Cannot end it" : undefined }));
			},
		},
	});
	servers.push(server);
	return { url: `http://127.0.0.1:${server.port}`, received };
}

const servers: Server<unknown>[] = [];
const machinesList: Machines[] = [];
afterEach(() => {
	for (const machines of machinesList.splice(0)) machines.stop();
	for (const server of servers.splice(0)) server.stop(true);
});

/** The relay over a list holding one machine, Studio, at `url`, with what it publishes and the pages' replies. */
function setup(url: string) {
	const dir = mkdtempSync(join(tmpdir(), "machine-relay-"));
	const file = join(dir, "machines.json");
	writeFileSync(file, JSON.stringify({ machines: [{ id: "studio", name: "Studio", url, token: TOKEN, mediaKey: MEDIA_KEY, addedAt: "2026-12-05T00:00:00.000Z" }] }), { mode: 0o600 });
	const machines = new Machines(BUILD, () => {}, file, "Laptop");
	machinesList.push(machines);
	const published: { topic: string; msg: ServerMsg }[] = [];
	const relay = new MachineRelay(machines, (topic, msg) => published.push({ topic, msg }));
	const replies: { instanceId: string; msg: ServerMsg }[] = [];
	const peer = { socket: {} as Socket, send: () => {}, reply: (instanceId: string, msg: ServerMsg) => replies.push({ instanceId, msg }) } as unknown as Peer;
	const media = machineRoutes(guardsFor(4317, LOCAL_TOKEN, new PhoneAccess(join(dir, "phone-access.json"))), machines)[MACHINE_MEDIA_PATH]!.GET!;
	const fetchMedia = (src: string) => media(new Request(`http://${LOCAL}${src}`, { headers: { host: LOCAL, authorization: `Bearer ${LOCAL_TOKEN}` } }), { timeout: () => {} } as never);
	machines.start();
	return { machines, relay, peer, published, replies, fetchMedia };
}

/** Polls `holds`: the link's socket work runs on the real network stack, which fake timers do not drive. */
async function until(holds: () => boolean, ms = 2_000): Promise<void> {
	const end = Date.now() + ms;
	while (!holds()) {
		if (Date.now() > end) throw new Error("timed out");
		await Bun.sleep(5);
	}
}

const relayed = (msg: ClientMsg) => remoteMessage(msg)!;

test("opening a remote view relays its subscription bare, and its frames come back checked, prefixed, and to its watchers only", async () => {
	const remote = fakeRemote();
	const { machines, relay, peer, published } = setup(remote.url);
	await until(() => machines.link("studio")?.refusal() === null);
	relay.watch(peer.socket, { t: "watch", views: [VIEW, { kind: "live", instanceId: "local-1", agentId: null }], trajectories: [], media: [VIEW] });
	await until(() => published.length >= 2);
	expect(remote.received.find(frame => frame.t === "watch")).toMatchObject({ views: [{ kind: "live", instanceId: "one", agentId: null }], media: [{ instanceId: "one" }] });
	expect(published.map(({ topic }) => topic)).toEqual([viewTopic(viewKey(VIEW)), mediaTopic(viewKey(VIEW))]);
	const [items, media] = published.map(({ msg }) => msg);
	expect(items).toMatchObject({ t: "items", view: VIEW, items: [{ images: [machineMediaUrl("studio", IMAGE), "data:image/png;base64,AA"] }] });
	expect(media).toMatchObject({ t: "media", view: VIEW, media: [{ src: machineMediaUrl("studio", IMAGE) }] });
	for (const { msg } of published) {
		expect(JSON.stringify(msg)).not.toContain(TOKEN);
		expect(JSON.stringify(msg)).not.toContain(MEDIA_KEY);
	}
});

test("a prompt reaches the remote with the bare id, a reply goes to the page that asked, and the remote's error is the request's", async () => {
	const remote = fakeRemote();
	const { machines, relay, peer, replies } = setup(remote.url);
	await until(() => machines.link("studio")?.refusal() === null);
	await relay.send(peer, relayed({ t: "prompt", view: VIEW, text: "go", images: [], delivery: "steer" }));
	expect(remote.received.find(frame => frame.t === "prompt")).toMatchObject({ view: { instanceId: "one" }, text: "go" });
	await relay.send(peer, relayed({ t: "list-models", instanceId: VIEW.instanceId }));
	expect(replies).toEqual([{ instanceId: VIEW.instanceId, msg: { t: "models", instanceId: VIEW.instanceId, models: [], error: null } }]);
	await expect(relay.send(peer, relayed({ t: "end", instanceId: VIEW.instanceId }))).rejects.toThrow("Cannot end it");
	expect(remoteMessage({ t: "list-models", instanceId: "local-1" })).toBeNull();
});

test("the media route fetches the machine's image through its link, without the key or the machine's headers", async () => {
	const remote = fakeRemote();
	const { machines, fetchMedia } = setup(remote.url);
	await until(() => machines.link("studio")?.refusal() === null);
	const answer = await fetchMedia(machineMediaUrl("studio", IMAGE));
	expect(answer.status).toBe(200);
	expect(await answer.text()).toBe(PIXELS);
	expect(answer.headers.get("set-cookie")).toBeNull();
	expect((await fetchMedia(machineMediaUrl("studio", "/api/file?path=/etc/passwd"))).status).toBe(400);
});

test("an offline machine refuses a prompt and its media at once, saying so", async () => {
	// Nothing listens on port 9: the link never greets.
	const { relay, peer, fetchMedia } = setup("http://127.0.0.1:9");
	await expect(relay.send(peer, relayed({ t: "prompt", view: VIEW, text: "go", images: [], delivery: "steer" }))).rejects.toThrow("Studio is offline");
	const answer = await fetchMedia(machineMediaUrl("studio", IMAGE));
	expect(answer.status).toBe(503);
	const text = await answer.text();
	expect(text).toContain("Studio is offline");
	expect(text).not.toContain(TOKEN);
	expect(text).not.toContain(MEDIA_KEY);
});
