import { dirname } from "node:path";
import { leftRequest } from "../left-request";
import { Conversations } from "../conversation-search";
import { FoldCheckpoints, foldCode } from "../fold-checkpoints";
import { CachedCheckouts } from "../git";
import { repoOf } from "../github";
import { continuationOf, type SavedSession } from "../omp/sessions";
import { displayPath } from "../paths";
import { branchPullRequest } from "../pull-requests";
import { SessionFactsIndex } from "../session-facts";
import type { SessionFormat } from "../session-format";
import { formatOf, SESSION_FORMATS } from "../session-formats";
import { type ConversationHit, type EndCause, endSleeps, type PastSession, type SessionFacts } from "../shared/sessions";

/**
 * The modules whose code folds a session's transcripts, whose version each saved checkpoint names: the scan, the
 * conversation fold, what they decode entries with, and the reader; not the index around them, nor what it asks git.
 */
const FOLD_SOURCES = ["../session-facts-scan", "../conversation-search", "../transcript", "../session-entries", "../work", "../line-reader"].map(module => Bun.resolveSync(module, import.meta.dir));

const sameSession = (a: SavedSession, b: SavedSession): boolean =>
	a.id === b.id &&
	a.cwd === b.cwd &&
	a.title === b.title &&
	a.modifiedAt === b.modifiedAt &&
	a.lastMessageAt === b.lastMessageAt &&
	a.empty === b.empty &&
	a.continuationOf === b.continuationOf &&
	a.forkOf === b.forkOf &&
	a.firstPrompt === b.firstPrompt;

/** The list's order: the file changed last first, then by path. */
const newestFirst = (a: SavedSession, b: SavedSession): number => b.modifiedAt - a.modifiedAt || b.path.localeCompare(a.path);

/** Whether two answers of `factsOf` are the same facts: each field keeps its identity until it changes. */
const sameFacts = (a: SessionFacts, b: SessionFacts): boolean =>
	a.pullRequests === b.pullRequests &&
	a.ship === b.ship &&
	a.land === b.land &&
	a.issues === b.issues &&
	a.arenas === b.arenas &&
	a.worktree === b.worktree &&
	a.branch === b.branch &&
	a.workspace === b.workspace &&
	a.gone === b.gone;

/** A past-list row and what it was built from. */
interface PastRow {
	saved: SavedSession;
	facts: SessionFacts;
	interrupted: boolean;
	row: PastSession;
}

export class SessionFiles {
	#byPath = new Map<string, SavedSession>();
	/** Newest first; rebuilt from {@link #byPath} when a refresh changed it. */
	#files: SavedSession[] = [];
	#byId = new Map<string, SavedSession>();
	/** Session files the watcher reported since the last refresh. */
	#touched = new Set<string>();
	/** Scans and refreshes run one after another, so a slow full scan never overwrites a newer single-file read. */
	#chain: Promise<unknown> = Promise.resolve();
	readonly #conversations: Conversations;
	/** Its read of each session's own file also folds that session's prompts and replies, for the conversation search. */
	readonly facts: SessionFactsIndex;
	/** The last past-list row of each listed file, rebuilt only when what it shows changed. */
	readonly #rows = new Map<string, PastRow>();
	/**
	 * The listed omp sessions whose conversation omp went on with in another file, which a resume opens instead: each one's
	 * path to its copy's. The past list leaves them out, unless the copy is itself left out as an `omp -p` run.
	 */
	#continued: ReadonlyMap<string, string> = new Map();
	readonly #formats: readonly SessionFormat[];

