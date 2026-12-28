/** The relay to a paired machine's sessions, against a fake remote: subscriptions and prompts go out bare, frames come back checked and prefixed, images load through this computer, and an offline machine refuses. */
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fromPartial } from "@total-typescript/shoehorn";
import type { Server } from "bun";
import { MEDIA_KEY_PARAM, SOCKET_TOKEN_PREFIX } from "../shared/access";
import { MACHINE_MEDIA_PATH, MACHINE_PROJECTS_PATH, machineMediaUrl, machineProjectsUrl, remoteId } from "../shared/machines";
import { applyProjectChange, type ProjectChange, type ProjectList } from "../shared/projects";
import type { ClientMsg, ServerMsg } from "../shared/protocol";
import { type LiveView, newSessionRequest, type RosterHost } from "../shared/sessions";
import { until } from "../test-limit";
import { guardsFor } from "./http";
import { MachineRelay, remoteMessage, splitWatch } from "./machine-relay";
import { machineRoutes } from "./machine-routes";
import { Machines } from "./machines";
import { PhoneAccess } from "./phone-access";
import type { Peer } from "./request-ledger";
import { mediaTopic, type Socket, viewKey, viewTopic } from "./views";

const PROTOCOL = 1;
const TOKEN = "t".repeat(43);
const MEDIA_KEY = "media-key-of-studio";
const LOCAL_TOKEN = "main-token";
const LOCAL = "127.0.0.1:4317";
const IMAGE = "/api/image?hash=abc&type=image%2Fpng";
const PIXELS = "png-bytes";
const VIEW: LiveView = { kind: "live", instanceId: remoteId("studio", "one"), agentId: null };
const EVIL = "https://evil.example/pixel.png";
const PROJECTS: ProjectList = {
	projects: [{ id: "p1", name: "Ship it", goal: "Land the release", steps: [{ id: "s1", text: "Write the notes", done: true }, { id: "s2", text: "Tag it", done: false }], decisions: [], log: [], sessionIds: ["omp-1"], createdAt: "2026-12-01T00:00:00.000Z" }],
};
/** A page socket the relay subscribes to topics. */
const pageSocket = (): Socket => ({ data: {}, subscribe: () => {}, unsubscribe: () => {} }) as unknown as Socket;

/**
 * A remote on this frame protocol: it records each frame, answers each acked one with `done`, streams the views it is told to
 * watch, serves its images for the media key, and its `served.projects` to the device key sent with its own origin.
 */
