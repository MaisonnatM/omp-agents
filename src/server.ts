/** The dashboard server: builds the {@link Dashboard}, serves its HTTP API, page, and sockets, then sets it following omp's files and registry; **Update dashboard** runs it again, in place where it can, else through the desktop shell. */
import "./preflight";
import type { Server, ServerWebSocket } from "bun";
import { writeSync } from "node:fs";
import { errorText } from "./json";
import { ompVersion } from "./omp/install";
import { adoptLegacyApiCredits } from "./omp/providers";
import { displayPath, programStatusTokenFile, tokenFile } from "./paths";
import { CANNOT_RESTART, HOSTNAME, listeningLine, portFromEnv, RESTART_EXIT, restartingLine } from "./server/address";
import { loadToken } from "./server/auth";
import { Dashboard } from "./server/dashboard";
import { Machines } from "./server/machines";
import { PhoneAccess } from "./server/phone-access";
import { ownPublicKey, sshHostOver } from "./server/ssh-access";
import { tailscaleOver } from "./server/tailscale";
import { fail, guardsFor, refuseUntil } from "./server/http";
import { loadPage, pageBuild, servePage } from "./server/page";
import { prebuiltPageDir, sourceDir } from "./server/resources";
import { SelfUpdate } from "./server/self-update";
import { describeServed, readSourceIdentity, type ServedBuild } from "./served-build";
import { terminalFor, type TerminalSocket, type TerminalSocketData, terminalSocket } from "./server/terminal-socket";
import type { Socket, SocketData } from "./server/views";
import { FRAME_PROTOCOL, type ServerMsg } from "./shared/protocol";
import { parsePageId } from "./server/wire";

const PORT = portFromEnv();
const token = loadToken(tokenFile);
// What a program outside the dashboard's terminals sends with its status, kept beside the access token.
const programStatusToken = loadToken(programStatusTokenFile);
const phones = new PhoneAccess();
const guards = guardsFor(PORT, token, phones);
const tailscale = tailscaleOver();
// Read before the page builds, so an edit landing during the build leaves the record older than the page, which reads as stale, never newer.
const startedAt = new Date().toISOString();
const source = prebuiltPageDir
	? null
	: await readSourceIdentity(sourceDir).catch(err => {
			console.error(`omp-agents: cannot tell which code this server serves: ${errorText(err)}`);
			return null;
		});
const page = await loadPage();
const served: ServedBuild = { source, page: await pageBuild(page), pid: process.pid, startedAt };
const buildMsg = JSON.stringify({ t: "build", id: served.page, protocol: FRAME_PROTOCOL } satisfies ServerMsg);
// The other computers Settings › Machines paired with, each checked against the build this server serves; a change in
// one's state or rows pushes the roster, which merges their rows.
const machines = new Machines(FRAME_PROTOCOL, () => dashboard.rosterChanged());
// The desktop shell holds the server's stdin open, and starts it again when it exits with RESTART_EXIT.
const underShell = process.env.OMP_AGENTS_PARENT === "stdin";
// Bun defines `process.execve` on Windows too, where calling it throws.
const execve = process.platform === "win32" ? undefined : process.execve?.bind(process);
const selfUpdate = await SelfUpdate.forServer(PORT, execve || underShell ? restart : null);
// A server an omp session started, such as an agent's smoke run, shares the real config, so it leaves the routines to the user's dashboard.
const dashboard = new Dashboard(PORT, selfUpdate, machines, !process.env.PI_SESSION_ID);
// The port is bound before the sessions are attached, so a taken port fails before any keeper is joined, but no page
// may start or resume a session until the server knows which ones survived.
const notReattached = refuseUntil(dashboard.reattached, "The dashboard is still attaching to the sessions that kept running.");

/** A socket is the dashboard's own, which watches views, or a terminal tab's, which carries one shell. */
type AnySocketData = SocketData | TerminalSocketData;
const isTerminalSocket = (ws: ServerWebSocket<AnySocketData>): ws is TerminalSocket => "terminal" in ws.data;

const NOT_A_WEBSOCKET = (): Response => new Response("expected a websocket", { status: 426 });

function upgrade(req: Request, srv: Server<AnySocketData>): Response | undefined {
	const refused = guards.admitSocket(req) ?? notReattached();
	if (refused) return refused;
	// A page loaded before page ids connects with none; its views still update, and its tagged requests, which carry no `floor`, are dropped until it reloads.
	const pageId = parsePageId(new URL(req.url).searchParams.get("page")) ?? crypto.randomUUID();
	const signed = guards.signer(req);
	return srv.upgrade(req, { data: { views: new Map(), media: new Map(), trajectories: new Map(), pageId, phoneId: signed?.kind === "phone" ? signed.id : undefined }, headers: guards.socketHeaders(req) }) ? undefined : NOT_A_WEBSOCKET();
}

