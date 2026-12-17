/**
 * Live sessions, pins, and editor state for worktree cleanup.
 * A failed source is reported in `fatal`; callers must not delete anything when it is non-empty.
 */
import { spawnSync } from "node:child_process";
import { closeSync, openSync, readSync, realpathSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, sep } from "node:path";

export interface ProtectionSnapshot {
	holds: Record<string, string[]>;
	lastActivity: Record<string, number>;
	fatal: string[];
}

export interface ProtectionOptions {
	home?: string;
	dashboardUrl?: string;
	configDir?: string;
}

const PATH = ["/opt/homebrew/bin", "/usr/local/bin", process.env.PATH ?? "", "/usr/bin", "/bin", "/usr/sbin"].filter(Boolean).join(":");
const ENV = { ...process.env, PATH, GIT_TERMINAL_PROMPT: "0" };

interface SessionRecord {
	id: string;
	cwd: string | null;
	additional: string[];
	mtime: number;
	file: string;
}

/** Absolute path with symlinks resolved. Missing paths stay absolute without a trailing slash. */
export function canonical(path: string): string {
	try {
		return realpathSync(path);
	} catch {
		const abs = path.startsWith("/") ? path : join(process.cwd(), path);
		return abs.length > 1 && abs.endsWith(sep) ? abs.slice(0, -1) : abs;
	}
}

function inside(root: string, path: string): boolean {
	return path === root || path.startsWith(root + sep);
}

function matchRoot(roots: string[], path: string): string | null {
	const canon = canonical(path);
	let best: string | null = null;
	for (const root of roots) {
		if (!inside(root, canon)) continue;
		if (!best || root.length > best.length) best = root;
	}
	return best;
}

function bump(activity: Record<string, number>, path: string, at: number): void {
	const prev = activity[path];
	if (prev === undefined || at > prev) activity[path] = at;
}

function hold(holds: Record<string, string[]>, path: string, reason: string): void {
	const list = holds[path] ?? (holds[path] = []);
	if (!list.includes(reason)) list.push(reason);
}

function message(err: unknown): string {
	return err instanceof Error ? err.message : String(err);
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
	const out: R[] = new Array(items.length);
	let next = 0;
	const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
		while (next < items.length) {
			const index = next++;
			out[index] = await fn(items[index]!);
		}
	});
	await Promise.all(workers);
	return out;
}

