/**
 * What a session keeper (`src/keeper.ts`) and the server's side of it (`src/keeper-link.ts`) say to each other besides
 * omp's own frames. A leaf, so the keeper's bundle holds none of the server's code.
 */

import { createHash } from "node:crypto";
import { resolve } from "node:path";

export const HELLO = "omp_agents_keeper";

/** What the server tells a keeper when it starts it, which every connection hands back. */
export interface KeeperMeta {
	/** When the session started. */
	startedAt: number;
	/** The directory omp started in, before its session file records one. */
	cwd: string;
}

/** The first line a keeper sends on each connection; `meta` is what the server passed it at the start. */
export interface KeeperHello {
	type: typeof HELLO;
	/** omp's pid. */
	pid: number;
	meta: unknown;
}

/**
 * Where the keeper listening on `socket` records its pid, written before it listens: a keeper that accepts and never
 * greets tells no pid, and the server stops it by this one.
 */
export const pidFileOf = (socket: string): string => socket.replace(/\.sock$/, ".pid");

/**
 * What a keeper listens on and a client connects to for `socket`: the path itself, or on Windows, where Bun and Node
 * listen on named pipes, a pipe named after it. The keeper then writes a plain file at `socket`, which still lists it.
 */
export const addressOf = (socket: string): string =>
	process.platform === "win32" ? `\\\\.\\pipe\\omp-agents-${createHash("sha256").update(resolve(socket).toLowerCase()).digest("hex").slice(0, 32)}` : socket;

/** The line a client sends to end the session: the keeper stops omp, and exits once omp did. */
export const STOP = { type: "omp_agents_keeper_stop" } as const;
