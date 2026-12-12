/**
 * Each transcript's fold checkpoint, kept across server restarts in one SQLite file, so a server that starts reads only
 * what each transcript gained since the last one stopped. A checkpoint holds for the code that saved it: each row
 * names the version of the fold code, a hash of the fold modules' compiled code, and a row of another version is never resumed from.
 * The same file keeps which workspace each session directory counted in, so a server that starts lists the sessions before git answers again.
 */
import { Database } from "bun:sqlite";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { basename, dirname } from "node:path";
import { errorText } from "./json";
import type { FoldCheckpoint } from "./line-reader";

/** The table's layout; a file that records another one is emptied. */
const SCHEMA_VERSION = 1;
const SCHEMA = `
CREATE TABLE IF NOT EXISTS folds (
	path TEXT NOT NULL,
	code TEXT NOT NULL,
	offset INTEGER NOT NULL,
	head TEXT NOT NULL,
	tail TEXT NOT NULL,
	fold TEXT NOT NULL,
	saved_at INTEGER NOT NULL,
	PRIMARY KEY (path, code)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS workspaces (
	cwd TEXT PRIMARY KEY,
	workspace TEXT
) WITHOUT ROWID;
`;
/** How long a row that another version of the code saved stays, so a server of that version running beside this one, such as a smoke run of a branch, keeps its own. */
const OTHER_CODE_KEPT_MS = 24 * 60 * 60 * 1000;

interface Row {
	path: string;
	offset: number;
	head: string;
	tail: string;
	fold: string;
}

/**
 * A hash of the compiled code of `modules`, the code a fold runs, so an edit to a comment or a type keeps the
 * checkpoints, and an edit to any other module, even one they import, keeps them too. `null` when one cannot be read.
 */
export function foldCode(modules: readonly string[]): string | null {
	const transpiler = new Bun.Transpiler({ loader: "ts", minifyWhitespace: true });
	const hash = new Bun.CryptoHasher("sha256");
	try {
		for (const file of modules) hash.update(basename(file)).update(transpiler.transformSync(readFileSync(file, "utf8")));
	} catch {
		return null;
	}
	return hash.digest("hex");
}

/** The transcripts' fold checkpoints in SQLite file `file`. A missing, unreadable, or corrupt file reads as empty, which reads every transcript whole. */
export class FoldCheckpoints {
	readonly #file: string;
	#code: (() => string | null) | string | null;
	#db: Database | null = null;
	/** Opened, or found unusable: once either, it is not opened again. */
	#opened = false;
	/** The rows of this code's version, until each is taken or the first write. */
	#rows: Map<string, Row> | null = null;
	/** The paths this code's version has a row for. */
	readonly #saved = new Set<string>();

	/** `code`: the version of the fold code, as {@link foldCode} computes it, asked for once on first use; `null` keeps nothing. */
	constructor(file: string, code: () => string | null) {
		this.#file = file;
		this.#code = code;
	}

	/** Hands over the checkpoint saved for transcript `path` once; the first call reads every row. */
	take(path: string): FoldCheckpoint | undefined {
		this.#rows ??= this.#load();
		const row = this.#rows.get(path);
		if (!row) return undefined;
		this.#rows.delete(path);
		try {
			return { offset: row.offset, head: row.head, tail: row.tail, fold: JSON.parse(row.fold) };
		} catch {
			return undefined;
		}
	}

