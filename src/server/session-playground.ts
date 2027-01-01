/** A session's playground: the page the session served, whether its server still answers, and the start of that server again. */
import type { startOwnedService } from "../omp/daemons";
import { isObject, parseJson, str } from "../json";
import { FoldedFile, type LineFold, withoutBulkyDetails } from "../line-reader";
import { textOf, type ToolCall, toolCallsOf, toolResultOf } from "../session-entries";
import { portOf } from "../shared/desktop-bridge";
import type { SessionPlayground } from "../shared/processes";

const PLAYGROUND = /playground/i;

/** An address on this computer in a command, its output, or a reply; its scheme is optional, as in `curl localhost:4321/playground`. */
const LOCAL_ADDRESS = /(?:https?:\/\/)?(?:localhost|127\.0\.0\.1|\[::1\]):(\d{2,5})(?:\/[^\s"'`<>()[\]{}$\\|*…]*)?/gi;

/** A port a command gives its server: `--port 4321`, `-p 4321`, `PORT=4321`, `http.server 4321`, or `php -S localhost:4321`. */
const SERVER_PORT = /(?:--port[= ]\s*|\s-p[= ]?\s*|\bPORT=|\bhttp\.server\s+|\s-S\s+\S+:)(\d{2,5})\b/g;

/** A command that ends processes by number or name, which may be anyone's by the time it runs again. */
const KILLS = /\b(?:kill|pkill|killall)\b/;

/** A command put in the background by a lone `&`, unlike `&&`, `2>&1`, and `&>`. */
const BACKGROUNDED = /[^&><|]&(?![&>])/;

/** How often a started server's port is tried. */
const RETRY_MS = 250;

/** The command that ran a server, and the directory it ran from. */
interface ServerCommand {
	command: string;
	cwd: string;
}

/** A bash call that ran a server, until its result says it ran. */
interface ServerCall {
	command: string;
	cwd: string | null;
	ports: number[];
	named: boolean;
	/** Its command or its service name says playground, so its root is one when nothing names another address. */
	playground: boolean;
}

/** The servers a session's own bash calls ran, by port, and the playground addresses its commands and replies name. */
class PlaygroundFold implements LineFold {
	/** The last command that ran a server on each port, the newest last; `null` when it must not run again. */
	readonly servers = new Map<number, ServerCommand | null>();
	/** The last playground address named on each port. */
	readonly #addresses = new Map<number, string>();
	/** The calls that have no result yet: one that was refused or failed served nothing. */
	readonly #calls = new Map<string, ServerCall>();
	#cwd: string | null = null;

	applyLine(line: string): void {
		if (!line.includes('"type":"session"') && !line.includes('"assistant"') && !line.includes('"toolName":"bash"')) return;
		const entry = parseJson(withoutBulkyDetails(line));
		if (!isObject(entry)) return;
		if (entry.type === "session") {
			this.#cwd = str(entry.cwd) || null;
			return;
		}
		if (entry.type !== "message" || !isObject(entry.message)) return;
		const result = toolResultOf(entry.message);
		if (result) {
			if (result.toolName !== "bash") return;
			const text = textOf(result.content);
			this.#readAddresses(text);
			const call = this.#calls.get(result.callId ?? "");
			if (!call) return;
			this.#calls.delete(result.callId!);
			if (!result.isError) this.#served(call, text);
			return;
		}
		if (entry.message.role !== "assistant") return;
		this.#readAddresses(textOf(entry.message.content));
		for (const call of toolCallsOf(entry.message)) if (call.name === "bash") this.#called(call);
	}

	/** The playground on the port served last, `null` when no server the session ran shows one. */
	get playground(): string | null {
		for (const port of [...this.servers.keys()].reverse()) {
			const address = this.#addresses.get(port);
			if (address) return address;
		}
		return null;
	}

	#called({ id, args }: ToolCall): void {
		if (typeof args.command !== "string") return;
		this.#readAddresses(args.command);
		const named = typeof args.name === "string" && args.name !== "";
		if (!named && args.timeout !== 0 && !BACKGROUNDED.test(args.command)) return;
		const ports = Array.from(args.command.matchAll(SERVER_PORT), match => Number(match[1]));
		if (isObject(args.ready) && typeof args.ready.port === "number") ports.push(args.ready.port);
		this.#calls.set(id, { command: args.command, cwd: this.#cwd, ports, named, playground: PLAYGROUND.test(args.command) || (named && PLAYGROUND.test(String(args.name))) });
	}

	#served({ command, cwd, ports, named, playground }: ServerCall, output: string): void {
		// A service whose command names no port, such as `npm run dev`, prints the address it listens on.
		const printed = ports.length === 0 && named ? [...output.matchAll(LOCAL_ADDRESS)].slice(0, 1).map(match => Number(match[1])) : ports;
		for (const port of printed) {
			const again = cwd !== null && !KILLS.test(command) ? { command, cwd } : (this.servers.get(port) ?? null);
			this.servers.delete(port);
			this.servers.set(port, again);
			if (playground && !this.#addresses.has(port)) this.#addresses.set(port, `http://localhost:${port}/`);
		}
	}

	#readAddresses(text: string): void {
		if (!PLAYGROUND.test(text)) return;
		for (const [match, port] of text.matchAll(LOCAL_ADDRESS)) {
			if (!PLAYGROUND.test(match)) continue;
			const address = match.replace(/[.,;:!?]+$/, "");
			this.#addresses.set(Number(port), /^https?:/i.test(address) ? address : `http://${address}`);
		}
	}
}