	/**
	 * `formats`: the agents whose session files it lists, omp's first. `checkpointsFile`: where each transcript's read is
	 * saved, so the next server resumes it instead of reading every transcript again; nothing is saved when `null`.
	 */
	constructor(formats: readonly SessionFormat[] = SESSION_FORMATS, checkpointsFile: string | null = null) {
		this.#formats = formats;
		this.#conversations = new Conversations(formats);
		const checkpoints = checkpointsFile === null ? null : new FoldCheckpoints(checkpointsFile, () => foldCode(FOLD_SOURCES));
		this.facts = new SessionFactsIndex(repoOf, new CachedCheckouts(), [this.#conversations], branchPullRequest, checkpoints);
	}

	/** The file of session `sessionId`, or `null` while it is not listed. */
	readonly pathOf = (sessionId: string): string | null => this.#byId.get(sessionId)?.path ?? null;

	/** Session `sessionId`'s listed file, or `null` while it is not listed. */
	readonly savedOf = (sessionId: string): SavedSession | null => this.#byId.get(sessionId) ?? null;

	/** The id of the listed session whose file session `sessionId`'s file forks, `null` when it forks none that is listed. */
	readonly forkOf = (sessionId: string): string | null => {
		const parent = this.#byId.get(sessionId)?.forkOf;
		return parent === undefined ? null : (this.#byPath.get(parent)?.id ?? null);
	};

	/**
	 * What the index knows of session `sessionId`: its pull requests, /ship stage, worktree, branch, and workspace.
	 * `cwd` is the directory a live session runs in now, which names its workspace; its file's directory when omitted.
	 */
	readonly factsOf = (sessionId: string, cwd?: string): SessionFacts => this.facts.factsOf(this.pathOf(sessionId), cwd);

	/** Where a relative path in session `sessionId`'s text may start, the most recently used first; none for an unknown session. */
	readonly fileDirsOf = (sessionId: string): string[] => {
		const path = this.pathOf(sessionId);
		return path === null ? [] : this.facts.fileDirsOf(path);
	};

	/** The directory each session ran in, newest first. Sessions from old omp versions recorded none. */
	cwds(): string[] {
		return this.#files.map(session => session.cwd).filter(Boolean);
	}

	/** Session-file activity for the worktree inventory, including a session whose directory sits inside a checkout. */
	activity(): { id: string; cwd: string; modifiedAt: number }[] {
		return this.#files.map(({ id, cwd, modifiedAt }) => ({ id, cwd, modifiedAt }));
	}

	/** Note that the watcher reported a change at `changedPath`; whether it concerns a session file. {@link refresh} reads it. */
	touch(changedPath: string): boolean {
		for (const format of this.#formats) {
			const file = format.fileOf(changedPath);
			if (file) {
				this.#touched.add(file);
				return true;
			}
		}
		return false;
	}

	/** List every file again; whether the list changed. The safety net for changes the watcher missed. */
	scan(): Promise<boolean> {
		return this.#queue(async () => {
			this.#touched.clear();
			const listed = (await Promise.all(this.#formats.map(format => format.list()))).flat();
			const next = new Map(listed.map(session => [session.path, session]));
			const changed = [...listed.filter(session => !this.#same(session)).map(session => session.path), ...[...this.#byPath.keys()].filter(path => !next.has(path))];
			if (changed.length === 0) return false;
			const continued = await this.#continuedAmong(listed, changed);
			// Placed before the list adopts them, so no session in a worktree lists its directory as a workspace of its own meanwhile.
			await this.facts.placeDirs(listed.map(session => session.cwd).filter(Boolean));
			this.#adopt(next);
			this.#continued = continued;
			return true;
		});
	}

	/** Read again just the files touched since the last call: one that is new joins the list, one that is gone or no longer holds a session leaves it. Whether the list changed. */
	refresh(): Promise<boolean> {
		return this.#queue(async () => {
			const paths = [...this.#touched];
			this.#touched.clear();
			const changes = new Map<string, SavedSession | null>();
			for (const path of paths) {
				const session = await formatOf(path, this.#formats).read(path);
				const known = this.#byPath.get(path);
				if (session ? !known || !sameSession(known, session) : known) changes.set(path, session);
			}
			if (changes.size === 0) return false;
			const sessions = [...this.#files.filter(file => !changes.has(file.path)), ...[...changes.values()].filter(session => session !== null)];
			const continued = await this.#continuedAmong(sessions, changes.keys());
			await this.facts.placeDirs([...changes.values()].flatMap(session => (session?.cwd ? [session.cwd] : [])));
			this.#place(changes);
			this.#continued = continued;
			return true;
		});
	}

	/**
	 * Which of `sessions` omp went on with in another file: each one's path to its copy's. Only a session some file of
	 * `sessions` names in `continuationOf` can be one; omp is asked again about those in a directory where `changed` names a
	 * file, since a continuation sits beside the session it continues, and the rest keep their last answer.
	 */
	async #continuedAmong(sessions: readonly SavedSession[], changed: Iterable<string>): Promise<Map<string, string>> {
		const named = new Set(sessions.flatMap(session => session.continuationOf ?? []));
		const dirs = new Set(Array.from(changed, path => dirname(path)));
		const continued = new Map<string, string>();
		for (const session of sessions) {
			if (session.source !== "omp" || !named.has(session.id)) continue;
			// omp names no copy for a session that went on after the copy was made: it holds turns the copy lacks, so it keeps its row.
			const copy = dirs.has(dirname(session.path)) ? (await continuationOf(session.path))?.path : this.#continued.get(session.path);
			if (copy) continued.set(session.path, copy);
		}
		return continued;
	}

	#queue<T>(task: () => Promise<T>): Promise<T> {
		const run = this.#chain.then(task);
		this.#chain = run.catch(() => {});
		return run;
	}

	#same(session: SavedSession): boolean {
		const known = this.#byPath.get(session.path);
		return known !== undefined && sameSession(known, session);
	}

	#adopt(byPath: Map<string, SavedSession>): void {
		this.#byPath = byPath;
		this.#files = [...byPath.values()].sort(newestFirst);
		this.#byId = new Map(this.#files.map(file => [file.id, file]));
		for (const path of this.#rows.keys()) if (!byPath.has(path)) this.#rows.delete(path);
	}

	/** Move each changed file to its place in the list, add each new one, and drop each gone one, without sorting the rest again. */
	#place(changes: ReadonlyMap<string, SavedSession | null>): void {
		const files = this.#files.filter(file => !changes.has(file.path));
		for (const [path, session] of changes) {
			if (!session) {
				this.#byPath.delete(path);
				this.#rows.delete(path);
				continue;
			}
			this.#byPath.set(path, session);
			// A write makes its file the newest, so the search ends at the front in a few steps.
			let low = 0;
			let high = files.length;
			while (low < high) {
				const mid = (low + high) >>> 1;
				if (newestFirst(files[mid]!, session) <= 0) low = mid + 1;
				else high = mid;
			}
			files.splice(low, 0, session);
		}
		this.#files = files;
		this.#byId = new Map(files.map(file => [file.id, file]));
	}

	/** Read the transcripts for what they link to; whether any session's pull requests, /ship stage, or headless mark changed. The first read covers every transcript. */
	refreshFacts(): Promise<boolean> {
		return this.facts.refresh(this.#files);
	}

	/** The listed conversations whose prompts or replies hold every word of `query`, the file changed last first, once the transcripts asked for are read. */
	async searchConversations(query: string): Promise<ConversationHit[]> {
		await this.facts.settled();
		return this.#conversations.search(this.#files, query);
	}

	/**
	 * The listed files that a listed fork copies from their first prompt on, such as the one a retried last prompt left
	 * behind: the past list shows the fork alone. A fork that is an `omp -p` run, or that starts with another prompt, keeps
	 * its parent listed, and so does a thread, which `thread` names, since it goes on beside its parent rather than in its place.
	 */
	#forkedOff(thread: (sessionId: string) => boolean): Set<string> {
		const parents = new Set<string>();
		for (const file of this.#files) {
			if (!file.forkOf || file.empty || this.facts.headless(file.path) || thread(file.id)) continue;
			const parent = this.#byPath.get(file.forkOf);
			if (parent && parent.firstPrompt === file.firstPrompt) parents.add(parent.path);
		}
		return parents;
	}

	/**
	 * The saved sessions that `hidden` does not name (the live ones, and the ones the dashboard could only watch), newest
	 * first, without the `omp -p` runs that other sessions start, without the sessions omp went on with in another file,
	 * whose copy lists in their place unless it is such a run, and without the files a fork copied (see {@link #forkedOff}).
	 * `interrupted` names the omp sessions that stopped without End session, and `endOf` says why the dashboard ended one.
	 * `thread` names the threads: one lists under the reply it started on, so not here while its parent's file is listed,
	 * and never takes its parent's place.
	 * A row whose file, facts, interruption, and end did not change since the last call is the same object, so a caller can skip it by identity.
	 */
	past(hidden: (sessionId: string) => boolean, interrupted: (sessionId: string) => boolean, endOf: (sessionId: string) => EndCause | null, thread: (sessionId: string) => boolean): PastSession[] {
		const forkedOff = this.#forkedOff(thread);
		return this.#files
			.filter(session => {
				if (session.empty || hidden(session.id) || this.facts.headless(session.path) || forkedOff.has(session.path)) return false;
				if (thread(session.id) && session.forkOf && this.#byPath.has(session.forkOf)) return false;
				const copy = this.#continued.get(session.path);
				return copy === undefined || this.facts.headless(copy);
			})
			.map(session => {
				const facts = this.facts.factsOf(session.path, session.cwd);
				const stopped = session.source === "omp" && interrupted(session.id);
				const ended = session.source === "omp" && !stopped ? endOf(session.id) : null;
				const kept = this.#rows.get(session.path);
				if (kept && kept.saved === session && kept.interrupted === stopped && kept.row.ended === ended && sameFacts(kept.facts, facts)) return kept.row;
				const row: PastSession = {
					sessionId: session.id,
					title: session.title,
					cwd: session.cwd,
					source: session.source,
					cwdDisplay: displayPath(session.cwd),
					modifiedAt: session.lastMessageAt,
					...facts,
					interrupted: stopped,
					ended,
					request: stopped || (ended !== null && endSleeps(ended)) ? leftRequest(session.path) : null,
				};
				this.#rows.set(session.path, { saved: session, facts, interrupted: stopped, row });
				return row;
			});
	}
}