function fakeRemote() {
	const received: Record<string, unknown>[] = [];
	const served: { projects: unknown } = { projects: PROJECTS };
	const server: Server<unknown> = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch(req, srv) {
			const url = new URL(req.url);
			if (url.pathname === "/api/projects") {
				const signedIn = req.headers.get("authorization") === `Bearer ${TOKEN}` && req.headers.get("origin") === url.origin;
				return signedIn ? Response.json(served.projects) : Response.json({ error: "Sign in again" }, { status: 401 });
			}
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
				ws.send(JSON.stringify({ t: "build", id: "any-build", protocol: PROTOCOL }));
				ws.send(JSON.stringify({ t: "roster", reset: true, hosts: [], removed: [], error: null }));
				ws.send(JSON.stringify({ t: "workspaces", list: { added: [{ cwd: "/Users/studio/code/app", cwdDisplay: "~/code/app" }, { cwd: "/Users/studio/old", cwdDisplay: "~/old" }], hidden: [{ cwd: "/Users/studio/old", cwdDisplay: "~/old" }] } }));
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
					ws.send(JSON.stringify({ t: "items", view, reset: true, items: [{ id: "u1", kind: "user", text: "hi", images: [IMAGE, "data:image/png;base64,AA", EVIL] }], removed: [] }));
					ws.send(JSON.stringify({ t: "media", view, reset: true, media: [{ src: IMAGE }, { src: EVIL }], sources: [] }));
				}
				if (frame.t === "list-models") ws.send(JSON.stringify({ t: "models", instanceId: frame.instanceId, models: [], error: null }));
				if (frame.t === "start") {
					const answer = () => {
						ws.send(JSON.stringify({ t: "started", reqId: frame.reqId, result: { ok: true, instanceId: "new-1", workspace: frame.cwd, prompt: null } }));
						ws.send(JSON.stringify({ t: "done", ack: frame.ack }));
					};
					// A start in `~/slow` answers after the relay stopped waiting for it.
					if (frame.cwd === "~/slow") setTimeout(answer, 200);
					else answer();
					return;
				}
				if (frame.t === "module-change") {
					const changed = applyProjectChange(PROJECTS, frame.change as ProjectChange);
					ws.send(JSON.stringify({ t: "done", ack: frame.ack, ...("error" in changed ? { error: changed.error } : {}) }));
					return;
				}
				if (typeof frame.ack === "number") ws.send(JSON.stringify({ t: "done", ack: frame.ack, error: frame.t === "end" ? "Cannot end it" : undefined }));
			},
		},
	});
	servers.push(server);
	return { url: `http://127.0.0.1:${server.port}`, received, served };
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
	const machines = new Machines(PROTOCOL, () => {}, file, "Laptop", waitMs === undefined ? undefined : { firstMs: 1_000, maxMs: 60_000, waitMs });
	machinesList.push(machines);
	const published: { topic: string; msg: ServerMsg }[] = [];
	const relay = new MachineRelay(machines, (topic, msg) => published.push({ topic, msg }));
	const replies: { instanceId: string; msg: ServerMsg }[] = [];
	const sent: ServerMsg[] = [];
	const peer = { socket: pageSocket(), send: (msg: ServerMsg) => sent.push(msg), reply: (instanceId: string, msg: ServerMsg) => replies.push({ instanceId, msg }) } as unknown as Peer;
	const routes = machineRoutes(guardsFor(4317, LOCAL_TOKEN, new PhoneAccess(join(dir, "phone-access.json"))), machines);
	const fetchFrom = (path: string) => (src: string) => routes[path]!.GET!(new Request(`http://${LOCAL}${src}`, { headers: { host: LOCAL, authorization: `Bearer ${LOCAL_TOKEN}` } }), { timeout: () => {} } as never);
	machines.start();
	const changeProjects = (body: unknown, token = LOCAL_TOKEN) =>
		routes[MACHINE_PROJECTS_PATH]!.PUT!(new Request(`http://${LOCAL}${MACHINE_PROJECTS_PATH}`, { method: "PUT", headers: { host: LOCAL, origin: `http://${LOCAL}`, authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) }), { timeout: () => {} } as never);
	return { machines, relay, peer, published, replies, sent, fetchMedia: fetchFrom(MACHINE_MEDIA_PATH), fetchProjects: fetchFrom(MACHINE_PROJECTS_PATH), changeProjects };
}

const relayed = (msg: ClientMsg) => remoteMessage(msg)!;