/** The addresses `localhost` names. */
const LOCALHOST = ["127.0.0.1", "::1"] as const;

/** How long a connection to this computer may take: one is accepted or refused at once, unless the server hangs. */
const CONNECT_TIMEOUT_MS = 300;

/** Whether a server on this computer accepts connections on `port`, at one of `hosts`: IPv4 or IPv6, as `localhost` names either. */
export async function portAnswers(port: number, hosts: readonly string[] = LOCALHOST): Promise<boolean> {
	const connect = async (hostname: string): Promise<void> => {
		(await Bun.connect({ hostname, port, socket: { data() {} } })).end();
	};
	return Promise.race([
		Promise.any(hosts.map(connect)).then(
			() => true,
			() => false,
		),
		Bun.sleep(CONNECT_TIMEOUT_MS).then(() => false),
	]);
}

/**
 * Whether a server answers at `url`, an address on this computer. It only connects and requests nothing: a page slow to
 * build still counts as answering, and a link that works once is not used up before the browser opens it.
 */
export function pageAnswers(url: string): Promise<boolean> {
	const { hostname } = new URL(url);
	return portAnswers(portOf(url), hostname === "localhost" ? LOCALHOST : [hostname.replace(/^\[|\]$/g, "")]);
}

/** A start asked for a session the dashboard does not know, or for an address that session did not serve. */
export class PlaygroundRefused extends Error {}

export interface SessionPlaygroundsDeps {
	/** The transcript of session `sessionId`, `null` when the dashboard knows no such session. */
	fileOf(sessionId: string): string | null;
	start: typeof startOwnedService;
}

/**
 * Each session's playground, read from its own transcript, which names every command it ran: the page's request names
 * only a session and an address, never a command.
 */
export class SessionPlaygrounds {
	readonly #deps: SessionPlaygroundsDeps;
	readonly #files = new Map<string, FoldedFile<PlaygroundFold>>();
	/** The starts under way, by session and port, so a second page's click joins the first. */
	readonly #starting = new Map<string, Promise<void>>();

	constructor(deps: SessionPlaygroundsDeps) {
		this.#deps = deps;
	}

	/** Session `sessionId`'s playground: at `listed`, the address a reply listed for review, else the one it served last; `null` with neither. */
	async read(sessionId: string, listed: string | null): Promise<SessionPlayground | null> {
		const fold = await this.#fold(sessionId);
		const url = listed ?? fold?.playground;
		if (!url) return null;
		const port = portOf(url);
		return { url, running: await portAnswers(port), restartable: Boolean(fold?.servers.get(port)) };
	}

	/** Runs again the command session `sessionId` served `url` with, where it ran, and settles once its port answers; rejects with why it does not. */
	async start(sessionId: string, url: string): Promise<void> {
		const fold = await this.#fold(sessionId);
		if (!fold) throw new PlaygroundRefused("The dashboard knows no such session.");
		const port = portOf(url);
		const server = fold.servers.get(port);
		if (!server) throw new PlaygroundRefused(`This session has no command that can start port ${port} again.`);
		const key = `${sessionId}:${port}`;
		let starting = this.#starting.get(key);
		if (!starting) {
			starting = this.#run(sessionId, port, server).finally(() => this.#starting.delete(key));
			this.#starting.set(key, starting);
		}
		return starting;
	}

	async #run(sessionId: string, port: number, { command, cwd }: ServerCommand): Promise<void> {
		if (await portAnswers(port)) return;
		let settled = false;
		const started = this.#deps
			.start(cwd, sessionId, {
				name: `playground-${port}`,
				// The service ends with its shell, so the shell waits for a server the command leaves in the background.
				command: BACKGROUNDED.test(command) ? `${command}\nwait` : command,
				env: {},
				readyPort: port,
			})
			.finally(() => {
				settled = true;
			});
		// The daemon only tries 127.0.0.1, and a server may listen on ::1 alone.
		const answered = async (): Promise<void> => {
			while (!settled && !(await portAnswers(port))) await Bun.sleep(RETRY_MS);
		};
		await Promise.race([started, answered()]);
		if (await portAnswers(port)) return;
		const outcome = await started;
		if ("ended" in outcome) throw new Error(outcome.ended ? `Its server stopped: ${outcome.ended}` : "Its server stopped without printing why.");
		throw new Error(`Its server runs but does not answer on port ${port} yet. Try again in a moment.`);
	}

	async #fold(sessionId: string): Promise<PlaygroundFold | null> {
		const path = this.#deps.fileOf(sessionId);
		if (path === null) return null;
		let file = this.#files.get(path);
		if (!file) {
			file = new FoldedFile(path, () => new PlaygroundFold());
			this.#files.set(path, file);
		}
		await file.read();
		return file.fold;
	}
}
