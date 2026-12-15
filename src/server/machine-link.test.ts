/** A machine's link: a persistent socket that keeps the remote's roster, namespaced, retries with backoff, and relays nothing from another build. */
import { afterEach, expect, test } from "bun:test";
import type { Server, ServerWebSocket } from "bun";
import { SOCKET_TOKEN_PREFIX } from "../shared/access";
import { type MachineFacts, remoteId, splitRemoteId, SYSTEM_FACTS_PATH } from "../shared/machines";
import { type LinkTiming, MachineLink } from "./machine-link";

const BUILD = "build-a";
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
	/** What it answers at {@link SYSTEM_FACTS_PATH} to this computer's key and the remote's own origin, and how many times it did. */
	facts: unknown;
	factsReads: number;
}

const servers: Server<unknown>[] = [];
const links: MachineLink[] = [];
afterEach(() => {
	for (const link of links.splice(0)) link.close();
	for (const server of servers.splice(0)) server.stop(true);
});

/** A terminal session's row as a remote of this build sends it. */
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

function fakeRemote(build = BUILD, hosts = [row("one")]): FakeRemote {
	const remote: FakeRemote = { url: "", server: undefined as unknown as Server<unknown>, attempts: [], sockets: [], refuse: false, facts: null, factsReads: 0 };
	remote.server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch(req, srv) {
			if (new URL(req.url).pathname === SYSTEM_FACTS_PATH) {
				const signedIn = req.headers.get("authorization") === `Bearer ${TOKEN}` && req.headers.get("origin") === `http://${req.headers.get("host")}`;
				if (!signedIn) return new Response("no", { status: 401 });
				remote.factsReads++;
				return Response.json(remote.facts);
			}
			remote.attempts.push(performance.now());
			const offered = req.headers.get("sec-websocket-protocol") ?? "";
			if (remote.refuse || !offered.includes(`${SOCKET_TOKEN_PREFIX}${TOKEN}`) || req.headers.get("origin") !== `http://${req.headers.get("host")}`) return new Response("no", { status: 401 });
			return srv.upgrade(req, { headers: { "sec-websocket-protocol": "omp-agents" }, data: undefined }) ? undefined : new Response("no", { status: 400 });
		},
		websocket: {
			open(ws) {
				remote.sockets.push(ws);
				ws.send(JSON.stringify({ t: "build", id: build }));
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
	const made = new MachineLink({ ...MACHINE }, url, TOKEN, BUILD, onChange, FAST);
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

test("a remote on another build needs an update and relays nothing", async () => {
	const remote = fakeRemote("build-z");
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
	const studio = new MachineLink({ ...MACHINE }, remote.url, TOKEN, BUILD, () => {}, { ...FAST, waitMs: 50 });
	links.push(studio);
	studio.start();
	await until(() => studio.state.kind === "online");
	await expect(studio.request({ t: "end", instanceId: "one" })).rejects.toThrow("Studio Mac did not answer");
	await expect(studio.request({ t: "end", instanceId: "one" })).rejects.toThrow("Studio Mac did not answer");
});

const FACTS: MachineFacts = {
	os: "windows",
	ompVersion: "14.2.0",
	tools: [
		{ tool: "git", version: "2.47.1" },
		{ tool: "gh", version: null },
		{ tool: "bun", version: "1.3.4" },
		{ tool: "node", version: "" },
		{ tool: "python", version: null },
		{ tool: "tailscale", version: "1.76.6" },
	],
};

test("a link reads the machine's facts once it connects, its rows carry its system, and both stay while it is offline", async () => {
	const remote = fakeRemote();
	remote.facts = FACTS;
	const studio = link(remote.url);
	studio.start();
	await until(() => studio.facts !== null);
	expect(studio.facts).toEqual(FACTS);
	expect(studio.rows()[0]?.machine).toEqual({ ...MACHINE, lastSeenAt: null, os: "windows" });
	remote.refuse = true;
	remote.sockets[0]?.close();
	await until(() => studio.state.kind === "offline");
	expect(studio.facts).toEqual(FACTS);
	expect(studio.rows()[0]?.machine?.os).toBe("windows");
});

test("facts the link cannot read leave the machine's system unknown", async () => {
	const remote = fakeRemote();
	remote.facts = { ...FACTS, os: "beos" };
	const studio = link(remote.url);
	studio.start();
	await until(() => remote.factsReads === 1 && studio.rows().length === 1);
	// A refused read changes nothing, so the link gives no signal to await; a short real wait lets it read the sent answer.
	await Bun.sleep(30);
	expect(studio.facts).toBeNull();
	expect(studio.rows()[0]?.machine?.os).toBeNull();
});