test("opening a remote view relays its subscription bare, and its frames come back checked, prefixed, and to its watchers only", async () => {
	const remote = fakeRemote();
	const { machines, relay, peer, published } = setup(remote.url);
	await until(() => machines.link("studio")?.refusal() === null);
	relay.watch(peer.socket, { t: "watch", views: [VIEW], trajectories: [], media: [VIEW] });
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

test("a second page opening a view the machine already streams gets it again through a resync, and the machine keeps one watch of every page's views", async () => {
	const remote = fakeRemote();
	const { machines, relay } = setup(remote.url);
	await until(() => machines.link("studio")?.refusal() === null);
	const [first, second] = [pageSocket(), pageSocket()];
	const other: LiveView = { kind: "live", instanceId: remoteId("studio", "two"), agentId: null };
	relay.watch(first, { t: "watch", views: [VIEW], trajectories: [], media: [] });
	relay.watch(second, { t: "watch", views: [VIEW, other], trajectories: [], media: [] });
	await until(() => remote.received.some(frame => frame.t === "resync"));
	expect(remote.received.filter(frame => frame.t === "resync")).toMatchObject([{ view: { kind: "live", instanceId: "one", agentId: null } }]);
	relay.watch(first, { t: "watch", views: [], trajectories: [], media: [] });
	await until(() => remote.received.filter(frame => frame.t === "watch").length >= 3);
	expect(remote.received.filter(frame => frame.t === "watch").map(frame => frame.views)).toEqual([
		[{ kind: "live", instanceId: "one", agentId: null }],
		[{ kind: "live", instanceId: "one", agentId: null }, { kind: "live", instanceId: "two", agentId: null }],
		[{ kind: "live", instanceId: "one", agentId: null }, { kind: "live", instanceId: "two", agentId: null }],
	]);
});

test("splitWatch keeps this computer's views for Views and hands the machines' to the relay", () => {
	const local: LiveView = { kind: "live", instanceId: "local-1", agentId: null };
	expect(splitWatch({ t: "watch", views: [VIEW, local], trajectories: [local], media: [VIEW] })).toEqual({
		local: { t: "watch", views: [local], trajectories: [local], media: [] },
		remote: { t: "watch", views: [VIEW], trajectories: [], media: [VIEW] },
	});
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

test("a start on a machine reaches it with the machine's own directory, and the page opens the new session under its prefixed id", async () => {
	const remote = fakeRemote();
	const { machines, relay, peer, sent } = setup(remote.url);
	await until(() => machines.link("studio")?.refusal() === null && machines.list()[0]!.workspaces.length > 0);
	expect(machines.list()[0]!.workspaces).toEqual([{ cwd: "/Users/studio/code/app", cwdDisplay: "~/code/app" }]);
	await relay.start(peer, { t: "start", reqId: 42, machine: "studio", ...newSessionRequest("~/code/app", "hi") }, "studio");
	const start = remote.received.find(frame => frame.t === "start");
	expect(start).toMatchObject({ kind: "new", cwd: "~/code/app", prompt: "hi", machine: null });
	expect(start?.reqId).not.toBe(42);
	expect(sent).toEqual([{ t: "started", reqId: 42, result: { ok: true, instanceId: remoteId("studio", "new-1"), workspace: "~/code/app", prompt: null } }]);
});

test("a start the machine answers after the wait fails with a warning, and its late session still reaches the page", async () => {
	const remote = fakeRemote();
	const { machines, relay, peer, sent } = setup(remote.url);
	await until(() => machines.link("studio")?.refusal() === null);
	await expect(relay.start(peer, { t: "start", reqId: 7, machine: "studio", ...newSessionRequest("~/slow", "hi") }, "studio", 150)).rejects.toThrow("before you try again");
	await until(() => sent.length > 0);
	expect(sent).toEqual([{ t: "started", reqId: 7, result: { ok: true, instanceId: remoteId("studio", "new-1"), workspace: "~/slow", prompt: null } }]);
});

/** The relay over `machines`, whose Studio lists live session `s-studio` as {@link VIEW}'s, and the relay's own rows. */
function withRow(machines: Machines) {
	const rows = [fromPartial<RosterHost>({ instanceId: VIEW.instanceId, sessionId: "s-studio", status: "idle", requests: [], machine: { id: "studio", name: "Studio", lastSeenAt: null } })];
	return { rows, relay: new MachineRelay({ listen: onFrame => machines.listen(onFrame), link: id => machines.link(id), hosts: () => rows }, () => {}) };
}

test("an agent's message to a machine's session goes there, and is promoted there, by its bare id", async () => {
	const remote = fakeRemote();
	const { machines } = setup(remote.url);
	await until(() => machines.link("studio")?.refusal() === null);
	const { relay, rows } = withRow(machines);
	expect(relay.reach("s-local")).toBeNull();
	const session = relay.reach("s-studio")!;
	await session.prompt(null, "Run the tests", [], "followUp");
	expect(await session.promote(null, "Run the tests")).toBe(true);
	const view = { kind: "live", instanceId: "one", agentId: null };
	expect(remote.received.filter(frame => frame.t === "prompt" || frame.t === "promote")).toMatchObject([
		{ t: "prompt", view, text: "Run the tests", delivery: "followUp" },
		{ t: "promote", view, text: "Run the tests" },
	]);
	expect([session.machine, session.finished(0)]).toEqual(["Studio", false]);
	rows.pop();
	expect(session.finished(0)).toBe(true);
});

test("an agent's message to an offline machine's session, and its start there, fail saying which machine", async () => {
	const { machines } = setup("http://127.0.0.1:9");
	const { relay } = withRow(machines);
	expect(() => relay.reach("s-studio")).toThrow("Studio is offline");
	await expect(relay.startFor(newSessionRequest("~/code/app", "hi"), "studio")).rejects.toThrow("Studio is offline");
});

test("an agent's start on a machine reaches it, and answers with the session's id once the machine lists it", async () => {
	const remote = fakeRemote();
	const { machines } = setup(remote.url);
	await until(() => machines.link("studio")?.refusal() === null);
	const { relay, rows } = withRow(machines);
	const request = newSessionRequest("~/code/app", "hi");
	expect(await relay.startFor(request, "studio", 0)).toEqual({ ok: true, sessionId: null });
	expect(remote.received.find(frame => frame.t === "start")).toMatchObject({ kind: "new", cwd: "~/code/app", prompt: "hi", machine: null });
	const starting = relay.startFor(request, "studio");
	rows.push(fromPartial<RosterHost>({ instanceId: remoteId("studio", "new-1"), sessionId: "s-new" }));
	expect(await starting).toEqual({ ok: true, sessionId: "s-new" });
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
	const { machines, fetchMedia } = setup(remote.url, 1_000);
	await until(() => machines.link("studio")?.refusal() === null);
	for (const hash of ["html", "redirect", "slow"]) {
		const answer = await fetchMedia(machineMediaUrl("studio", `/api/image?hash=${hash}&type=image%2Fpng`));
		expect(answer.status).toBe(502);
		expect(await answer.text()).not.toContain(MEDIA_KEY);
	}
});

test("archiving a machine's session ends it there by its bare id, and the machine's refusal is the page's", async () => {
	const remote = fakeRemote();
	const { machines, relay, peer } = setup(remote.url);
	await until(() => machines.link("studio")?.refusal() === null);
	const end = relayed({ t: "end", instanceId: VIEW.instanceId });
	expect(end).toEqual({ machineId: "studio", id: VIEW.instanceId, msg: { t: "end", instanceId: "one" } });
	await expect(relay.send(peer, end)).rejects.toThrow("Cannot end it");
	expect(remote.received.find(frame => frame.t === "end")).toMatchObject({ instanceId: "one" });
});

test("a machine's projects, plans included, come through this computer checked and without its key", async () => {
	const remote = fakeRemote();
	const { machines, fetchProjects } = setup(remote.url);
	await until(() => machines.link("studio")?.refusal() === null);
	const answer = await fetchProjects(machineProjectsUrl("studio"));
	expect(answer.status).toBe(200);
	expect(await answer.json()).toEqual(PROJECTS);
	remote.served.projects = { projects: [{ id: "p1", name: 5 }] };
	const malformed = await fetchProjects(machineProjectsUrl("studio"));
	expect(malformed.status).toBe(502);
	expect(await malformed.text()).not.toContain(TOKEN);
	expect((await fetchProjects(machineProjectsUrl("gone"))).status).toBe(404);
});

test("a step ticked here reaches the machine as its own change, and the machine's refusal, a bad change, or a wrong token fails", async () => {
	const remote = fakeRemote();
	const { machines, changeProjects } = setup(remote.url);
	await until(() => machines.link("studio")?.refusal() === null);
	const change = { op: "set-step", projectId: "p1", stepId: "s2", done: true };
	expect((await changeProjects({ machine: "studio", change })).status).toBe(200);
	expect(remote.received.filter(frame => frame.t === "module-change")).toMatchObject([{ id: "projects", change }]);
	const refused = await changeProjects({ machine: "studio", change: { ...change, projectId: "gone" } });
	expect(refused.status).toBe(502);
	expect(await refused.text()).toContain("No project has id gone.");
	remote.received.length = 0;
	expect((await changeProjects({ machine: "studio", change: { op: "set-step", projectId: "p1" } })).status).toBe(400);
	expect((await changeProjects({ machine: "studio", change }, "a-phone-token")).status).toBe(403);
	expect((await changeProjects({ machine: "gone", change })).status).toBe(404);
	expect(remote.received).toEqual([]);
});

test("an offline machine refuses a prompt, a start, its media, and its projects at once, saying so", async () => {
	// Nothing listens on port 9: the link never greets.
	const { relay, peer, fetchMedia, fetchProjects, changeProjects } = setup("http://127.0.0.1:9");
	await expect(relay.send(peer, relayed({ t: "prompt", view: VIEW, text: "go", images: [], delivery: "steer" }))).rejects.toThrow("Studio is offline");
	await expect(relay.start(peer, { t: "start", reqId: 1, machine: "studio", ...newSessionRequest("~/code/app", "hi") }, "studio")).rejects.toThrow("Studio is offline");
	const answer = await fetchMedia(machineMediaUrl("studio", IMAGE));
	expect(answer.status).toBe(503);
	const text = await answer.text();
	expect(text).toContain("Studio is offline");
	expect(text).not.toContain(TOKEN);
	expect(text).not.toContain(MEDIA_KEY);
	expect((await fetchProjects(machineProjectsUrl("studio"))).status).toBe(503);
	expect((await changeProjects({ machine: "studio", change: { op: "set-step", projectId: "p1", stepId: "s2", done: true } })).status).toBe(503);
});
