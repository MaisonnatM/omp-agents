/**
 * Slim omp sessions idle for more than 3 days instead of deleting them: the conversation stays readable by agents
 * (prompts, replies, reasoning text, tool calls, tool output), the bulk goes:
 * - tool results' `details` (UI render data the text already holds), and the middle of tool output over 24 KB;
 * - `session_init`'s system prompt and tool schemas (the same boilerplate in every subagent);
 * - `tool_execution_start` copies of tool-call arguments, and the body of boilerplate notices;
 * - the middle of artifact logs over 64 KB.
 * Lines are rewritten, never removed, so each entry's parent chain holds. Mtimes are kept, so idle time is unchanged.
 * Idle time is the newest mtime across a session's files; a session whose files a live process holds open is kept.
 * Then every file of those sessions is stored with APFS transparent compression through afsctool (-70 % measured), so
 * omp, the dashboard and agents still read plain files. `omp gc --compress` would do this, but its `ditto --hfsCompression`
 * stores files uncompressed on macOS 27.0, so its probe fails and it compresses nothing. Without afsctool, as on Linux,
 * sessions are slimmed and left uncompressed.
 * Dry-run is the default; --apply rewrites and compresses. Run `omp gc --strip` first: its rewrite drops the compression.
 */
import { existsSync } from "node:fs";
import { readdir, realpath, rename, stat, utimes, writeFile, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const DAY = 24 * 60 * 60 * 1000;
const MAX_IDLE_MS = 3 * DAY;
const TOOL_TEXT_MAX = 24 * 1024;
const LOG_MAX = 64 * 1024;
const NOTICE_MAX = 300;
/** Context notices whose body is the same boilerplate in every session. */
const BOILERPLATE = new Set(["tool-command-mount-notice", "mcp-instructions-notice", "skill-prompt", "omp-agents.project-memory", "omp-agents.project"]);
const INIT_BULK = ["systemPrompt", "tools", "mountedTools", "outputSchema"];
const SESSIONS_DIR = join(process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".omp", "agent"), "sessions");
const SESSION_ENTRY = /^\.?(\d{4}-\d{2}-\d{2}T[\d-]+Z_[\da-f-]+)(?:\.jsonl(?:\..+)?)?$/;
/** `run.ts` puts Homebrew's folders on the PATH; `lsof` sits in `/usr/sbin` on macOS, which a bare PATH can lack. */
const AFSCTOOL = Bun.which("afsctool");
const LSOF = Bun.which("lsof", { PATH: [process.env.PATH, "/usr/sbin", "/usr/bin"].filter(Boolean).join(":") });

/** `entries` are the session's top-level names (transcript, artifacts dir, lock sidecars); `paths` every file under them. */
interface Session { stem: string; entries: string[]; paths: string[]; lastActivity: number }

async function walk(path: string, files: string[]): Promise<number> {
	const info = await stat(path);
	if (!info.isDirectory()) { files.push(path); return info.mtimeMs; }
	// Only files count: slimming renames files into place, which bumps their directory's mtime.
	let newest = 0;
	for (const entry of await readdir(path)) newest = Math.max(newest, await walk(join(path, entry), files));
	return newest;
}

async function sessionsIn(bucket: string): Promise<Session[]> {
	const byStem = new Map<string, Session>();
	for (const name of await readdir(bucket)) {
		const stem = SESSION_ENTRY.exec(name)?.[1];
		if (!stem) continue;
		const session = byStem.get(stem) ?? { stem, entries: [], paths: [], lastActivity: 0 };
		const path = join(bucket, name);
		session.entries.push(path);
		session.lastActivity = Math.max(session.lastActivity, await walk(path, session.paths));
		byStem.set(stem, session);
	}
	return [...byStem.values()];
}

