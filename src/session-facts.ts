/**
 * The pull requests each session submitted or worked on, read from its own tool calls and its subagents'.
 * A submission is the URL a `gh pr create` call prints. Work is a
 * `gh pr checkout|edit|comment|review|merge|ready` call that names a PR, a `git push` that updated a PR's head
 * branch, a PR link in the session's own prompt, an omp `pr://` read of a PR its own prompt names (`#7049`, `PR 7049`)
 * in its repository, or the branch the session works on, when a PR heads it: the one checked out in its linked
 * worktree, or in a main checkout one other than the default branch. A PR a session only read, quoted, listed, or
 * was handed is not linked to it; nor is the main checkout's default branch, which every session started there shares.
 *
 * The session's own bash calls and file changes tell which linked worktree it works in: a session started in a
 * repository's main checkout often adds a worktree, then edits its files and runs its commands there with bash's `cwd`.
 *
 * The read of a session's own file also feeds the `OwnFileFolds` the index is given, and folds the files its own `edit`
 * and `write` calls changed for the changes view, so another feature that folds session files does not read them a second time.
 */
import { resolve } from "node:path";
import type { CheckoutReads } from "./git";
import { isObject } from "./json";
import type { FoldCheckpoints } from "./fold-checkpoints";
import { type FoldCheckpoint, FoldedFile, type SavedFold } from "./line-reader";
import { mapLimit, PROBE_PARALLEL } from "./map-limit";
import { expandHome } from "./paths";
import { exists, type GitBranch, gitBranch, linkingBranch, once, workingWorktree } from "./session-branch";
import { type FoundRef, NO_ARENAS, NO_ISSUES, type PullRequestRef, SessionFactsScan, type SessionFactsScanState } from "./session-facts-scan";
import { subagentFiles } from "./subagents";
import { headKey, type LinkedPullRequest, type PullRequest, prKey, type Repo, repoKey } from "./shared/github";
import { type ArenaRecord, type LandProgress, type SessionBranch, type SessionFacts, type ShipEntry } from "./shared/sessions";
import { WorkspacePlacement } from "./workspace-placement";

/**
 * The pull requests `refs` name, each once; a submission outranks work on the same PR. Those a call worked on come
 * before those the session's prompt only names, each in the order found, so the session details sidebar first shows
 * a PR the session opened over one its prompt links. A bare number needs the session's `repo`, and a branch needs
 * `heads`, the listed PRs by `owner/repo:branch`.
 */
export function resolveLinks(refs: Iterable<PullRequestRef>, repo: Repo | null, heads: ReadonlyMap<string, PullRequest>): LinkedPullRequest[] {
	const linked = new Map<string, LinkedPullRequest>();
	const worked = new Set<string>();
	for (const ref of refs) {
		let pr: LinkedPullRequest | null = null;
		if (ref.kind === "pr") pr = { owner: ref.owner, repo: ref.repo, number: ref.number, link: ref.link };
		else if (ref.kind === "number") pr = repo && { ...repo, number: ref.number, link: "worked" };
		else {
			const head = heads.get(headKey(ref, ref.branch));
			pr = head ? { owner: head.owner, repo: head.repo, number: head.number, link: ref.link } : null;
		}
		if (!pr) continue;
		const key = prKey(pr);
		if (ref.kind === "branch" || !ref.named) worked.add(key);
		const known = linked.get(key);
		if (!known) linked.set(key, pr);
		else if (pr.link === "submitted") known.link = "submitted";
	}
	const all = [...linked];
	return [...all.filter(([key]) => worked.has(key)).map(([, pr]) => pr), ...all.filter(([key]) => !worked.has(key)).map(([, pr]) => ({ ...pr, named: true as const }))];
}

/**
 * Folds of each session's own file, not its subagents', that the index feeds from its own read of that file.
 * The index starts a fresh one whenever it reads the file from its first line again, and restores the one the
 * last server saved when the file still holds the lines it folded.
 */
export interface OwnFileFolds {
	/** An empty fold of session file `path`, in place of the one before. */
	start(path: string): SavedFold;
	/** The fold of session file `path` that `saved`, what a fold of it saved, holds, in place of the one before; `null`, and no change, when `saved` is not one. */
	restore(path: string, saved: unknown): SavedFold | null;
	/** Session file `path` left the list. */
	forget(path: string): void;
}

