/** The relay to a paired machine's sessions, against a fake remote: subscriptions and prompts go out bare, frames come back checked and prefixed, images load through this computer, and an offline machine refuses. */
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "bun";
import { MEDIA_KEY_PARAM, SOCKET_TOKEN_PREFIX } from "../shared/access";
import { MACHINE_MEDIA_PATH, machineMediaUrl, remoteId } from "../shared/machines";
import type { ClientMsg, ServerMsg } from "../shared/protocol";
import { type RosterHost, type View, newSessionRequest } from "../shared/sessions";
import { guardsFor } from "./http";
import { MachineRelay, remoteMessage, splitWatch } from "./machine-relay";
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
const VIEW: View = { sessionId: "one", agentId: null };
/** The conversations Studio runs, as its roster rows name them. */
const STUDIO_ROWS = ["one", "two"].map(sessionId => ({ instanceId: remoteId("studio", sessionId), sessionId, machine: { id: "studio", name: "Studio" } }) as RosterHost);
const machineOf = (sessionId: string): string | null => (STUDIO_ROWS.some(row => row.sessionId === sessionId) ? "studio" : null);
const EVIL = "https://evil.example/pixel.png";
/** A page socket the relay subscribes to topics. */
const pageSocket = (): Socket => ({ data: {}, subscribe: () => {}, unsubscribe: () => {} }) as unknown as Socket;

/** A terminal session's row as a remote of this build sends it, whose omp session id is `session-<instanceId>`. */
const row = (instanceId: string) => ({
	instanceId,
	pid: 1,
	sessionId: `session-${instanceId}`,
	sessionName: null,
	cwd: "/work",
	cwdDisplay: "/work",
	model: null,
	thinkingLevel: null,
	context: null,
	startedAt: 1,
	status: "idle",
	control: { phase: "live", readOnly: false },
	agents: [],
	requests: [],
	queue: { steering: [], followUp: [] },
	unread: null,
	lastTurn: null,
	turnWaits: false,
	activity: null,
	turnStartedAt: null,
	lastActivityAt: 0,
	scheduledCheck: null,
	machine: null,
	pullRequests: [],
	ship: null,
	land: null,
	issues: [],
	arenas: [],
	worktree: null,
	branch: null,
	workspace: null,
	gone: false,
	source: "terminal",
	participants: 1,
	relayConnected: true,
});

/**
 * A remote of build `build`: it records each frame, answers each acked one with `done`, lists each session it starts,
 * streams the views it is told to watch, and serves its images for the media key; `roster` makes it list `rows` alone.
 */