/** Paths among `paths` that some process holds open; omp keeps a flock on the owner lock while a session lives. */
async function openPaths(paths: string[]): Promise<Set<string>> {
	const open = new Set<string>();
	// Batches keep the argument list under the OS limit.
	if (!LSOF) throw new Error("lsof is not installed, so no session can be told idle; none was slimmed");
	for (let start = 0; start < paths.length; start += 500) {
		const proc = Bun.spawn([LSOF, "-F", "n", "--", ...paths.slice(start, start + 500)], { stdout: "pipe", stderr: "ignore" });
		const [out, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
		// lsof exits 1 when none of the files is open, and also on a real failure, which an empty output cannot tell apart.
		if (code > 1) throw new Error(`lsof exited ${code}`);
		for (const line of out.split("\n")) if (line.startsWith("n")) open.add(line.slice(1));
	}
	return open;
}

const CLIPPED = "chars removed by session slimming";
/** Keeps the head and tail of `text`; a text clipped before stays as it is, so a second run changes nothing. */
const clip = (text: string, max: number): string =>
	text.length <= max || text.includes(CLIPPED) ? text : `${text.slice(0, max * 2 / 3)}\n[… ${text.length - max} ${CLIPPED} …]\n${text.slice(-max / 3)}`;

/** The slimmed entry, or null when it has nothing to remove. */
function slimEntry(entry: Record<string, any>): Record<string, any> | null {
	let changed = false;
	const message = entry.message;
	if (message?.role === "toolResult") {
		if ("details" in message) { delete message.details; changed = true; }
		for (const part of Array.isArray(message.content) ? message.content : []) {
			if (part?.type === "text" && typeof part.text === "string" && part.text.length > TOOL_TEXT_MAX) { part.text = clip(part.text, TOOL_TEXT_MAX); changed = true; }
		}
	}
	if (entry.type === "session_init") for (const key of INIT_BULK) if (key in entry) { delete entry[key]; changed = true; }
	if (entry.type === "custom" && entry.customType === "tool_execution_start" && "data" in entry) { delete entry.data; changed = true; }
	if (entry.type === "custom_message" && BOILERPLATE.has(entry.customType)) {
		if (typeof entry.content === "string" && entry.content.length > NOTICE_MAX) { entry.content = clip(entry.content, NOTICE_MAX); changed = true; }
		if ("details" in entry) { delete entry.details; changed = true; }
	}
	return changed ? entry : null;
}

function slimJsonl(text: string): string | null {
	let changed = false;
	const lines = text.split("\n").map(line => {
		if (!line.includes('"details"') && !line.includes('"session_init"') && !line.includes('"custom') && line.length <= TOOL_TEXT_MAX) return line;
		let entry: Record<string, any>;
		try { entry = JSON.parse(line); } catch { return line; }
		const slim = slimEntry(entry);
		if (!slim) return line;
		changed = true;
		return JSON.stringify(slim);
	});
	return changed ? lines.join("\n") : null;
}

/** Rewrites `path` through a sibling temp file, keeping its mode and times; returns the bytes saved. */
async function slimFile(path: string, apply: boolean): Promise<number> {
	let next: string | null;
	if (path.endsWith(".jsonl")) next = slimJsonl(await readFile(path, "utf8"));
	else if (path.endsWith(".log")) {
		const info = await stat(path);
		next = info.size > LOG_MAX ? clip(await readFile(path, "utf8"), LOG_MAX) : null;
	} else return 0;
	if (next === null) return 0;
	const info = await stat(path);
	const saved = info.size - Buffer.byteLength(next);
	if (saved <= 0) return 0;
	if (apply) {
		const temp = `${path}.slim-tmp`;
		await writeFile(temp, next, { mode: info.mode & 0o7777 });
		await utimes(temp, info.atime, info.mtime);
		await rename(temp, path);
	}
	return saved;
}

const megabytes = (bytes: number): string => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

async function allocated(paths: string[]): Promise<number> {
	let total = 0;
	for (const path of paths) total += (await stat(path)).blocks * 512;
	return total;
}

/** Stores `paths` APFS-compressed in place with afsctool, which keeps mtimes and skips files already compressed. Returns bytes freed. */
async function compress(afsctool: string, paths: string[]): Promise<number> {
	const before = await allocated(paths);
	for (let start = 0; start < paths.length; start += 200) {
		const proc = Bun.spawn([afsctool, "-c", "-9", ...paths.slice(start, start + 200)], { stdout: "ignore", stderr: "pipe" });
		const [err, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited]);
		if (code !== 0) throw new Error(`afsctool exited ${code}: ${err.trim()}`);
	}
	return before - await allocated(paths);
}

async function main(): Promise<void> {
	const apply = process.argv.includes("--apply");
	if (!existsSync(SESSIONS_DIR)) {
		console.log(`no omp sessions in ${SESSIONS_DIR} yet`);
		return;
	}
	/** Canonical, since lsof reports resolved paths: `/var/...` reads back as `/private/var/...`. */
	const SESSIONS = await realpath(SESSIONS_DIR);
	const now = Date.now();
	const stale: Session[] = [];
	for (const bucket of await readdir(SESSIONS)) {
		const dir = join(SESSIONS, bucket);
		if (!(await stat(dir)).isDirectory()) continue;
		for (const session of await sessionsIn(dir)) if (now - session.lastActivity > MAX_IDLE_MS) stale.push(session);
	}
	const held = await openPaths(stale.flatMap(session => session.entries.filter(path => !path.endsWith(session.stem))));
	const idle = stale.filter(session => !session.entries.some(path => held.has(path)));

	let total = 0;
	let touched = 0;
	for (const session of idle) {
		let saved = 0;
		for (const path of session.paths) saved += await slimFile(path, apply);
		if (saved === 0) continue;
		touched++;
		total += saved;
		console.log(`${apply ? "slimmed" : "would slim"} ${session.stem} (-${megabytes(saved)})`);
	}
	console.log(`${apply ? "slimmed" : "would slim"} ${touched} of ${idle.length} idle sessions, ${megabytes(total)} saved; kept ${stale.length - idle.length} open in a live process`);
	if (!apply) return;
	if (AFSCTOOL) console.log(`compressed idle sessions: ${megabytes(await compress(AFSCTOOL, idle.flatMap(session => session.paths)))} freed on disk`);
	else console.log("afsctool is not installed: idle sessions stay uncompressed");
}

await main();