	/**
	 * In one transaction, saves each of `changed`, and deletes the rows of each path not in `live`, so the file holds only
	 * listed transcripts. A failed write is logged and dropped.
	 */
	write(changed: readonly [path: string, checkpoint: FoldCheckpoint][], live: ReadonlySet<string>): void {
		this.#rows ??= this.#load();
		this.#rows.clear();
		const db = this.#open();
		const code = this.#version();
		if (!db || code === null) return;
		const now = Date.now();
		const gone = [...this.#saved].filter(path => !live.has(path));
		try {
			db.transaction(() => {
				const upsert = db.query("INSERT OR REPLACE INTO folds (path, code, offset, head, tail, fold, saved_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
				for (const [path, { offset, head, tail, fold }] of changed) upsert.run(path, code, offset, head, tail, JSON.stringify(fold), now);
				const remove = db.query("DELETE FROM folds WHERE path = ?");
				for (const path of gone) remove.run(path);
				db.run("DELETE FROM folds WHERE code != ? AND saved_at < ?", [code, now - OTHER_CODE_KEPT_MS]);
			})();
		} catch (err) {
			console.warn(`omp-agents: could not save the transcripts' read positions to ${this.#file}: ${errorText(err)}`);
			return;
		}
		for (const [path] of changed) this.#saved.add(path);
		for (const path of gone) this.#saved.delete(path);
	}

	/** Which workspace each session directory counted in when last saved, as its directory, `null` for one that counted in itself; none when the file is unusable, which is then started over. */
	workspaces(): Map<string, string | null> {
		const db = this.#open();
		if (!db) return new Map();
		try {
			return new Map(db.query<{ cwd: string; workspace: string | null }, []>("SELECT cwd, workspace FROM workspaces").all().map(row => [row.cwd, row.workspace]));
		} catch (err) {
			this.#startOver(err);
			return new Map();
		}
	}

	/** Replaces the saved workspaces with `placed`, as {@link workspaces} reads them. A failed write is logged and dropped. */
	writeWorkspaces(placed: ReadonlyMap<string, string | null>): void {
		const db = this.#open();
		if (!db) return;
		try {
			db.transaction(() => {
				db.run("DELETE FROM workspaces");
				const insert = db.query("INSERT INTO workspaces (cwd, workspace) VALUES (?, ?)");
				for (const [cwd, workspace] of placed) insert.run(cwd, workspace);
			})();
		} catch (err) {
			console.warn(`omp-agents: could not save the session directories' workspaces to ${this.#file}: ${errorText(err)}`);
		}
	}

	/** Every row of this code's version, by path; none when the file is unusable, which is then started over. */
	#load(): Map<string, Row> {
		const db = this.#open();
		const code = this.#version();
		if (!db || code === null) return new Map();
		try {
			const rows = db.query<Row, [string]>("SELECT path, offset, head, tail, fold FROM folds WHERE code = ?").all(code);
			for (const row of rows) this.#saved.add(row.path);
			return new Map(rows.map(row => [row.path, row]));
		} catch (err) {
			this.#startOver(err);
			return new Map();
		}
	}

	#version(): string | null {
		if (typeof this.#code === "function") this.#code = this.#code();
		return this.#code;
	}

	#open(): Database | null {
		if (this.#opened) return this.#db;
		this.#opened = true;
		try {
			this.#db = this.#connect();
		} catch (err) {
			this.#startOver(err);
		}
		return this.#db;
	}

	#connect(): Database {
		mkdirSync(dirname(this.#file), { recursive: true });
		const db = new Database(this.#file, { create: true });
		try {
			db.run("PRAGMA journal_mode = WAL");
			db.run("PRAGMA busy_timeout = 2000");
			const version = db.query<{ user_version: number }, []>("PRAGMA user_version").get()?.user_version;
			if (version !== SCHEMA_VERSION) {
				db.run("DROP TABLE IF EXISTS folds");
				db.run(`PRAGMA user_version = ${SCHEMA_VERSION}`);
			}
			db.run(SCHEMA);
			return db;
		} catch (err) {
			db.close();
			throw err;
		}
	}

	/** The file could not be read, such as a corrupt one: log it, delete it, and start a new one, or keep nothing when that fails too. */
	#startOver(err: unknown): void {
		console.warn(`omp-agents: ${this.#file} could not be read, so every transcript is read whole: ${errorText(err)}`);
		this.#db?.close();
		this.#db = null;
		this.#saved.clear();
		try {
			// Windows refuses to delete a file another program, or a handle not yet released, has open.
			for (const suffix of ["", "-wal", "-shm"]) rmSync(`${this.#file}${suffix}`, { force: true });
			this.#db = this.#connect();
		} catch (again) {
			console.warn(`omp-agents: could not start ${this.#file} over, so the transcripts' read positions are not kept: ${errorText(again)}`);
		}
	}
}