function fakeRemote(build = BUILD) {
	const received: Record<string, unknown>[] = [];
	const sockets: { send(data: string): void }[] = [];
	const roster = (...rows: object[]) => {
		for (const socket of sockets) socket.send(JSON.stringify({ t: "roster", reset: true, hosts: rows, removed: [], error: null }));
	};
	const server: Server<unknown> = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch(req, srv) {
			const url = new URL(req.url);
			if (url.pathname === "/api/image") {
				if (url.searchParams.get(MEDIA_KEY_PARAM) !== MEDIA_KEY) return new Response("no", { status: 401 });
				const hash = url.searchParams.get("hash");
				if (hash === "html") return new Response("<script>alert(1)</script>", { headers: { "content-type": "text/html" } });
				if (hash === "redirect") return Response.redirect(`${url.origin}${IMAGE}`, 302);
				// Never answers: the fetch must give up on its own.
				if (hash === "slow") return new Promise<Response>(() => {});
				return new Response(PIXELS, { headers: { "content-type": "image/png", "set-cookie": "secret=1" } });
			}
			if (!(req.headers.get("sec-websocket-protocol") ?? "").includes(`${SOCKET_TOKEN_PREFIX}${TOKEN}`)) return new Response("no", { status: 401 });
			return srv.upgrade(req, { headers: { "sec-websocket-protocol": "omp-agents" }, data: undefined }) ? undefined : new Response("no", { status: 400 });
		},
		websocket: {
			open(ws) {
				sockets.push(ws);
				ws.send(JSON.stringify({ t: "build", id: build }));
				ws.send(JSON.stringify({ t: "roster", reset: true, hosts: [], removed: [], error: null }));
				ws.send(JSON.stringify({ t: "workspaces", list: { added: [{ cwd: "/Users/studio/code/app", cwdDisplay: "~/code/app" }, { cwd: "/Users/studio/old", cwdDisplay: "~/old" }], hidden: [{ cwd: "/Users/studio/old", cwdDisplay: "~/old" }] } }));
			},
			message(ws, data) {
				const frame = JSON.parse(String(data)) as Record<string, unknown>;
				received.push(frame);
				if (frame.t === "watch" && Array.isArray(frame.views) && frame.views.length > 0) {
					const view = { sessionId: "one", agentId: null };
					// Bad frames first: each must be dropped, and the good one after them still arrive.
					ws.send(JSON.stringify({ t: "items", view: { sessionId: 5, agentId: null }, reset: true, items: [], removed: [] }));
					ws.send(JSON.stringify({ t: "items", view, reset: "yes", items: [], removed: [] }));
					ws.send(JSON.stringify({ t: "hello", token: TOKEN }));
					ws.send(JSON.stringify({ t: "items", view, reset: true, items: [{ id: "u1", kind: "user", text: "hi", images: [IMAGE, "data:image/png;base64,AA", EVIL] }], removed: [] }));
					ws.send(JSON.stringify({ t: "media", view, reset: true, media: [{ src: IMAGE }, { src: EVIL }], sources: [] }));
				}
				if (frame.t === "list-models") ws.send(JSON.stringify({ t: "models", instanceId: frame.instanceId, models: [], error: null }));
				if (frame.t === "start") {
					const answer = () => {
						ws.send(JSON.stringify({ t: "started", reqId: frame.reqId, result: { ok: true, instanceId: "new-1", sessionId: "new-1", workspace: frame.cwd ?? "/work", prompt: null } }));
						ws.send(JSON.stringify({ t: "done", ack: frame.ack }));
						roster(row("new-1"));
					};
					// A start in `~/slow` answers after the relay stopped waiting for it.
					if (frame.cwd === "~/slow") setTimeout(answer, 200);
					else answer();
					return;
				}
				if (typeof frame.ack === "number") ws.send(JSON.stringify({ t: "done", ack: frame.ack, error: frame.t === "end" && frame.instanceId === "one" ? "Cannot end it" : undefined }));
			},
		},
	});
	servers.push(server);
	return { url: `http://127.0.0.1:${server.port}`, received, roster, server };
}

const servers: Server<unknown>[] = [];
const machinesList: Machines[] = [];
afterEach(() => {
	for (const machines of machinesList.splice(0)) machines.stop();
	for (const server of servers.splice(0)) server.stop(true);
});

/** The relay over a list holding one machine, Studio, at `url`, with what it publishes and the pages' replies; `waitMs`, how long a request or media fetch waits on the machine. */
function setup(url: string, waitMs?: number) {
	const dir = mkdtempSync(join(tmpdir(), "machine-relay-"));
	const file = join(dir, "machines.json");
	writeFileSync(file, JSON.stringify({ machines: [{ id: "studio", name: "Studio", url, token: TOKEN, mediaKey: MEDIA_KEY, addedAt: "2026-12-05T00:00:00.000Z" }] }), { mode: 0o600 });
	const machines = new Machines(BUILD, () => {}, file, "Laptop", waitMs === undefined ? undefined : { firstMs: 1_000, maxMs: 60_000, waitMs });
	machinesList.push(machines);
	const published: { topic: string; msg: ServerMsg }[] = [];
	const links = { link: (id: string) => machines.link(id), links: () => machines.links(), listen: machines.listen.bind(machines), hosts: () => [...machines.hosts(), ...STUDIO_ROWS] };
	const relay = new MachineRelay(links, (topic, msg) => published.push({ topic, msg }));
	const replies: { sessionId: string; msg: ServerMsg }[] = [];
	const sent: ServerMsg[] = [];
	const peer = { socket: pageSocket(), send: (msg: ServerMsg) => sent.push(msg), reply: (sessionId: string, msg: ServerMsg) => replies.push({ sessionId, msg }) } as unknown as Peer;
	const media = machineRoutes(guardsFor(4317, LOCAL_TOKEN, new PhoneAccess(join(dir, "phone-access.json"))), machines)[MACHINE_MEDIA_PATH]!.GET!;
	const fetchMedia = (src: string) => media(new Request(`http://${LOCAL}${src}`, { headers: { host: LOCAL, authorization: `Bearer ${LOCAL_TOKEN}` } }), { timeout: () => {} } as never);
	machines.start();
	return { machines, relay, peer, published, replies, sent, fetchMedia };
}

