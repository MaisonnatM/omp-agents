/** A machine's link: a persistent socket that keeps the remote's roster, namespaced, retries with backoff, and relays nothing from another frame protocol. */
import { afterEach, expect, test } from "bun:test";
import type { Server, ServerWebSocket } from "bun";
import { SOCKET_TOKEN_PREFIX } from "../shared/access";
import { remoteId, splitRemoteId } from "../shared/machines";
import { type LinkTiming, MachineLink } from "./machine-link";

const PROTOCOL = 1;
const TOKEN = "t".repeat(43);
const FAST: LinkTiming = { firstMs: 20, maxMs: 80, waitMs: 1_000 };
const MACHINE = { id: "studio", name: "Studio Mac" };

/** A remote's `/ws` as far as the link reads it: the `build` greeting, then a whole roster of `hosts`. */
interface FakeRemote {
	url: string;
	server: Server<unknown>;
	/** When each socket was asked for, refused or not. */
	attempts: number[];
	sockets: ServerWebSocket<unknown>[];
	/** Whether it refuses every socket, as a remote that dropped this computer's key would. */
	refuse: boolean;
}

const servers: Server<unknown>[] = [];
const links: MachineLink[] = [];
afterEach(() => {
	for (const link of links.splice(0)) link.close();
	for (const server of servers.splice(0)) server.stop(true);
});

/** A terminal session's row as a remote on this frame protocol sends it. */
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

function fakeRemote(protocol = PROTOCOL, hosts = [row("one")]): FakeRemote {
	const remote: FakeRemote = { url: "", server: undefined as unknown as Server<unknown>, attempts: [], sockets: [], refuse: false };
	remote.server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch(req, srv) {
			remote.attempts.push(performance.now());
			const offered = req.headers.get("sec-websocket-protocol") ?? "";
			if (remote.refuse || !offered.includes(`${SOCKET_TOKEN_PREFIX}${TOKEN}`) || req.headers.get("origin") !== `http://${req.headers.get("host")}`) return new Response("no", { status: 401 });
			return srv.upgrade(req, { headers: { "sec-websocket-protocol": "omp-agents" }, data: undefined }) ? undefined : new Response("no", { status: 400 });
		},
		websocket: {
			open(ws) {
				remote.sockets.push(ws);
				ws.send(JSON.stringify({ t: "build", id: "any-build", protocol }));
				ws.send(JSON.stringify({ t: "roster", reset: true, hosts, removed: [], error: null }));
			},
			message() {},
		},
	});
	remote.url = `http://127.0.0.1:${remote.server.port}`;
	servers.push(remote.server);
	return remote;
}

function link(url: string, onChange = () => {}): MachineLink {
	const made = new MachineLink({ ...MACHINE }, url, TOKEN, PROTOCOL, onChange, FAST);
	links.push(made);
	return made;
}

/** Polls `holds`: the link's socket work runs on the real network stack, which fake timers do not drive. */
async function until(holds: () => boolean, ms = 2_000): Promise<void> {
	const end = Date.now() + ms;
	while (!holds()) {
		if (Date.now() > end) throw new Error("timed out");
		await Bun.sleep(5);
	}
}

test("a remote id joins the machine and the remote's instance id, and splits back", () => {
	expect(splitRemoteId(remoteId("studio", "abc-1"))).toEqual({ machineId: "studio", instanceId: "abc-1" });
	expect(splitRemoteId("abc-1")).toBeNull();
	expect(splitRemoteId("~abc")).toBeNull();
	expect(splitRemoteId("studio~")).toBeNull();
});

test("a connected link keeps the remote's roster with namespaced ids and the machine set, applies its changes, and drops a malformed row", async () => {
	const remote = fakeRemote();
	let changes = 0;
	const studio = link(remote.url, () => changes++);
	studio.start();
	await until(() => studio.rows().length === 1);
	expect(studio.state).toEqual({ kind: "online" });
	expect(studio.rows()[0]).toMatchObject({ instanceId: "studio~one", sessionId: "session-one", machine: { ...MACHINE, lastSeenAt: null } });
	expect(studio.rows()).toBe(studio.rows());
	remote.sockets[0]?.send(JSON.stringify({ t: "roster", reset: false, hosts: [row("two"), { ...row("three"), machine: { id: "far" } }, { ...row("four"), status: "asleep" }, { ...row("five"), pid: "1" }], removed: ["one"], error: null }));
	await until(() => studio.rows().some(host => host.instanceId === "studio~two"));
	expect(studio.rows().map(host => host.instanceId)).toEqual(["studio~two"]);
	expect(changes).toBeGreaterThan(0);
});

test("a dropped socket keeps the machine's last rows marked offline, then reconnects", async () => {
	const remote = fakeRemote();
	const studio = link(remote.url);
	studio.start();
	await until(() => studio.state.kind === "online" && studio.rows().length === 1);
	remote.refuse = true;
	remote.sockets[0]?.close();
	await until(() => studio.state.kind === "offline");
	const [kept] = studio.rows();
	expect(kept?.instanceId).toBe("studio~one");
	expect(kept?.machine?.lastSeenAt).toEqual(expect.any(String));
	remote.refuse = false;
	await until(() => studio.state.kind === "online" && studio.rows()[0]?.machine?.lastSeenAt === null);
});

test("a link that cannot connect retries at the first delay, doubling up to the longest", async () => {
	const remote = fakeRemote();
	remote.refuse = true;
	const studio = link(remote.url);
	studio.start();
	await until(() => remote.attempts.length >= 5);
	studio.close();
	const gaps = remote.attempts.slice(1).map((at, index) => at - (remote.attempts[index] ?? 0));
	for (const [index, wait] of [20, 40, 80, 80].entries()) expect(gaps[index]).toBeGreaterThanOrEqual(wait - 5);
	expect(gaps[3]).toBeLessThan(160);
	expect(studio.state).toEqual({ kind: "offline", lastSeenAt: null });
});

test("a remote on another frame protocol needs an update and relays nothing", async () => {
	const remote = fakeRemote(2);
	const studio = link(remote.url);
	studio.start();
	await until(() => studio.state.kind === "needs-update");
	// It keeps retrying, since the remote may update, and stays silent meanwhile.
	await until(() => remote.sockets.length >= 2);
	expect(studio.state).toEqual({ kind: "needs-update" });
	expect(studio.rows()).toEqual([]);
});

test("a request the machine never answers fails after the link's wait, and a later one still goes out", async () => {
	const remote = fakeRemote();
	const studio = new MachineLink({ ...MACHINE }, remote.url, TOKEN, PROTOCOL, () => {}, { ...FAST, waitMs: 50 });
	links.push(studio);
	studio.start();
	await until(() => studio.state.kind === "online");
	await expect(studio.request({ t: "end", instanceId: "one" })).rejects.toThrow("Studio Mac did not answer");
	await expect(studio.request({ t: "end", instanceId: "one" })).rejects.toThrow("Studio Mac did not answer");
});