async function filesNamed(dir: string, suffix: string): Promise<string[]> {
	const found: string[] = [];
	const stack = [dir];
	while (stack.length > 0) {
		const current = stack.pop()!;
		let entries;
		try {
			entries = await readdir(current, { withFileTypes: true });
		} catch (err) {
			// The session cleanup routine can delete a directory between its listing and this read.
			if ((err as NodeJS.ErrnoException).code === "ENOENT" && current !== dir) continue;
			throw new Error(`cannot read ${current}: ${message(err)}`);
		}
		for (const entry of entries) {
			const path = join(current, entry.name);
			if (entry.isDirectory()) stack.push(path);
			else if (entry.isFile() && entry.name.endsWith(suffix)) found.push(path);
		}
	}
	return found;
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

function idFromName(path: string): string | null {
	const name = path.split(sep).at(-1) ?? "";
	return name.match(UUID)?.[0] ?? path.split(sep).at(-2)?.match(UUID)?.[0] ?? null;
}

function readPrefix(path: string, bytes: number): string {
	const fd = openSync(path, "r");
	try {
		const buf = Buffer.alloc(bytes);
		const n = readSync(fd, buf, 0, bytes, 0);
		return buf.subarray(0, n).toString("utf8");
	} finally {
		closeSync(fd);
	}
}

function parseSessionHead(text: string): { id?: string; cwd?: string; additional: string[] } | null {
	for (const line of text.split("\n")) {
		if (!line) continue;
		let row: unknown;
		try {
			row = JSON.parse(line);
		} catch {
			continue;
		}
		if (!row || typeof row !== "object") continue;
		const record = row as Record<string, unknown>;
		if (record.type !== "session") continue;
		const additional = Array.isArray(record.additionalDirectories)
			? record.additionalDirectories.filter((dir): dir is string => typeof dir === "string")
			: [];
		return {
			id: typeof record.id === "string" ? record.id : undefined,
			cwd: typeof record.cwd === "string" ? record.cwd : undefined,
			additional,
		};
	}
	return null;
}

async function sessionRecords(home: string): Promise<SessionRecord[]> {
	const root = join(home, ".omp", "agent", "sessions");
	const paths = await filesNamed(root, ".jsonl");
	return mapLimit(paths, 32, async file => {
		const info = await stat(file);
		const head = parseSessionHead(readPrefix(file, 16_384));
		return {
			id: head?.id ?? idFromName(file) ?? file,
			cwd: head?.cwd ?? null,
			additional: head?.additional ?? [],
			mtime: info.mtimeMs,
			file,
		};
	});
}

function mentions(text: string, path: string): boolean {
	let from = 0;
	while (from <= text.length) {
		const at = text.indexOf(path, from);
		if (at < 0) return false;
		const next = text[at + path.length];
		if (next === undefined || "/\"' \n\t\\),]:;&|".includes(next)) return true;
		from = at + path.length;
	}
	return false;
}

const EDIT_TARGET = /^\[([^\]\n#]+)#/gm;

/** The directories and commands a tool call acts on: path-like arguments, a shell's cwd and command, and edit-patch file headers. */
function callTargets(args: unknown): string[] {
	if (!args || typeof args !== "object") return [];
	const targets: string[] = [];
	for (const key of ["path", "cwd", "command"] as const) {
		if (key in args) {
			const value: unknown = (args as Record<string, unknown>)[key];
			if (typeof value === "string") targets.push(value);
		}
	}
	if ("input" in args && typeof args.input === "string") {
		for (const match of args.input.matchAll(EDIT_TARGET)) targets.push(match[1]);
	}
	return targets;
}

/**
 * What a session did, as text to search for worktree paths: the targets of its tool calls, with `~/` expanded.
 * Messages and tool results are left out, since they quote paths a session only listed, read about, or was told about.
 */
function actedText(raw: string, home: string): string {
	const targets: string[] = [];
	for (const line of raw.split("\n")) {
		if (!line.includes("\"toolCall\"")) continue;
		let row: unknown;
		try {
			row = JSON.parse(line);
		} catch {
			continue;
		}
		if (!row || typeof row !== "object" || !("message" in row)) continue;
		const message = row.message;
		if (!message || typeof message !== "object" || !("content" in message) || !Array.isArray(message.content)) continue;
		for (const part of message.content) {
			if (part && typeof part === "object" && "type" in part && part.type === "toolCall" && "arguments" in part) {
				targets.push(...callTargets(part.arguments));
			}
		}
	}
	return targets.join("\n").replaceAll("~/", `${home}/`);
}

/** Bun's WebSocket takes headers; the DOM types the project also loads declare only the browser's constructor. */
const BunWebSocket = WebSocket as unknown as new (url: string, options: Bun.WebSocketOptions) => WebSocket;

interface DashboardView {
	hosts: { sessionId: string; cwd: string }[];
	past: { sessionId: string; cwd: string; modifiedAt: number }[];
	pins: string[];
	error: string | null;
}

async function dashboardView(url: string, token: string): Promise<DashboardView> {
	const origin = new URL(url).origin;
	const socketUrl = `${origin.replace(/^http/, "ws")}/ws`;
	const hosts: DashboardView["hosts"] = [];
	const past: DashboardView["past"] = [];
	let pins: string[] | null = null;
	let error: string | null = null;
	let sawRoster = false;
	let sawPast = false;
	await new Promise<void>((resolve, reject) => {
		const timer = setTimeout(() => finish(new Error("dashboard socket timed out")), 8_000);
		// The dashboard reads the socket's token from the `bearer.<token>` subprotocol; it no longer accepts the cookie.
		const ws = new BunWebSocket(socketUrl, { protocols: ["omp-agents", `bearer.${token}`], headers: { Origin: origin } });
		const finish = (err?: Error): void => {
			clearTimeout(timer);
			ws.close();
			if (err) reject(err);
			else resolve();
		};
		ws.addEventListener("error", () => finish(new Error("dashboard socket failed")));
		ws.addEventListener("message", event => {
			let msg: unknown;
			try {
				msg = JSON.parse(String(event.data));
			} catch {
				return;
			}
			if (!msg || typeof msg !== "object") return;
			const record = msg as Record<string, unknown>;
			if (record.t === "roster") {
				sawRoster = true;
				error = typeof record.error === "string" ? record.error : null;
				if (Array.isArray(record.hosts)) {
					for (const host of record.hosts) {
						if (!host || typeof host !== "object") continue;
						const row = host as Record<string, unknown>;
						if (typeof row.sessionId === "string" && typeof row.cwd === "string") hosts.push({ sessionId: row.sessionId, cwd: row.cwd });
					}
				}
			} else if (record.t === "past" && Array.isArray(record.sessions)) {
				sawPast = true;
				for (const session of record.sessions) {
					if (!session || typeof session !== "object") continue;
					const row = session as Record<string, unknown>;
					if (typeof row.sessionId === "string" && typeof row.cwd === "string" && typeof row.modifiedAt === "number") {
						past.push({ sessionId: row.sessionId, cwd: row.cwd, modifiedAt: row.modifiedAt });
					}
				}
			} else if (record.t === "pins" && Array.isArray(record.sessionIds)) {
				pins = record.sessionIds.filter((id): id is string => typeof id === "string");
			}
			if (sawRoster && sawPast && pins) finish();
		});
	});
	if (!sawRoster || !sawPast) throw new Error("dashboard did not send the session list");
	if (!pins) throw new Error("dashboard did not send the pinned sessions");
	return { hosts, past, pins, error };
}

function processCwds(): { command: string; cwd: string }[] {
	const result = spawnSync("lsof", ["-a", "-d", "cwd", "-F", "pcn"], { encoding: "utf8", env: ENV });
	if (result.error) throw result.error;
	if ((result.status ?? 1) !== 0) throw new Error(result.stderr.trim() || `lsof exited ${result.status}`);
	const rows: { command: string; cwd: string }[] = [];
	let command = "";
	for (const line of result.stdout.split("\n")) {
		if (line.startsWith("p")) command = "";
		else if (line.startsWith("c")) command = line.slice(1);
		else if (line.startsWith("n") && command) rows.push({ command, cwd: line.slice(1) });
	}
	return rows;
}

function fileUri(value: string): string | null {
	if (value.startsWith("file://")) {
		try {
			return decodeURIComponent(new URL(value).pathname);
		} catch {
			return null;
		}
	}
	return value.startsWith("/") ? value : null;
}

function collectOpenPaths(node: unknown, into: string[]): void {
	if (Array.isArray(node)) {
		for (const item of node) collectOpenPaths(item, into);
		return;
	}
	if (!node || typeof node !== "object") return;
	const record = node as Record<string, unknown>;
	for (const key of ["folder", "folderUri"]) {
		if (typeof record[key] === "string") into.push(record[key]);
	}
	if (typeof record.workspace === "string") into.push(record.workspace);
	for (const value of Object.values(record)) if (value && typeof value === "object") collectOpenPaths(value, into);
}

/** Where Cursor keeps its user state on this platform. */
function cursorUserDir(home: string): string {
	if (process.platform === "darwin") return join(home, "Library", "Application Support", "Cursor", "User");
	if (process.platform === "win32") return join(process.env.APPDATA ?? join(home, "AppData", "Roaming"), "Cursor", "User");
	return join(process.env.XDG_CONFIG_HOME || join(home, ".config"), "Cursor", "User");
}

async function cursorSignals(home: string, roots: string[], holds: Record<string, string[]>, activity: Record<string, number>, fatal: string[]): Promise<void> {
	const user = cursorUserDir(home);
	let exists = true;
	try {
		await stat(user);
	} catch {
		exists = false;
	}
	if (!exists) return;
	const storagePath = join(user, "globalStorage", "storage.json");
	let storage: unknown;
	try {
		storage = JSON.parse(await readFile(storagePath, "utf8"));
	} catch (err) {
		fatal.push(`Cursor window list is unreadable: ${message(err)}`);
		return;
	}
	const opened: string[] = [];
	collectOpenPaths((storage as { windowsState?: unknown }).windowsState, opened);
	for (const value of opened) {
		const path = fileUri(value);
		if (!path) continue;
		if (path.endsWith(".code-workspace")) {
			try {
				const workspace = JSON.parse(await readFile(path, "utf8")) as { folders?: { path?: string }[] };
				for (const folder of workspace.folders ?? []) {
					if (typeof folder.path !== "string") continue;
					const resolved = folder.path.startsWith("/") ? folder.path : join(path, "..", folder.path);
					const root = matchRoot(roots, resolved);
					if (root) hold(holds, root, "open in Cursor");
				}
			} catch (err) {
				fatal.push(`open Cursor workspace is unreadable: ${message(err)}`);
			}
			continue;
		}
		const root = matchRoot(roots, path);
		if (root) hold(holds, root, "open in Cursor");
	}
	const storageRoot = join(user, "workspaceStorage");
	let dirs: string[] = [];
	try {
		dirs = await readdir(storageRoot);
	} catch (err) {
		fatal.push(`Cursor workspace storage is unreadable: ${message(err)}`);
		return;
	}
	for (const dir of dirs) {
		const folder = join(storageRoot, dir);
		try {
			const meta = JSON.parse(await readFile(join(folder, "workspace.json"), "utf8")) as { folder?: string; workspace?: string };
			const raw = meta.folder ?? meta.workspace;
			if (typeof raw !== "string") continue;
			const path = fileUri(raw);
			if (!path || path.endsWith(".code-workspace")) continue;
			const root = matchRoot(roots, path);
			if (!root) continue;
			bump(activity, root, (await stat(folder)).mtimeMs);
		} catch {
			// A workspace without a folder mapping is not evidence about these worktrees.
		}
	}
	const projects = join(home, ".cursor", "projects");
	for (const root of roots) {
		const slug = canonical(root).replace(/^\//, "").replaceAll("/", "-");
		const dir = join(projects, slug);
		try {
			await stat(dir);
		} catch {
			continue;
		}
		try {
			bump(activity, root, await newest(dir));
		} catch (err) {
			hold(holds, root, `Cursor project history is unreadable: ${message(err)}`);
		}
	}
}

const WALK_SKIP = new Set(["node_modules", "dist", "build", "out", ".next", "target", "vendor", ".git", ".cache", ".turbo", "coverage"]);

async function newest(dir: string): Promise<number> {
	let max = 0;
	const stack = [dir];
	while (stack.length > 0) {
		const current = stack.pop()!;
		const info = await stat(current);
		if (info.mtimeMs > max) max = info.mtimeMs;
		if (!info.isDirectory()) continue;
		const entries = await readdir(current, { withFileTypes: true });
		for (const entry of entries) {
			if (entry.isSymbolicLink() || WALK_SKIP.has(entry.name)) continue;
			stack.push(join(current, entry.name));
		}
	}
	return max;
}

export async function collectProtection(worktrees: string[], options: ProtectionOptions = {}): Promise<ProtectionSnapshot> {
	const home = options.home ?? homedir();
	const configDir = options.configDir ?? join(process.env.XDG_CONFIG_HOME || join(home, ".config"), "omp-agents");
	const dashboardUrl = options.dashboardUrl ?? "http://127.0.0.1:4317";
	const roots = [...new Set(worktrees.map(canonical))];
	const holds: Record<string, string[]> = {};
	const lastActivity: Record<string, number> = {};
	const fatal: string[] = [];
	const cutoff = Date.now() - 72 * 60 * 60 * 1000;

	const sessionsPromise = sessionRecords(home).catch((err: unknown) => {
		fatal.push(`omp session transcripts are unreadable: ${message(err)}`);
		return [] as SessionRecord[];
	});
	const dashboardPromise = (async () => {
		const token = (await readFile(join(configDir, "token"), "utf8")).trim();
		return dashboardView(dashboardUrl, token);
	})().catch((err: unknown) => {
		fatal.push(`live omp sessions are unreadable: ${message(err)}`);
		return null;
	});
	const processesPromise = Promise.resolve()
		.then(processCwds)
		.catch((err: unknown) => {
			fatal.push(`process working directories are unreadable: ${message(err)}`);
			return null;
		});

	const [sessions, dashboard, processes] = await Promise.all([sessionsPromise, dashboardPromise, processesPromise]);
	const pins = dashboard?.pins ?? null;
	await cursorSignals(home, roots, holds, lastActivity, fatal);

	const byId = new Map<string, SessionRecord>();
	for (const session of sessions) {
		const prev = byId.get(session.id);
		if (!prev || session.mtime > prev.mtime) byId.set(session.id, session);
		for (const dir of [session.cwd, ...session.additional]) {
			if (!dir) continue;
			const root = matchRoot(roots, dir);
			if (root) bump(lastActivity, root, session.mtime);
		}
	}
	if (dashboard?.error) fatal.push(`live omp roster is incomplete: ${dashboard.error}`);
	const live = new Set<string>();
	for (const host of dashboard?.hosts ?? []) {
		live.add(host.sessionId);
		const root = matchRoot(roots, host.cwd);
		if (root) hold(holds, root, "live omp session");
		const session = byId.get(host.sessionId);
		if (session?.cwd) {
			const fromFile = matchRoot(roots, session.cwd);
			if (fromFile) hold(holds, fromFile, "live omp session");
		}
	}
	for (const session of dashboard?.past ?? []) {
		const root = matchRoot(roots, session.cwd);
		if (root) bump(lastActivity, root, session.modifiedAt);
		if (!byId.has(session.sessionId)) {
			byId.set(session.sessionId, { id: session.sessionId, cwd: session.cwd, additional: [], mtime: session.modifiedAt, file: "" });
		}
	}
	const users = new Map<string, Map<string, number>>();
	for (const row of processes ?? []) {
		if (row.cwd === "/" || row.cwd === home) continue;
		const root = matchRoot(roots, row.cwd);
		if (!root) continue;
		const counts = users.get(root) ?? new Map<string, number>();
		counts.set(row.command, (counts.get(row.command) ?? 0) + 1);
		users.set(root, counts);
	}
	for (const [root, counts] of users) {
		const names = [...counts.entries()].map(([command, count]) => (count > 1 ? `${command} (${count})` : command));
		hold(holds, root, `in use by ${names.slice(0, 6).join(", ")}${names.length > 6 ? `, and ${names.length - 6} more` : ""}`);
	}
	if (pins) {
		for (const id of pins) {
			const session = byId.get(id);
			if (!session) {
				fatal.push(`pinned session ${id} has no workspace`);
				continue;
			}
			for (const dir of [session.cwd, ...session.additional]) {
				if (!dir) continue;
				const root = matchRoot(roots, dir);
				if (root) hold(holds, root, "pinned omp session");
			}
			if (session.file) {
				const text = actedText(await readFile(session.file, "utf8").catch(() => ""), home);
				for (const root of roots) if (mentions(text, root)) hold(holds, root, "pinned omp session");
			}
		}
	}
	const interesting = sessions.filter(session => session.mtime >= cutoff || live.has(session.id) || pins?.includes(session.id));
	await mapLimit(interesting, 8, async session => {
		if (!session.file) return;
		let text = "";
		try {
			text = actedText(await readFile(session.file, "utf8"), home);
		} catch (err) {
			if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
			fatal.push(`session transcript is unreadable: ${message(err)}`);
			return;
		}
		const active = live.has(session.id) || pins?.includes(session.id) === true;
		for (const root of roots) {
			if (!mentions(text, root)) continue;
			bump(lastActivity, root, session.mtime);
			if (active) hold(holds, root, live.has(session.id) ? "live omp session" : "pinned omp session");
		}
	});
	for (const root of roots) {
		holds[root] ??= [];
		if (lastActivity[root] === undefined) delete lastActivity[root];
	}
	return { holds, lastActivity, fatal };
}