/** Polls `holds`: the link's socket work runs on the real network stack, which fake timers do not drive. */
async function until(holds: () => boolean, ms = 2_000): Promise<void> {
	const end = Date.now() + ms;
	while (!holds()) {
		if (Date.now() > end) throw new Error("timed out");
		await Bun.sleep(5);
	}
}

const relayed = (msg: ClientMsg) => remoteMessage(msg, machineOf)!;

test("opening a remote view relays its subscription, and its frames come back checked, with the machine's images, and to its watchers only", async () => {
	const remote = fakeRemote();
	const { machines, relay, peer, published } = setup(remote.url);
	await until(() => machines.link("studio")?.refusal() === null);
	relay.watch(peer.socket, { t: "watch", views: [VIEW], trajectories: [], media: [VIEW] });
	await until(() => published.length >= 2);
	expect(remote.received.find(frame => frame.t === "watch")).toMatchObject({ views: [{ sessionId: "one", agentId: null }], media: [{ sessionId: "one" }] });
	expect(published.map(({ topic }) => topic)).toEqual([viewTopic(viewKey(VIEW)), mediaTopic(viewKey(VIEW))]);
	const [items, media] = published.map(({ msg }) => msg);
	expect(items).toMatchObject({ t: "items", view: VIEW, items: [{ images: [machineMediaUrl("studio", IMAGE), "data:image/png;base64,AA"] }] });
	expect(media).toMatchObject({ t: "media", view: VIEW, media: [{ src: machineMediaUrl("studio", IMAGE) }] });
	for (const { msg } of published) {
		expect(JSON.stringify(msg)).not.toContain(TOKEN);
		expect(JSON.stringify(msg)).not.toContain(MEDIA_KEY);
	}
});

test("a second page opening a view the machine already streams gets it again through a resync, and the machine keeps one watch of every page's views", async () => {
	const remote = fakeRemote();
	const { machines, relay } = setup(remote.url);
	await until(() => machines.link("studio")?.refusal() === null);
	const [first, second] = [pageSocket(), pageSocket()];
	const other: View = { sessionId: "two", agentId: null };
	relay.watch(first, { t: "watch", views: [VIEW], trajectories: [], media: [] });
	relay.watch(second, { t: "watch", views: [VIEW, other], trajectories: [], media: [] });
	await until(() => remote.received.some(frame => frame.t === "resync"));
	expect(remote.received.filter(frame => frame.t === "resync")).toMatchObject([{ view: { sessionId: "one", agentId: null } }]);
	relay.watch(first, { t: "watch", views: [], trajectories: [], media: [] });
	await until(() => remote.received.filter(frame => frame.t === "watch").length >= 3);
	expect(remote.received.filter(frame => frame.t === "watch").map(frame => frame.views)).toEqual([
		[{ sessionId: "one", agentId: null }],
		[{ sessionId: "one", agentId: null }, { sessionId: "two", agentId: null }],
		[{ sessionId: "one", agentId: null }, { sessionId: "two", agentId: null }],
	]);
});

test("splitWatch keeps this computer's views for Views and hands the machines' to the relay", () => {
	const local: View = { sessionId: "local-1", agentId: null };
	expect(splitWatch({ t: "watch", views: [VIEW, local], trajectories: [local], media: [VIEW] }, machineOf)).toEqual({
		local: { t: "watch", views: [local], trajectories: [local], media: [] },
		remote: { t: "watch", views: [VIEW], trajectories: [], media: [VIEW] },
	});
});

test("a prompt reaches the machine that runs the conversation, a reply goes to the page that asked, and the remote's error is the request's", async () => {
	const remote = fakeRemote();
	const { machines, relay, peer, replies } = setup(remote.url);
	await until(() => machines.link("studio")?.refusal() === null);
	await relay.send(peer, relayed({ t: "prompt", view: VIEW, text: "go", images: [], delivery: "steer" }));
	expect(remote.received.find(frame => frame.t === "prompt")).toMatchObject({ view: { sessionId: "one" }, text: "go" });
	const instanceId = remoteId("studio", "one");
	await relay.send(peer, relayed({ t: "list-models", instanceId }));
	expect(replies).toEqual([{ sessionId: "one", msg: { t: "models", instanceId, models: [], error: null } }]);
	await expect(relay.send(peer, relayed({ t: "end", instanceId }))).rejects.toThrow("Cannot end it");
	expect(remoteMessage({ t: "list-models", instanceId: "local-1" }, machineOf)).toBeNull();
	expect(remoteMessage({ t: "prompt", view: { sessionId: "asleep-here", agentId: null }, text: "go", images: [], delivery: "steer" }, machineOf)).toBeNull();
});