/** A {@link TranscriptFold} as it saves itself: `others` holds one saved fold per {@link OwnFileFolds}, in the index's order, and none for a subagent's file. */
interface TranscriptFoldState {
	scan: SessionFactsScanState;
	others: unknown[];
}

/** A transcript's facts, and for a session's own file the other folds of it. */
class TranscriptFold implements SavedFold<TranscriptFoldState> {
	readonly scan: SessionFactsScan;
	readonly #others: readonly SavedFold[];

	constructor(scan: SessionFactsScan, others: readonly SavedFold[] = []) {
		this.scan = scan;
		this.#others = others;
	}

	applyLine(line: string): void {
		this.scan.applyLine(line);
		for (const fold of this.#others) fold.applyLine(line);
	}

	save(): TranscriptFoldState {
		return { scan: this.scan.save(), others: this.#others.map(fold => fold.save()) };
	}

	/** The fold `save` wrote down for session file `path`, the session's own when `own`, with `ownFileFolds` restored from it; `null` when `state` is not one. */
	static restore(state: unknown, path: string, own: boolean, ownFileFolds: readonly OwnFileFolds[]): TranscriptFold | null {
		if (!isObject(state) || !isObject(state.scan) || state.scan.prompts !== own || !Array.isArray(state.others) || state.others.length !== (own ? ownFileFolds.length : 0)) return null;
		const scan = SessionFactsScan.restore(state.scan);
		if (!scan) return null;
		const others: SavedFold[] = [];
		for (const [i, folds] of (own ? ownFileFolds : []).entries()) {
			const fold = folds.restore(path, state.others[i]);
			if (!fold) return null;
			others.push(fold);
		}
		return new TranscriptFold(scan, others);
	}
}

interface SessionScan {
	modifiedAt: number;
	cwd: string;
	/** The session's own file. */
	own: FoldedFile<TranscriptFold>;
	/** Its subagents' files, by path. */
	subagents: Map<string, FoldedFile<TranscriptFold>>;
	/** Every transcript's refs, in transcript order. */
	refs: FoundRef[];
	/** The repository `origin` names in `cwd`, looked up once a bare PR number or `branch` needs it; `null` until found. */
	repo: Repo | null;
	/** The PR numbers the session's own prompts name, which link a `pr://` read of one. */
	named: ReadonlySet<number>;
	pullRequests: LinkedPullRequest[];
	/** The `cwd` arguments of the session's own bash calls and the directories of the files its `edit` and `write` calls changed, absolute, the most recently used first. */
	workDirs: string[];
	/** The linked worktree it works in, when that is not the checkout `cwd` is in. */
	worktree: string | null;
	/** The branch it works on in `worktree`, else in `cwd`, as `SessionFacts.branch` describes it; only `#resolve` writes it, whole, from git's answer, the default branch, and the pull request it heads. */
	branch: SessionBranch | null;
	/** The /ship stage, arenas, and headless mark of its own file as the last refresh reported them, which `#scan` compares with. */
	ship: ShipEntry | null;
	land: LandProgress | null;
	issues: readonly string[];
	arenas: readonly ArenaRecord[];
	headless: boolean;
}

/** The directory whose checkout a session works on: its linked worktree, else `cwd`. */
const workDirOf = (session: SessionScan): string => session.worktree ?? session.cwd;

/** The session's own file first, then its subagents' files. */
const transcriptsOf = (session: SessionScan): FoldedFile<TranscriptFold>[] => [session.own, ...session.subagents.values()];

/** `dir` as omp resolves a bash `cwd`: from the home directory after `~`, else from `base`. */
const absolute = (base: string, dir: string): string => resolve(base, expandHome(dir));

export interface ListedSession {
	path: string;
	cwd: string;
	modifiedAt: number;
}

/** Sessions a refresh reads at once, and `git` calls it runs at once. */
const SCAN_PARALLEL = PROBE_PARALLEL;
/** How long GitHub waits to be asked again which PR a branch heads while the list names none for it. */
const ASK_AGAIN_MS = 60_000;
/** How long after a refresh the folds' checkpoints are saved: a server that stops sooner, or crashes, reads those last bytes again at its next start. */
const SAVE_DELAY_MS = 15_000;
/** How many bytes one step of a transcript's read holds: 16 transcripts read at once on the first refresh. */
const READ_CHUNK_BYTES = 1024 * 1024;

/** The facts of a session before its first scan: one value, so that a caller can tell by identity that they did not change. */
const NO_FACTS: SessionFacts = { pullRequests: [], ship: null, land: null, issues: NO_ISSUES, arenas: NO_ARENAS, worktree: null, branch: null, workspace: null, gone: false };

export class SessionFactsIndex {
	readonly #sessions = new Map<string, SessionScan>();
	/** The PRs the pull request list holds, by `owner/repo:branch` of their head. */
	readonly #heads = new Map<string, PullRequest>();
	/**
	 * What GitHub answered for a branch the list did not name yet, by the same key: search indexes a new PR
	 * some seconds late, and the list may not load at all once GitHub's GraphQL budget runs out, so it outlives list reads until one names the branch.
	 * It is provisional: GitHub is asked again about its branch, and its answer replaces it, or removes it when the branch heads no open or merged PR.
	 */
	readonly #answered = new Map<string, PullRequest>();
	/** When GitHub was last asked which PR a branch heads, in ms, by the same key. */
	readonly #asked = new Map<string, number>();
	/** Each directory's default branch as `origin/HEAD` last named it, read again whenever a session working there writes; `null` while git names none. */
	readonly #defaultBranches = new Map<string, string | null>();
	/** Which workspace each session directory counts in, which the server also asks about a live session's directory before its file names it. */
	readonly placement = new WorkspacePlacement();
	readonly #repoOf: (cwd: string) => Promise<Repo | null>;
	readonly #git: CheckoutReads;
	readonly #ownFileFolds: readonly OwnFileFolds[];
	readonly #branchPullRequest: (repo: Repo, branch: string) => Promise<PullRequest | null>;
	#chain: Promise<unknown> = Promise.resolve();
	/** The refresh queued behind the running one, which a later call hands its newer list to instead of queueing another. */
	#queued: { sessions: readonly ListedSession[]; run: Promise<boolean> } | null = null;
	readonly #checkpoints: FoldCheckpoints | null;
	/** The save of the folds' checkpoints that a refresh asked for, which waits {@link SAVE_DELAY_MS} so a burst of refreshes saves once. */
	#saveTimer: NodeJS.Timeout | undefined;
	/** Saves run one after another. */
	#saving: Promise<void> = Promise.resolve();

	/**
	 * `repoOf`: the GitHub repository `origin` names in a working directory. `git`: what git says of the checkout a directory is in.
	 * `ownFileFolds`: other folds of each session's own file, fed from the index's read of it.
	 * `branchPullRequest`: the newest open or merged PR whose head is a branch, as GitHub has it now; none when omitted.
	 * `checkpoints`: where each transcript's fold is saved after a refresh, and restored from on the first read, which then reads only what the file gained since; every file is read whole when omitted.
	 */
	constructor(
		repoOf: (cwd: string) => Promise<Repo | null>,
		git: CheckoutReads,
		ownFileFolds: readonly OwnFileFolds[] = [],
		branchPullRequest: (repo: Repo, branch: string) => Promise<PullRequest | null> = async () => null,
		checkpoints: FoldCheckpoints | null = null,
	) {
		this.#repoOf = repoOf;
		this.#git = git;
		this.#ownFileFolds = ownFileFolds;
		this.#branchPullRequest = branchPullRequest;
		this.#checkpoints = checkpoints;
		if (checkpoints) this.placement.restore(checkpoints.workspaces());
	}

	/**
	 * What the session in `sessionPath` and its subagents submitted, worked on, and linked, or none before its first scan or without a file.
	 * The /ship stage, the arenas, the worktree, and the branch are the session's own transcript's, not its subagents', which run in worktrees of their own.
	 * `workspace` is the one `cwd` counts in: the directory a live session runs in now, which omp writes to its file only with the first
	 * reply, and after a `/move` only with the next; the file's directory when omitted.
	 * Each field keeps its identity until a refresh changes it, so a caller can compare them with `===`.
	 */
	factsOf(sessionPath: string | null, cwd?: string): SessionFacts {
		const session = sessionPath === null ? undefined : this.#sessions.get(sessionPath);
		const dir = cwd ?? session?.cwd;
		const workspace = dir === undefined ? null : this.placement.at(dir);
		const gone = dir !== undefined && this.placement.gone(dir);
		if (!session || sessionPath === null) return workspace || gone ? { ...NO_FACTS, workspace, gone } : NO_FACTS;
		const own = this.#ownFile(sessionPath)?.fold;
		const ship = own?.scan.ship ? { ...own.scan.ship, returns: own.scan.shipReturns } : null;
		return { pullRequests: session.pullRequests, ship, land: own?.scan.land ?? null, issues: own?.scan.issues ?? NO_ISSUES, arenas: session.arenas, worktree: session.worktree, branch: session.branch, workspace, gone };
	}

	/**
	 * Ask git which workspace each of `cwds` counts in, before a list shows their sessions; a fraction of a second, where a refresh first reads every transcript.
	 * A directory whose workspace the last server saved counts there at once, and the next refresh asks git again.
	 */
	placeDirs(cwds: readonly string[]): Promise<boolean> {
		return this.placement.place(cwds, dir => this.#git.worktreeAt(dir), true);
	}

	/** Whether omp last started session `sessionPath` as `omp -p` or `--mode json`; `false` before its first scan. */
	headless(sessionPath: string): boolean {
		return this.#own(sessionPath)?.headless ?? false;
	}

	/** Where a relative path in session `sessionPath`'s text may start: the directories its own bash calls ran in or `cd` into, and those of the files it changed or read, absolute, the most recently used first; none before its first scan. */
	fileDirsOf(sessionPath: string): string[] {
		const session = this.#sessions.get(sessionPath);
		const own = this.#own(sessionPath);
		if (!session || !own) return [];
		return [...new Set([...own.fileDirs].reverse().map(dir => absolute(session.cwd, dir)))];
	}

	/**
	 * The absolute paths session file `sessionPath`'s own `edit` and `write` calls changed, in first-touch order, read up to the file's end now,
	 * which feeds the index's folds of it; a file the index has not scanned yet is read whole and not kept.
	 */
	async changedPathsOf(sessionPath: string): Promise<string[]> {
		const own = this.#ownFile(sessionPath) ?? new FoldedFile(sessionPath, () => new TranscriptFold(new SessionFactsScan(false)), READ_CHUNK_BYTES);
		await own.read();
		return own.fold.scan.changedPaths();
	}

	/** Session `path`'s own file, not its subagents'; `undefined` before its first scan. */
	#ownFile(path: string): FoldedFile<TranscriptFold> | undefined {
		return this.#sessions.get(path)?.own;
	}

	/** The scan of session `path`'s own file, not its subagents'; `undefined` before its first scan. */
	#own(path: string): SessionFactsScan | undefined {
		return this.#ownFile(path)?.fold.scan;
	}

	/** Resolves once the refreshes asked for so far are done. */
	settled(): Promise<void> {
		return this.#chain.then(() => {});
	}

	/**
	 * Read what the listed session files gained since the last refresh and forget unlisted ones.
	 * Resolves whether any session's pull requests, /ship stage, headless mark, worktree, branch, or workspace changed.
	 * Refreshes run one at a time, and the calls made while one runs share a single next refresh of the newest list.
	 */
	refresh(sessions: readonly ListedSession[]): Promise<boolean> {
		if (this.#queued) {
			this.#queued.sessions = sessions;
			return this.#queued.run;
		}
		const queued: { sessions: readonly ListedSession[]; run: Promise<boolean> } = { sessions, run: Promise.resolve(false) };
		queued.run = this.#chain.then(() => {
			this.#queued = null;
			return this.#refresh(queued.sessions);
		});
		this.#queued = queued;
		this.#chain = queued.run.catch(() => {});
		return queued.run;
	}

	/** Which branch heads which PR in `repo`, from the pull request list's PRs of it. Returns whether any session's pull requests, or the PR its branch heads, changed. */
	learnHeads(repo: Repo, pullRequests: readonly (PullRequest & { head: string })[]): boolean {
		const prefix = headKey(repo, "");
		for (const key of this.#heads.keys()) if (key.startsWith(prefix)) this.#heads.delete(key);
		// The pull request list puts open PRs before merged ones, so a reused branch name links to the open PR.
		for (const pr of pullRequests) {
			const key = headKey(pr, pr.head);
			if (!this.#heads.has(key)) this.#heads.set(key, { owner: pr.owner, repo: pr.repo, number: pr.number });
		}
		for (const [key, pr] of this.#answered) {
			if (!key.startsWith(prefix)) continue;
			if (this.#heads.has(key)) this.#answered.delete(key);
			else this.#heads.set(key, pr);
		}
		let changed = false;
		for (const session of this.#sessions.values()) if (this.#resolve(session)) changed = true;
		return changed;
	}

	/**
	 * Recompute a session's pull requests, from its transcripts' refs and then its branch, and its `branch` whole
	 * from `git`, what git last said of it, with its default branch and the PR it heads; returns whether any changed.
	 */
	#resolve(session: SessionScan, git: GitBranch | null = session.branch): boolean {
		const { repo } = session;
		const defaultBranch = this.#defaultBranches.get(workDirOf(session)) ?? null;
		const linking = repo ? linkingBranch(git, defaultBranch) : null;
		const headed = repo && linking ? (this.#heads.get(headKey(repo, linking)) ?? null) : null;
		const branch: SessionBranch | null = git && { name: git.name, linked: git.linked, defaultBranch, pullRequest: headed };
		const branchChanged = JSON.stringify(branch) !== JSON.stringify(session.branch);
		if (branchChanged) session.branch = branch;
		const refs = session.refs.flatMap((ref): PullRequestRef[] => {
			if (ref.kind !== "read") return [ref];
			if (!session.named.has(ref.number)) return [];
			if (!ref.repository) return [{ kind: "number", number: ref.number, named: true }];
			return repo && repoKey(ref.repository) === repoKey(repo) ? [{ kind: "pr", link: "worked", named: true, ...ref.repository, number: ref.number }] : [];
		});
		const pullRequests = resolveLinks(repo && linking ? [...refs, { kind: "branch", ...repo, branch: linking, link: "worked" }] : refs, repo, this.#heads);
		const before = session.pullRequests;
		const same = pullRequests.length === before.length && pullRequests.every((pr, i) => prKey(pr) === prKey(before[i]!) && pr.link === before[i]!.link && pr.named === before[i]!.named);
		if (!same) session.pullRequests = pullRequests;
		return branchChanged || !same;
	}

	/** Collect the session's own refs, then the PRs its subagents opened: one a subagent only acted on, such as one it reviewed, is not the session's work. */
	#gather(session: SessionScan, own: SessionFactsScan): void {
		session.refs = transcriptsOf(session).flatMap(transcript => {
			const refs = [...transcript.fold.scan.found.values()];
			return transcript === session.own ? refs : refs.filter(ref => ref.kind === "pr" && ref.link === "submitted");
		});
		session.named = own.named;
	}

	async #refresh(sessions: readonly ListedSession[]): Promise<boolean> {
		const listed = new Set(sessions.map(session => session.path));
		for (const path of this.#sessions.keys()) {
			if (listed.has(path)) continue;
			this.#sessions.delete(path);
			for (const folds of this.#ownFileFolds) folds.forget(path);
		}
		// A subagent's writes do not touch the session file, but its result does once it finishes.
		const stale = sessions.filter(({ path, modifiedAt }) => this.#sessions.get(path)?.modifiedAt !== modifiedAt);
		// The first refresh reads every transcript; a few sessions at a time keep the disk busy without opening every file at once.
		const scans = await mapLimit(stale, SCAN_PARALLEL, listed => this.#scan(listed));
		let changed = scans.some(scan => scan.changed);
		const touched = scans.map(scan => scan.session);
		/** Sessions whose bash calls named a new `cwd`, or whose worktree is gone: the others keep theirs without asking git. */
		const moved = scans.filter(scan => scan.moved).map(scan => scan.session);
		// Sessions share directories, so each is asked about once per refresh, and a few `git` calls run at a time.
		const worktreeAt = once(dir => this.#git.worktreeAt(dir));
		const repoOf = once(this.#repoOf);
		const historyOf = once(dir => this.#git.headHistory(dir));
		const worktrees = await mapLimit(moved, SCAN_PARALLEL, session => workingWorktree(session.cwd, session.workDirs, worktreeAt));
		moved.forEach((session, i) => {
			if (worktrees[i] === session.worktree) return;
			session.worktree = worktrees[i]!;
			changed = true;
		});
		// A session that wrote to its transcript may have switched branch since: `git` reads its directory's HEAD again, and a main checkout's HEAD reflog, once a checkout changed either.
		// The answers stay here until `#resolve` publishes each branch whole, since a roster push can read `branch` during the awaits below.
		const [placed, reads] = await Promise.all([
			this.placement.place(touched.map(session => session.cwd), worktreeAt),
			mapLimit(scans, SCAN_PARALLEL, ({ session, writtenAt }) => gitBranch(workDirOf(session), writtenAt, worktreeAt, historyOf)),
		]);
		if (placed) changed = true;
		const branches = new Map(scans.map(({ session }, i) => [session, reads[i]!]));
		const gitOf = (session: SessionScan): GitBranch | null => (branches.has(session) ? branches.get(session)! : session.branch);
		// `origin/HEAD` may have moved too, which `git` reads again for each writing session's directory with a branch once it changed.
		const dirs = [...new Set(touched.flatMap(session => (gitOf(session) ? [workDirOf(session)] : [])))];
		const defaults = await mapLimit(dirs, SCAN_PARALLEL, dir => this.#git.defaultBranchOf(dir));
		const redirected = new Set<string>();
		dirs.forEach((dir, i) => {
			if ((this.#defaultBranches.get(dir) ?? null) === defaults[i]) return;
			this.#defaultBranches.set(dir, defaults[i]!);
			redirected.add(dir);
		});
		// Every session working in a directory whose default branch moved resolves again, not only the ones that wrote.
		const resolving = new Set(touched);
		if (redirected.size > 0) for (const session of this.#sessions.values()) if (redirected.has(workDirOf(session))) resolving.add(session);
		// One `git` call per directory, and only for sessions that name a PR by number alone, read one their prompt names, or work on a branch that links the PR it heads.
		const unknownRepo = [...resolving].filter(
			session =>
				session.repo === null &&
				(linkingBranch(gitOf(session), this.#defaultBranches.get(workDirOf(session)) ?? null) !== null ||
					session.refs.some(ref => ref.kind === "number" || (ref.kind === "read" && session.named.has(ref.number)))),
		);
		await mapLimit(unknownRepo, SCAN_PARALLEL, async session => {
			session.repo = await repoOf(session.cwd);
		});
		const before = new Map([...resolving].map(session => [session, session.pullRequests]));
		for (const session of resolving) if (this.#resolve(session, gitOf(session))) changed = true;
		// The pull request list names a new PR only at the page's next read, up to a minute later, once GitHub's search has indexed it, and not at all
		// once GitHub's GraphQL budget runs out. A branch the list names no PR for is asked about at once when its session named a new PR,
		// and else at most once a minute, as an answered PR may have closed since; one ask per branch.
		const now = Date.now();
		const unlisted = new Map<string, { repo: Repo; branch: string }>();
		for (const session of resolving) {
			const linking = linkingBranch(session.branch, this.#defaultBranches.get(workDirOf(session)) ?? null);
			if (!session.repo || !linking) continue;
			const key = headKey(session.repo, linking);
			if (session.branch?.pullRequest !== null && !this.#answered.has(key)) continue;
			const known = new Set(before.get(session)!.map(prKey));
			const named = session.pullRequests.some(pr => !known.has(prKey(pr)));
			if (named || now - (this.#asked.get(key) ?? Number.NEGATIVE_INFINITY) >= ASK_AGAIN_MS) unlisted.set(key, { repo: session.repo, branch: linking });
		}
		for (const key of unlisted.keys()) this.#asked.set(key, now);
		const asks = [...unlisted];
		const answers = await mapLimit(asks, SCAN_PARALLEL, ([, { repo, branch }]) => this.#branchPullRequest(repo, branch).then(pr => ({ pr }), () => null));
		let answered = false;
		asks.forEach(([key], i) => {
			const answer = answers[i];
			// A failed ask keeps what was known, and a list read during the ask wins over its answer.
			if (!answer || (this.#heads.has(key) && !this.#answered.has(key))) return;
			if (answer.pr) {
				this.#heads.set(key, answer.pr);
				this.#answered.set(key, answer.pr);
			} else if (this.#answered.delete(key)) {
				this.#heads.delete(key);
			}
			answered = true;
		});
		if (answered) for (const session of this.#sessions.values()) if (this.#resolve(session)) changed = true;
		if (this.#checkpoints && !this.#saveTimer) {
			this.#saveTimer = setTimeout(() => void this.saveCheckpoints(), SAVE_DELAY_MS);
			this.#saveTimer.unref();
		}
		return changed;
	}

	/**
	 * Save each listed transcript's fold that moved since it was last saved, and forget the saved folds of the
	 * transcripts no longer listed, for the next server to resume from. A refresh asks for one on its own.
	 */
	saveCheckpoints(): Promise<void> {
		clearTimeout(this.#saveTimer);
		this.#saveTimer = undefined;
		const checkpoints = this.#checkpoints;
		if (!checkpoints) return Promise.resolve();
		this.#saving = this.#saving.then(async () => {
			const files = [...this.#sessions].flatMap(([path, session]): [string, FoldedFile<TranscriptFold>][] => [[path, session.own], ...session.subagents]);
			const saved = await Promise.all(files.map(([, file]) => file.checkpoint()));
			const moved = files.flatMap(([path], i): [string, FoldCheckpoint][] => (saved[i] ? [[path, saved[i]]] : []));
			checkpoints.write(moved, new Set(files.map(([path]) => path)));
			const workspaces = this.placement.saved();
			if (workspaces) checkpoints.writeWorkspaces(workspaces);
		});
		return this.#saving;
	}

	/** Transcript `path`, the session's own file when `own`, resumed from its saved fold when there is one. */
	#transcript(path: string, own: boolean): FoldedFile<TranscriptFold> {
		const create = own ? () => new TranscriptFold(new SessionFactsScan(true), this.#ownFileFolds.map(folds => folds.start(path))) : () => new TranscriptFold(new SessionFactsScan(false));
		const saved = this.#checkpoints?.take(path);
		const fold = saved && TranscriptFold.restore(saved.fold, path, own, this.#ownFileFolds);
		return new FoldedFile(path, create, READ_CHUNK_BYTES, fold ? { fold, at: saved } : undefined);
	}

	/**
	 * Read what session `path` and its subagents appended: whether its /ship stage changed, whether
	 * its worktree needs asking again, and `writtenAt`, its listed last write, in ms.
	 * `changedPathsOf` reads the session's own file between refreshes, so each of these compares the scan with what the session
	 * last reported, kept on its `SessionScan`, never with the scan as it was before this read: a change that read folded first still reports here.
	 */
	async #scan({ path, cwd, modifiedAt }: ListedSession): Promise<{ session: SessionScan; changed: boolean; moved: boolean; writtenAt: number }> {
		let session = this.#sessions.get(path);
		session ??= {
			modifiedAt: Number.NaN, cwd, own: this.#transcript(path, true), subagents: new Map(),
			refs: [], repo: null, named: new Set(), pullRequests: NO_FACTS.pullRequests, workDirs: [], worktree: null, branch: null,
			ship: null, land: null, issues: NO_ISSUES, arenas: NO_ARENAS, headless: false,
		};
		this.#sessions.set(path, session);
		for (const file of await subagentFiles(path)) {
			if (!session.subagents.has(file)) session.subagents.set(file, this.#transcript(file, false));
		}
		const reads = await Promise.all(transcriptsOf(session).map(transcript => transcript.read()));
		if (reads.every(read => read.readable)) session.modifiedAt = modifiedAt;
		const own = session.own.fold.scan;
		const ship = own.ship ?? null;
		// The scan builds a new arenas list only when an arena entry arrives, so identity tells a change.
		const changed = JSON.stringify(session.ship) !== JSON.stringify(ship) || own.land !== session.land || own.arenas !== session.arenas || own.headless !== session.headless || own.issues !== session.issues;
		session.ship = ship;
		session.land = own.land;
		session.issues = own.issues;
		session.arenas = own.arenas;
		session.headless = own.headless;
		const workDirs = [...own.workDirs].reverse().map(dir => absolute(cwd, dir));
		const dirsBefore = session.workDirs;
		const same = workDirs.length === dirsBefore.length && workDirs.every((dir, i) => dir === dirsBefore[i]);
		const moved = !same || (session.worktree !== null && !(await exists(session.worktree)));
		session.workDirs = workDirs;
		this.#gather(session, own);
		return { session, changed, moved, writtenAt: modifiedAt };
	}
}
