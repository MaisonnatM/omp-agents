/**
 * Keeps one dashboard session's omp running when the server that started it exits: it holds omp's RPC stdio and lends
 * it, through the Unix socket at `argv[2]`, to one server at a time. `startKeeper` in `src/keeper-link.ts` runs this
 * script detached from the server, in the session's directory, as `keeper <socket> <meta JSON> <rpc-frame.ts> <omp argv…>`.
 * Of omp's modules it loads only the frame decoder the server names, so it starts fast and holds little memory.
 *
 * Each connection gets a {@link KeeperHello} first, then omp's `ready` line again, so omp's own `RpcClient` starts on it as
 * on a fresh process. The client's `negotiate_protocol`, which omp answers again as it did the first, makes that
 * connection the one omp talks to; a client of an omp without protocol 2 sends none, and joins on the greeting. It then
 * hears the questions omp still waits on, and every whole frame omp writes from then on. omp's output while no client
 * listens is dropped: the server reads omp's state and the session file instead.
 */
import { rmSync, writeFileSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { homedir } from "node:os";
import { isObject } from "./json";
import { addressOf, HELLO, type KeeperHello, pidFileOf, STOP } from "./keeper-wire";
import type { RpcFrameModule } from "./omp/module-types/rpc";
import { ProcessCensus } from "./process-census";

/** How long omp gets to exit once its input closed before SIGTERM, and then before SIGKILL; also what it started gets on SIGTERM before SIGKILL. */
const STOP_GRACE_MS = 3_000;
/** How often the keeper notes the processes under omp, which it stops once omp exited and they were reparented. */
const WATCH_MS = 10_000;
/** How long after a tool call ends the keeper notes them again: an async tool call starts its background job just after it returns. */
const AFTER_TOOL_MS = 1_000;
/** omp's `extension_ui_request` methods that wait for an answer; the others only show something. */
const DIALOGS: Record<string, true> = { select: true, confirm: true, input: true, editor: true, ask: true, form: true };

type Frame = Record<string, unknown>;

/** Who may talk to omp. A connection that has not joined can neither write to omp nor stop it. */
type Gate =
	/** omp has not written `ready`, so connections wait for their greeting. */
	| { kind: "starting" }
	/** omp is ready, offering `protocol` at most; `client` is the connection it talks to, the last one that joined. */
	| { kind: "live"; ready: string; protocol: 1 | 2; client: Socket | null }
	/** omp is being stopped or exited: no connection joins any more, and `client` hears the end. */
	| { kind: "stopping"; client: Socket | null };

/**
 * One logical frame of omp's output, with the physical lines that carry it: one, or a whole `rpc_chunk` sequence.
 * `frame` is `null` for a line the keeper only relays, which it never parses.
 */
interface OmpFrame {
	frame: Frame | null;
	lines: Buffer[];
}

const NEWLINE = Buffer.from("\n");

/** Splits a byte stream into lines at `\n` without copying a chunk or decoding a character cut between two chunks. */
class LineSplitter {
	#parts: Buffer[] = [];

	push(chunk: Uint8Array, onLine: (line: Buffer) => void): void {
		const bytes = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
		let start = 0;
		let end = bytes.indexOf(0x0a);
		while (end !== -1) {
			const tail = bytes.subarray(start, end);
			const line = this.#parts.length > 0 ? Buffer.concat([...this.#parts, tail]) : tail;
			this.#parts = [];
			onLine(line);
			start = end + 1;
			end = bytes.indexOf(0x0a, start);
		}
		if (start < bytes.length) this.#parts.push(bytes.subarray(start));
	}
}

/**
 * The frame types the keeper reads a field of, by the text that starts them in omp's compact JSON. A line holding none
 * of them is relayed as its bytes, unparsed: most of omp's output is streaming events the keeper only passes on. A line
 * that holds one only by chance, inside a string's escaped quotes it cannot, or in a nested object, is parsed for nothing.
 */
const READ_TYPES = ['"type":"ready"', '"type":"tool_execution_end"', '"type":"extension_ui_request"', '"type":"host_tool_', '"type":"rpc_chunk"'];

/** Groups omp's output lines into logical frames through omp's own decoder, so an `rpc_chunk` sequence counts as the frame it carries. */
class FrameReader {
	readonly #Decoder: RpcFrameModule["RpcFrameDecoder"];
	#decoder: InstanceType<RpcFrameModule["RpcFrameDecoder"]>;
	#lines: Buffer[] = [];

	constructor(Decoder: RpcFrameModule["RpcFrameDecoder"]) {
		this.#Decoder = Decoder;
		this.#decoder = new Decoder();
	}

	/** The frame `line` completes, or `null` while a chunk sequence is still open or the line is no frame. */
	push(line: Buffer): OmpFrame | null {
		// Outside a chunk sequence, a line that is a JSON object of a type the keeper never reads passes as it came.
		if (this.#lines.length === 0 && line[0] === 0x7b && line[line.length - 1] === 0x7d && !READ_TYPES.some(type => line.includes(type))) return { frame: null, lines: [line] };
		let frame: object | undefined;
		try {
			frame = this.#decoder.push(JSON.parse(line.toString("utf8")));
		} catch (err) {
			// omp's client would fail on this line and stop omp; dropping it, and the sequence it broke, keeps the session.
			console.error(`omp-agents keeper: dropped omp output that is no RPC frame: ${err instanceof Error ? err.message : String(err)}`);
			this.#decoder = new this.#Decoder();
			this.#lines = [];
			return null;
		}
		this.#lines.push(line);
		if (!frame) return null;
		const lines = this.#lines;
		this.#lines = [];
		return { frame: frame as Frame, lines };
	}
}

function parse(line: string): Frame | null {
	try {
		const value: unknown = JSON.parse(line);
		return isObject(value) ? value : null;
	} catch {
		return null;
	}
}

async function main(): Promise<void> {
	const [socketPath, meta, frameModule, ...command] = process.argv.slice(2);
	if (!socketPath || meta === undefined || !frameModule || command.length === 0) {
		console.error("usage: keeper <socket> <meta JSON> <rpc-frame.ts> <omp argv…>");
		process.exit(2);
	}
	// omp's install directory is known only at run time; the server checked this module's exports at its own startup.
	const { RpcFrameDecoder } = (await import(frameModule)) as RpcFrameModule;
	// The server's terminal or app going away is not a reason to stop omp; only End session is.
	process.on("SIGINT", () => {});
	process.on("SIGHUP", () => {});

	const omp = Bun.spawn(command, { stdin: "pipe", stdout: "pipe", stderr: "inherit", windowsHide: true });
	// Windows deletes no directory a process works in, and the keeper outlives omp a little, so it leaves the session's to omp.
	if (process.platform === "win32") process.chdir(homedir());
	const census = new ProcessCensus(omp.pid, { everyMs: WATCH_MS, soonMs: AFTER_TOOL_MS, graceMs: STOP_GRACE_MS });
	const write = (line: string): void => {
		omp.stdin.write(`${line}\n`);
		void Promise.resolve(omp.stdin.flush()).catch(() => {});
	};

	let gate: Gate = { kind: "starting" };
	/** Settles once the gate left `starting`, when the connections that wait get their greeting or their hang-up. */
	const opened = Promise.withResolvers<void>();
	/** Questions omp waits on, by request id, with when they came. */
	const dialogs = new Map<string, { frame: Frame; at: number }>();
	/** Host tool calls the current client heard and has not answered. */
	const toolCalls = new Set<string>();

	const failTool = (id: string): void =>
		write(JSON.stringify({ type: "host_tool_result", id, result: { content: [{ type: "text", text: "The dashboard restarted while this tool ran. Check what it did before you call it again." }], details: {} }, isError: true }));

	/** `gone` no longer hears omp; the tool calls it heard will never be answered, so they fail now rather than hang the turn. */
	const drop = (gone: Socket): void => {
		if (gate.kind === "starting" || gate.client !== gone) return;
		gate.client = null;
		if (gate.kind !== "live") return;
		for (const id of toolCalls) failTool(id);
		toolCalls.clear();
	};

	const join = (live: Extract<Gate, { kind: "live" }>, joining: Socket): void => {
		if (live.client) {
			const previous = live.client;
			drop(previous);
			previous.destroy();
		}
		const now = Date.now();
		for (const [id, { frame, at }] of dialogs) {
			const timeout = typeof frame.timeout === "number" && frame.timeout > 0 ? frame.timeout - (now - at) : null;
			if (timeout !== null && timeout <= 0) {
				dialogs.delete(id);
				continue;
			}
			joining.write(`${JSON.stringify(timeout === null ? frame : { ...frame, timeout })}\n`);
		}
		live.client = joining;
	};

	/** The gate closes for good; the client that talks to omp keeps hearing it until it exits. */
	const close = (): void => {
		if (gate.kind === "stopping") return;
		gate = { kind: "stopping", client: gate.kind === "live" ? gate.client : null };
		opened.resolve();
	};

	/**
	 * End session: notes what omp started while omp is still its parent, then closes omp's input, as a client that hangs
	 * up does, so omp disposes the session and records a normal exit rather than a kill. An omp still busy after the
	 * grace, such as one ended mid-turn, gets SIGTERM, which records that turn as interrupted, and SIGKILL after another
	 * grace. What omp leaves behind is reaped once it exited.
	 */
	const stop = (): void => {
		if (gate.kind === "stopping") return;
		close();
		census.note();
		void omp.stdin.end();
		setTimeout(() => omp.kill("SIGTERM"), STOP_GRACE_MS).unref();
		setTimeout(() => omp.kill("SIGKILL"), 2 * STOP_GRACE_MS).unref();
	};

	const fromOmp = ({ frame, lines }: OmpFrame): void => {
		if (frame?.type === "tool_execution_end") census.noteSoon();
		if (gate.kind === "starting") {
			if (frame?.type !== "ready") return;
			const versions = frame.supportedProtocolVersions;
			gate = { kind: "live", ready: lines.map(line => line.toString("utf8")).join("\n"), protocol: Array.isArray(versions) && versions.includes(2) ? 2 : 1, client: null };
			opened.resolve();
			return;
		}
		if (frame?.type === "extension_ui_request" && typeof frame.id === "string") {
			if (frame.method === "cancel" && typeof frame.targetId === "string") dialogs.delete(frame.targetId);
			else if (typeof frame.method === "string" && Object.hasOwn(DIALOGS, frame.method)) dialogs.set(frame.id, { frame, at: Date.now() });
		} else if (frame?.type === "host_tool_cancel" && typeof frame.targetId === "string") {
			toolCalls.delete(frame.targetId);
		} else if (frame?.type === "host_tool_call" && typeof frame.id === "string") {
			// Only the client that hears the call can run it.
			if (!gate.client) return failTool(frame.id);
			toolCalls.add(frame.id);
		}
		const { client } = gate;
		if (!client) return;
		client.cork();
		for (const line of lines) {
			client.write(line);
			client.write(NEWLINE);
		}
		client.uncork();
	};

	const fromClient = (from: Socket, line: string): void => {
		if (gate.kind !== "live") return;
		const frame = parse(line);
		if (from !== gate.client) {
			// omp's client negotiates right after the greeting, so its negotiation is its join; omp answers it.
			if (frame?.type !== "negotiate_protocol" || gate.protocol !== 2) return;
			join(gate, from);
		} else if (frame?.type === STOP.type) return stop();
		else if (frame?.type === "extension_ui_response" && typeof frame.id === "string") dialogs.delete(frame.id);
		else if (frame?.type === "host_tool_result" && typeof frame.id === "string") toolCalls.delete(frame.id);
		write(line);
	};

	const greet = (socket: Socket): void => {
		if (socket.destroyed) return;
		switch (gate.kind) {
			// `opened` settles only once the gate left `starting`. A stopping omp greets no one; one that exited before it was ready left why in the log.
			case "starting":
			case "stopping":
				return void socket.end();
			case "live": {
				const hello: KeeperHello = { type: HELLO, pid: omp.pid, meta: JSON.parse(meta) };
				socket.write(`${JSON.stringify(hello)}\n${gate.ready}\n`);
				// A client of an omp without protocol 2 sends no `negotiate_protocol`.
				if (gate.protocol === 1) join(gate, socket);
				return;
			}
			default: {
				const unhandled: never = gate;
				return unhandled;
			}
		}
	};

	const server = createServer(socket => {
		const lines = new LineSplitter();
		socket.on("data", (chunk: Buffer) => lines.push(chunk, line => fromClient(socket, line.toString("utf8"))));
		socket.on("error", () => {});
		socket.on("close", () => drop(socket));
		void opened.promise.then(() => greet(socket));
	});
	const pidFile = pidFileOf(socketPath);
	writeFileSync(pidFile, String(process.pid), { mode: 0o600 });
	// `listen` creates the socket file when the bind lands, which can be after omp has already exited
	// and after the first removal below. The exit hook removes it on the way out, so a failed start leaves no file.
	const dropSocket = (): void => {
		rmSync(socketPath, { force: true });
		rmSync(pidFile, { force: true });
	};
	process.on("exit", dropSocket);
	const address = addressOf(socketPath);
	server.listen(address, () => {
		if (address !== socketPath) writeFileSync(socketPath, "", { mode: 0o600 });
	});

	const output = (async () => {
		const lines = new LineSplitter();
		const frames = new FrameReader(RpcFrameDecoder);
		for await (const chunk of omp.stdout)
			lines.push(chunk, line => {
				const read = frames.push(line);
				if (read) fromOmp(read);
			});
	})();
	void Promise.all([omp.exited, output.catch(() => {})]).then(async ([code]) => {
		// Before `close` hangs up anyone already connected. A bind that lands later is removed by the exit hook.
		dropSocket();
		close();
		// The client hears the end only once nothing omp started runs on.
		await census.reap();
		server.close();
		const last = gate.kind === "starting" ? null : gate.client;
		if (!last) process.exit(code);
		last.end(() => process.exit(code));
		setTimeout(() => process.exit(code), 1_000).unref();
	});
	process.on("SIGTERM", stop);
}

await main();