test("a start on a machine reaches it with the machine's own directory, and the page opens the new session under its prefixed id", async () => {
	const remote = fakeRemote();
	const { machines, relay, peer, sent } = setup(remote.url);
	await until(() => machines.link("studio")?.refusal() === null && machines.list()[0]!.workspaces.length > 0);
	expect(machines.list()[0]!.workspaces).toEqual([{ cwd: "/Users/studio/code/app", cwdDisplay: "~/code/app" }]);
	await relay.start(peer, { t: "start", reqId: 42, machine: "studio", ...newSessionRequest("~/code/app", "hi") }, "studio");
	const start = remote.received.find(frame => frame.t === "start");
	expect(start).toMatchObject({ kind: "new", cwd: "~/code/app", prompt: "hi", machine: null });
	expect(start?.reqId).not.toBe(42);
	expect(sent).toEqual([{ t: "started", reqId: 42, result: { ok: true, instanceId: remoteId("studio", "new-1"), sessionId: "new-1", workspace: "~/code/app", prompt: null } }]);
});

test("a start the machine answers after the wait fails with a warning, and its late session still reaches the page", async () => {
	const remote = fakeRemote();
	const { machines, relay, peer, sent } = setup(remote.url);
	await until(() => machines.link("studio")?.refusal() === null);
	await expect(relay.start(peer, { t: "start", reqId: 7, machine: "studio", ...newSessionRequest("~/slow", "hi") }, "studio", 150)).rejects.toThrow("before you try again");
	await until(() => sent.length > 0);
	expect(sent).toEqual([{ t: "started", reqId: 7, result: { ok: true, instanceId: remoteId("studio", "new-1"), sessionId: "new-1", workspace: "~/slow", prompt: null } }]);
});

test("a tool's start on a machine answers with the new session's prefixed id, and its omp session id once the machine lists it", async () => {
	const remote = fakeRemote();
	const { machines, relay } = setup(remote.url);
	await until(() => machines.link("studio")?.refusal() === null);
	const result = await relay.startOn("studio", newSessionRequest("C:\\code\\app", "Reply ok"));
	expect(result).toEqual({ ok: true, instanceId: remoteId("studio", "new-1"), sessionId: "new-1", workspace: "C:\\code\\app", prompt: null });
	expect(JSON.stringify(result)).not.toContain(TOKEN);
	expect(JSON.stringify(result)).not.toContain(MEDIA_KEY);
	expect(remote.received.find(frame => frame.t === "start")).toMatchObject({ kind: "new", cwd: "C:\\code\\app", machine: null });
	expect(await relay.sessionIdOf(remoteId("studio", "new-1"))).toBe("session-new-1");
});

test("a tool's message reaches a machine's running session bare, resumes there one the machine no longer runs, and leaves this computer's sessions alone", async () => {
	const remote = fakeRemote();
	const { machines, relay } = setup(remote.url);
	await until(() => machines.link("studio")?.refusal() === null);
	remote.roster(row("one"));
	await until(() => machines.hosts().length === 1);
	expect(await relay.promptOn("session-one", "go", "followUp")).toEqual({ sessionId: "session-one", machine: "Studio" });
	expect(remote.received.find(frame => frame.t === "prompt")).toMatchObject({ view: { sessionId: "session-one", agentId: null }, text: "go", delivery: "followUp" });
	remote.roster();
	await until(() => machines.hosts().length === 0);
	expect(await relay.promptOn("session-one", "again", "steer")).toEqual({ sessionId: "session-one", machine: "Studio" });
	expect(remote.received.find(frame => frame.t === "start")).toMatchObject({ kind: "resume", sessionId: "session-one", machine: null });
	expect(remote.received.filter(frame => frame.t === "prompt").at(-1)).toMatchObject({ view: { sessionId: "session-one" }, text: "again", delivery: "steer" });
	expect(await relay.promptOn("local-session", "hi", "followUp")).toBeNull();
});

