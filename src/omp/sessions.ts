/** omp's session files: listing them, renaming one, copying one's history into a thread, and reading whether a process left one mid-turn. */
import { rm, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import { isObject } from "../json";
import { oneLine } from "../session-entries";
import type { SessionSource } from "../shared/sessions";
import { promptAuthor } from "../shared/transcript";
import { isUserPrompt } from "../transcript";
import { dirs, exitDiagnostics, listing, loader, sessionEntries, sessionManager, storage } from "./modules";
import type { FileEntry, SessionInfo } from "./module-types/session";

/** omp's sessions root: one directory per working directory, each holding `<time>_<id>.jsonl` files. */
export const sessionsDir: string = dirs.getSessionsDir();

/** A session file on disk, newest first in {@link listSessionFiles}. Claude Code's and Codex's readers list theirs in this shape too. */
export interface SavedSession {
	id: string;
	path: string;
	source: SessionSource;
	cwd: string;
	/** The session's title, else its first prompt as one line. */
	title: string | null;
	modifiedAt: number;
	/** When the conversation last had a message, else {@link modifiedAt}: titles and extension entries also write the file. */
	lastMessageAt: number;
	/** A 0-turn stub, which omp's own picker hides. */
	empty: boolean;
	/** omp's only: the id of the session whose conversation this file goes on with, in a new file (header `continuationOf`). */
	continuationOf?: string;
	/** omp's only: the session file this one was forked from (header `parentSession` when it names a file). */
	forkOf?: string;
	/** omp's only: the session's first prompt, which a fork copies from the file it was forked from. */
	firstPrompt?: string;
}

/** The title a session's first prompt gives it: the user's as one line, none for the dashboard's. */
function firstTitle(firstMessage: string): string | null {
	// omp writes this placeholder when the prefix it scans holds no user text.
	if (!firstMessage || firstMessage === "(no messages)") return null;
	return promptAuthor(firstMessage).kind === "user" ? oneLine(firstMessage) : null;
}

/** How much of a file's end {@link lastMessageAt} reads first, before it falls back to the whole file. */
const TAIL_BYTES = 64 * 1024;

/** The time of the last message line in `text`, or `null` when it holds none. */
function lastMessageIn(text: string): number | null {
	const lines = text.split("\n");
	for (let at = lines.length - 1; at >= 0; at--) {
		const line = lines[at];
		if (!line.startsWith('{"type":"message"')) continue;
		let entry: unknown;
		try {
			entry = JSON.parse(line);
		} catch {
			continue; // The tail cut this line in half.
		}
		if (entry && typeof entry === "object" && "timestamp" in entry && typeof entry.timestamp === "string") {
			const time = Date.parse(entry.timestamp);
			if (!Number.isNaN(time)) return time;
		}
	}
	return null;
}

/** Each file's last message time, kept while the file's size and mtime stay the same. */
const lastMessages = new Map<string, { stamp: string; at: number | null }>();

/**
 * When the session last had a message, else its file's mtime. omp also writes titles, labels, and extension entries
 * to the file, which move its mtime though nothing was said in the conversation.
 */
async function lastMessageAt(session: SessionInfo): Promise<number> {
	const modified = session.modified.getTime();
	const file = Bun.file(session.path);
	let size: number;
	try {
		size = (await file.stat()).size;
	} catch {
		return modified; // The file went away after the listing read it.
	}
	const stamp = `${modified}:${size}`;
	let cached = lastMessages.get(session.path);
	if (cached?.stamp !== stamp) {
		let at = lastMessageIn(await file.slice(Math.max(0, size - TAIL_BYTES), size).text());
		if (at === null && size > TAIL_BYTES) at = lastMessageIn(await file.slice(0, size).text());
		cached = { stamp, at };
		lastMessages.set(session.path, cached);
	}
	return cached.at ?? modified;
}

async function saved(session: SessionInfo): Promise<SavedSession> {
	return {
		id: session.id,
		path: session.path,
		source: "omp",
		cwd: session.cwd,
		title: session.title || firstTitle(session.firstMessage),
		modifiedAt: session.modified.getTime(),
		lastMessageAt: await lastMessageAt(session),
		empty: listing.isEmptySession(session),
		continuationOf: session.continuationOf,
		forkOf: session.parentSessionPath && isAbsolute(session.parentSessionPath) ? session.parentSessionPath : undefined,
		firstPrompt: session.firstMessage,
	};
}

/** Every session file under omp's sessions directory (or `root`, one directory per working directory). */
export async function listSessionFiles(root: string = sessionsDir): Promise<SavedSession[]> {
	return Promise.all((await listing.listAllSessions(new storage.FileSessionStorage(), root)).map(saved));
}

/**
 * The copy of `sessionFile`'s conversation that `omp --resume` opens, `null` when it is the file itself. omp goes on in a
 * sibling file with a new id when it cannot keep writing a session's file, such as while another omp process holds it.
 */
export async function continuationOf(sessionFile: string): Promise<SavedSession | null> {
	const continuation = await listing.findSessionContinuation(sessionFile);
	return continuation ? saved(continuation.session) : null;
}

/** omp's `.<file>.jsonl.lock` sidecars: on macOS a burst of writes to a session file can surface only as events for these. */
const SIDECAR = /^\.(.+\.jsonl)\.lock(?:\.os)?$/;

/**
 * The session file a watcher event at `changedPath` is about, or `null` for anything else.
 * Session files sit one directory below `root`; deeper files belong to subagents.
 */
export function sessionFileOf(changedPath: string, root: string): string | null {
	if (dirname(dirname(changedPath)) !== root) return null;
	const name = basename(changedPath);
	const file = name.startsWith(".") ? SIDECAR.exec(name)?.[1] : name;
	return file?.endsWith(".jsonl") ? join(dirname(changedPath), file) : null;
}

/** omp's file storage that sees one file in a directory, so that omp's own scan (and its cache) reads just that file. */
class OneFileStorage extends storage.FileSessionStorage {
	readonly #path: string;

	constructor(path: string) {
		super();
		this.#path = path;
	}

	override listFilesSync(): string[] {
		return [this.#path];
	}
}

/** One session file as {@link listSessionFiles} would list it; `null` when it is gone or no longer holds a session. */
export async function readSessionFile(path: string): Promise<SavedSession | null> {
	const [session] = await listing.listSessionsReadOnly(dirname(path), new OneFileStorage(path));
	return session ? saved(session) : null;
}

/**
 * The current native header of the session file at `path`, without the listing cache, bounded as omp's own header reader
 * is, including its session id, absolute cwd, and parent session link. `null` while the file has no header yet.
 */
export async function readSessionHeader(path: string): Promise<{ id: string; cwd: string | null; parentSession: string | null } | null> {
	let header: { id: string; cwd: string | null; parentSession: string | null } | null = null;
	await loader.visitEntriesFromFileStream(path, entry => {
		if (entry.type === "session" && typeof entry.id === "string") header = {
			id: entry.id,
			cwd: typeof entry.cwd === "string" && isAbsolute(entry.cwd) ? entry.cwd : null,
			parentSession: typeof entry.parentSession === "string" ? entry.parentSession : null,
		};
		return false;
	}, { maxRecords: 1, maxBytes: 1024 * 1024 });
	return header;
}

/**
 * Give the saved session at `path` `title` as the user's own, as omp's session picker does: under omp's lease on the
 * session, so it never writes beneath an omp process that holds the file, and refused while one does.
 */
export async function renameSessionFile(path: string, title: string, cwd: string): Promise<void> {
	// omp reads control characters as spaces and answers a blank title as it answers a held session, so it is refused first.
	if (!title.replace(/\p{Cc}/gu, "").trim()) throw new Error("omp kept the old title: a title needs a character other than spaces.");
	if ((await sessionManager.SessionManager.renameSessionTitle(path, title, { cwd })) === null) {
		throw new Error("This session is open in another omp window. Rename it there with /rename.");
	}
}

/**
 * Whether omp, opening `sessionFile`, would append an abort record because the process that
 * last held it exited mid-turn (omp's `switchSession`). Read-only.
 */
export async function endsMidTurn(sessionFile: string): Promise<boolean> {
	const entries = (await loader.loadEntriesFromFile(sessionFile)).filter(entry => entry.type !== "session");
	const byId = new Map(entries.map(entry => [entry.id, entry]));
	// omp checks the branch from the leaf it replays to, which a late usage entry can move off the last entry.
	const leafId = sessionEntries.resolveSessionLeafId(entries);
	const leaf = leafId === null ? undefined : byId.get(leafId);
	const branch: FileEntry[] = [];
	const seen = new Set<string>();
	for (let entry = leaf; entry && !seen.has(entry.id); entry = entry.parentId ? byId.get(entry.parentId) : undefined) {
		seen.add(entry.id);
		branch.push(entry);
	}
	// omp passes the session's model as the fallback; any model makes this answer cover every case omp repairs.
	const anyModel = { api: "", provider: "", model: "" };
	return exitDiagnostics.createInterruptedTurnAbortMessage(branch.reverse(), anyModel) !== undefined;
}

/** A thread's new session file: where it is, its session id, and the session id of the file it copied. */
export interface ThreadFile {
	path: string;
	sessionId: string;
	parentSessionId: string;
}

/**
 * Write a new omp session file beside `parentFile` holding that file's entries on the path from its root through entry
 * `anchorEntryId`, the reply a thread starts on, its last message. Its header names `parentFile` as its parent, as
 * the files omp branches do, and its title, as the user's own, is "Branch · " and the parent's title, as ChatGPT names a
 * branch. It copies only what `parentFile` holds now, so it works while that session's turn runs, and only reads
 * `parentFile`. `now` stamps the new file.
 */
export async function writeThreadFile(parentFile: string, anchorEntryId: string, now: Date = new Date()): Promise<ThreadFile> {
	const entries = await loader.loadEntriesFromFile(parentFile);
	const header = entries.find(entry => entry.type === "session");
	if (!header) throw new Error("the session file has no header yet");
	const byId = new Map(entries.filter(entry => entry.type !== "session").map(entry => [entry.id, entry]));
	const branch: FileEntry[] = [];
	const seen = new Set<string>();
	for (let entry = byId.get(anchorEntryId); entry && !seen.has(entry.id); entry = entry.parentId ? byId.get(entry.parentId) : undefined) {
		seen.add(entry.id);
		// A label marks an entry on the parent's tree, which the thread does not share.
		if (entry.type !== "label") branch.push(entry);
	}
	if (branch.length === 0) throw new Error("the reply is not in the session's file yet");
	const sessionId = Bun.randomUUIDv7();
	const timestamp = now.toISOString();
	const path = join(dirname(parentFile), `${timestamp.replace(/[:.]/g, "-")}_${sessionId}.jsonl`);
	const lines = [{ type: "session", version: header.version ?? 3, id: sessionId, timestamp, cwd: header.cwd, parentSession: parentFile }, ...branch.reverse()];
	await writeFile(path, `${lines.map(line => JSON.stringify(line)).join("\n")}\n`, { flag: "wx" });
	const parentTitle = (await readSessionFile(parentFile))?.title;
	try {
		await renameSessionFile(path, parentTitle ? `Branch · ${parentTitle}` : "Branch", typeof header.cwd === "string" ? header.cwd : dirname(parentFile));
	} catch (error) {
		// A copy no thread opens would list as a conversation of its own.
		await rm(path, { force: true });
		throw error;
	}
	return { path, sessionId, parentSessionId: header.id };
}

/** How many prompts thread file `path` holds after reply `anchorEntryId`, the last entry it copied: the user's prompts, not those omp adds itself. */
export async function threadReplies(path: string, anchorEntryId: string): Promise<number> {
	const entries = await loader.loadEntriesFromFile(path);
	const after = entries.slice(entries.findIndex(entry => entry.id === anchorEntryId) + 1);
	return after.filter(entry =>
		entry.type === "message" ? isObject(entry.message) && !entry.message.synthetic && isUserPrompt(entry.message) : entry.type === "custom_message" && isUserPrompt(entry),
	).length;
}