async function upgradeTerminal(req: Request, srv: Server<AnySocketData>): Promise<Response | undefined> {
	const refused = guards.admitSocket(req);
	if (refused) return refused;
	const params = new URL(req.url).searchParams;
	const terminal = await terminalFor(dashboard.terminals, params);
	if (terminal instanceof Response) return terminal;
	const signed = guards.signer(req);
	if (srv.upgrade(req, { data: { terminal, detach: null, phoneId: signed?.kind === "phone" ? signed.id : undefined }, headers: guards.socketHeaders(req) })) return undefined;
	// A shell this request opened, which no page would ever show.
	if (!params.has("id")) terminal.kill();
	return NOT_A_WEBSOCKET();
}

// Removing a phone closes the sockets it holds open, so its page stops at once rather than at its next request.
const openSockets = new Set<ServerWebSocket<AnySocketData>>();
phones.onRemove(phoneId => {
	for (const ws of openSockets) if (ws.data.phoneId === phoneId) ws.close(4001, "phone removed");
});

let server: Server<AnySocketData>;
try {
	server = Bun.serve<AnySocketData>({
		hostname: HOSTNAME,
		port: PORT,
		development: false,
		// Bun closes a request idle for 10 seconds by default, which cut off the pull request list's reads of a large repository.
		idleTimeout: 120,
		routes: dashboard.routes(guards, served, { phones, tailscale, port: PORT }, { host: sshHostOver(), tailscale, ownKey: () => ownPublicKey() }, programStatusToken),
		fetch(req, srv) {
			const { pathname } = new URL(req.url);
			if (pathname === "/ws") return upgrade(req, srv);
			if (pathname === "/ws/terminal") return upgradeTerminal(req, srv);
			if (pathname === "/api/hello") return guards.hello(req);
			if (pathname.startsWith("/api/")) return guards.admit(req) ?? fail(404, `No ${req.method} ${pathname}`);
			return servePage(req, guards, page);
		},
		websocket: {
			// A prompt's images travel as base64 in one message: MAX_PROMPT_IMAGE_BYTES of them, a third more as base64.
			maxPayloadLength: 64 * 1024 * 1024,
			// The lists repeat their keys and paths row after row: compressed, a page's first messages shrink about ninefold, which a phone over Tailscale feels.
			perMessageDeflate: true,
			open(ws) {
				openSockets.add(ws);
				if (isTerminalSocket(ws)) return terminalSocket.open(ws);
				ws.send(buildMsg);
				dashboard.open(ws as Socket);
			},
			message(ws, raw) {
				if (isTerminalSocket(ws)) return terminalSocket.message(ws, raw);
				dashboard.message(ws as Socket, raw);
			},
			close(ws) {
				openSockets.delete(ws);
				if (isTerminalSocket(ws)) return terminalSocket.close(ws);
				dashboard.close(ws as Socket);
			},
		},
	});
} catch (err) {
	console.error(`omp-agents: cannot listen on ${HOSTNAME}:${PORT}: ${errorText(err)}`);
	console.error("Set PORT to use another port.");
	process.exit(1);
}

// Also on a crash or `process.exit`, so a server that exits unannounced leaves no lock and no unwritten store; a killed one leaves a stale lock that the next server takes over.
process.on("exit", () => dashboard.exited());
await dashboard.start(server);
selfUpdate.started();
machines.start();
console.log(listeningLine(PORT, ompVersion));
console.log(`Serving ${describeServed(served)}`);
console.log(`The access token is in ${displayPath(tokenFile)}; delete the file and restart to rotate it.`);
void adoptLegacyApiCredits().catch(err => console.error(`omp-agents: could not move an Anthropic API key onto API credits: ${errorText(err)}`));

/**
 * Lets go of the sessions started here, which run on, and stops the server, then exits, or with `rerun` runs this server's own command again
 * in this process: the same pid, port, environment, and standard streams, so a terminal keeps its job and the desktop
 * shell its child, and the new server loads the checkout as it is now. Without `execve`, as on Windows, the rerun exits
 * with {@link RESTART_EXIT} instead, which only the desktop shell's server gets, and the shell starts the server again.
 * SIGINT and SIGTERM may both arrive, or one during a restart; the later finds the shutdown already under way, and a
 * signal or the shell's pipe ending cancels the rerun.
 */
let shuttingDown: Promise<void> | undefined;
let rerun = false;
function shutdown(): Promise<void> {
	shuttingDown ??= (async () => {
		await dashboard.stop();
		server.stop(true);
		if (!rerun) process.exit(0);
		try {
			// Written synchronously, so the line is out before execve replaces the process.
			writeSync(1, `${restartingLine(PORT)}\n`);
			if (!execve) process.exit(RESTART_EXIT);
			// The owner lock stays: it names this pid and port, which the new server keeps, so no other server takes over the routines meanwhile.
			execve(process.execPath, [process.execPath, ...process.argv.slice(1)], process.env);
		} catch (err) {
			console.error(`${CANNOT_RESTART}${errorText(err)}`);
			process.exit(1);
		}
	})();
	return shuttingDown;
}

/** **Update dashboard**'s restart; a shutdown already under way stays one. */
function restart(): void {
	rerun = shuttingDown === undefined;
	void shutdown();
}

function stop(): void {
	rerun = false;
	void shutdown();
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);
// The desktop shell holds the server's stdin open and never writes to it; when the shell dies, even by SIGKILL, the pipe ends.
if (underShell) {
	process.stdin.on("end", stop);
	process.stdin.resume();
}