test("a tool's end reaches the machine that runs the session, bare, and leaves this computer's sessions alone", async () => {
	const remote = fakeRemote();
	const { machines, relay } = setup(remote.url);
	await until(() => machines.link("studio")?.refusal() === null);
	remote.roster(row("two"));
	await until(() => machines.hosts().length === 1);
	expect(await relay.endOn("session-two")).toBe("Studio");
	expect(remote.received.find(frame => frame.t === "end")).toMatchObject({ instanceId: "two" });
	expect(await relay.endOn("local-session")).toBeNull();
	remote.server.stop(true);
	await until(() => machines.link("studio")?.refusal() !== null);
	await expect(relay.endOn(remoteId("studio", "two"))).rejects.toThrow("Studio is offline, so session session-two there cannot be ended now");
});

test("a machine that went offline or runs another build refuses a tool's start and message, saying so", async () => {
	const remote = fakeRemote();
	const { machines, relay } = setup(remote.url);
	await until(() => machines.link("studio")?.refusal() === null);
	remote.roster(row("one"));
	await until(() => machines.hosts().length === 1);
	remote.server.stop(true);
	await until(() => machines.link("studio")?.refusal() !== null);
	const refused = await relay.promptOn("session-one", "go", "followUp").catch((error: Error) => error.message);
	expect(refused).toBe("Studio is offline, so session session-one there cannot get the message");
	expect(refused).not.toContain(TOKEN);
	expect(refused).not.toContain(MEDIA_KEY);
	await expect(relay.startOn("studio", newSessionRequest("C:\\code\\app", "hi"))).rejects.toThrow("Studio is offline");
	const other = fakeRemote("build-b");
	const updated = setup(other.url);
	await until(() => updated.machines.link("studio")?.state.kind === "needs-update");
	await expect(updated.relay.startOn("studio", newSessionRequest("C:\\code\\app", "hi"))).rejects.toThrow("Studio runs another build of omp-agents");
	expect(other.received.some(frame => frame.t === "start")).toBe(false);
});

test("the media route fetches the machine's image through its link, without the key or the machine's headers", async () => {
	const remote = fakeRemote();
	const { machines, fetchMedia } = setup(remote.url);
	await until(() => machines.link("studio")?.refusal() === null);
	const answer = await fetchMedia(machineMediaUrl("studio", IMAGE));
	expect(answer.status).toBe(200);
	expect(await answer.text()).toBe(PIXELS);
	expect(answer.headers.get("set-cookie")).toBeNull();
	expect(answer.headers.get("x-content-type-options")).toBe("nosniff");
	expect((await fetchMedia(machineMediaUrl("studio", "/api/file?path=/etc/passwd"))).status).toBe(400);
});

test("the media route refuses a machine's answer that is not an image or a video, a redirect, and one that never comes", async () => {
	const remote = fakeRemote();
	const { machines, fetchMedia } = setup(remote.url, 200);
	await until(() => machines.link("studio")?.refusal() === null);
	for (const hash of ["html", "redirect", "slow"]) {
		const answer = await fetchMedia(machineMediaUrl("studio", `/api/image?hash=${hash}&type=image%2Fpng`));
		expect(answer.status).toBe(502);
		expect(await answer.text()).not.toContain(MEDIA_KEY);
	}
});

test("an offline machine refuses a prompt, a start, and its media at once, saying so", async () => {
	// Nothing listens on port 9: the link never greets.
	const { relay, peer, fetchMedia } = setup("http://127.0.0.1:9");
	await expect(relay.send(peer, relayed({ t: "prompt", view: VIEW, text: "go", images: [], delivery: "steer" }))).rejects.toThrow("Studio is offline");
	await expect(relay.start(peer, { t: "start", reqId: 1, machine: "studio", ...newSessionRequest("~/code/app", "hi") }, "studio")).rejects.toThrow("Studio is offline");
	const answer = await fetchMedia(machineMediaUrl("studio", IMAGE));
	expect(answer.status).toBe(503);
	const text = await answer.text();
	expect(text).toContain("Studio is offline");
	expect(text).not.toContain(TOKEN);
	expect(text).not.toContain(MEDIA_KEY);
});
