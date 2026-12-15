/**
 * **Update dashboard**: fast-forwards the checkout the server runs from to its branch on `origin`, installs the packages
 * when `bun.lock` changed, and has the server run again, whose first start brings the starter kit's files you never
 * edited up to date. Its update record lets the desktop shell take the checkout back to the commit that ran when the new
 * build does not start. It never stashes or merges: a checkout it cannot fast-forward stays as it was, and the answer says why.
 */
import { join } from "node:path";
import { agentDir } from "../omp/config";
import { run, runChecked } from "../proc";
import { SerialLane } from "../serial-lane";
import { type ChangelogEntry, type DashboardChangelog, type DashboardNews, type DashboardUpdateOutcome, type DashboardUpdateStatus, didNotStart, type FailedUpdate, shortCommit } from "../shared/dashboard-update";
import { gitCause } from "../shared/git";
import { packagedResources, sourceDir } from "./resources";
import { GIT_TIMEOUT_MS, INSTALL_TIMEOUT_MS, type Move, UpdateJournal } from "./update-journal";
import { nativePath } from "../shared/any-path";

/** The checkout the server started from: its top directory, the branch it had checked out, and that branch's commit. */
export interface RunningBuild {
	dir: string;
	branch: string;
	commit: string;
}

type Unavailable = { kind: "unavailable"; reason: string };

/** The checkout the server runs from with its update record, or why it cannot update itself. */
export type Checkout = { kind: "checkout"; build: RunningBuild; journal: UpdateJournal } | Unavailable;

const unavailable = (reason: string): Unavailable => ({ kind: "unavailable", reason });

/** Why an update left the checkout as it was. */
export class UpdateRefused extends Error {}

/** Lets the answer that announced the restart reach the page or the agent that asked before the server stops. */
const RESTART_DELAY_MS = 300;

const originRef = (branch: string): string => `refs/remotes/origin/${branch}`;

/**
 * Runs git in `dir` and answers its exit code, one of `codes`, with its output. Any other code, a timeout's included,
 * is git failing rather than answering, so the update refuses with git's first `fatal:` or `error:` line: a failed
 * fetch ends its output with advice, not the cause.
 */
async function gitIn(dir: string, args: string[], codes: readonly number[] = [0]): Promise<{ code: number; stdout: string }> {
	const { code, stdout, stderr } = await run(["git", "-C", dir, ...args], { timeoutMs: GIT_TIMEOUT_MS });
	if (codes.includes(code)) return { code, stdout };
	const cause = gitCause(stderr) ?? `exit code ${code}`;
	throw new UpdateRefused(`git ${args[0]} failed in ${dir}: ${cause}`);
}

/** The commit `ref` names, or `null` when it names none (`rev-parse --verify --quiet` exits 1). */
async function commitOf(dir: string, ref: string): Promise<string | null> {
	const { code, stdout } = await gitIn(dir, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], [0, 1]);
	return code === 0 ? stdout.trim() : null;
}

/** The branch `dir` has checked out, or `null` on a detached HEAD (`symbolic-ref --quiet` exits 1). */
async function branchOf(dir: string): Promise<string | null> {
	const { code, stdout } = await gitIn(dir, ["symbolic-ref", "--short", "--quiet", "HEAD"], [0, 1]);
	return code === 0 ? stdout.trim() : null;
}

/** The build checked out in `dir`, or why the server there cannot update itself. */
export async function readBuild(dir: string): Promise<RunningBuild | Unavailable> {
	try {
		const top = await gitIn(dir, ["rev-parse", "--show-toplevel"], [0, 128]);
		if (top.code !== 0) return unavailable("omp-agents does not run from a git checkout.");
		const checkout = nativePath(top.stdout.trim());
		const branch = await branchOf(checkout);
		if (branch === null) return unavailable(`${checkout} has a detached HEAD, so it follows no branch.`);
		const commit = await commitOf(checkout, "HEAD");
		return commit === null ? unavailable(`${branch} has no commit yet.`) : { dir: checkout, branch, commit };
	} catch (err) {
		if (err instanceof UpdateRefused) return unavailable(err.message);
		throw err;
	}
}

/** Fetches `origin/<branch>`; `false`, without asking origin, when the branch was never fetched from there, as a branch never pushed. */
async function fetchBranch({ dir, branch }: RunningBuild): Promise<boolean> {
	if ((await commitOf(dir, originRef(branch))) === null) return false;
	await gitIn(dir, ["fetch", "--quiet", "origin", `+refs/heads/${branch}:${originRef(branch)}`]);
	return true;
}

/** How many commits `origin/<branch>`, as last fetched, holds that `commit` lacks. */
async function commitsPast({ dir, branch, commit }: RunningBuild): Promise<number> {
	if ((await commitOf(dir, originRef(branch))) === null) return 0;
	return Number((await gitIn(dir, ["rev-list", "--count", `${commit}..${originRef(branch)}`])).stdout.trim());
}

/** Where an update moves the checkout: origin's commit, and whether its `bun.lock` differs from the running build's. */
export interface Aim {
	to: string;
	lockChanged: boolean;
}

/**
 * Fetches `origin/<branch>` and answers where an update moves the checkout. Refuses, touching nothing but the fetched
 * branch, when the checkout moved to another branch, has changes to tracked files, has commits origin lacks, or git fails.
 */
export async function aim(build: RunningBuild): Promise<Aim> {
	const { dir, branch, commit } = build;
	const now = await branchOf(dir);
	if (now !== branch) throw new UpdateRefused(`${dir} is on ${now ?? "a detached HEAD"} now, not ${branch}, which the server runs.`);
	const changed = (await gitIn(dir, ["status", "--porcelain", "--untracked-files=no"])).stdout.trimEnd();
	if (changed) {
		const files = changed.split("\n").map(line => line.slice(3));
		throw new UpdateRefused(`${dir} has changes to tracked files (${files.join(", ")}). Commit or discard them, then update.`);
	}
	if (!(await fetchBranch(build))) throw new UpdateRefused(`origin has no ${branch} branch to update from.`);
	const [head, remote] = await Promise.all([commitOf(dir, "HEAD"), commitOf(dir, originRef(branch))]);
	if (head === null || remote === null) throw new UpdateRefused(`${dir} lost its ${branch} branch.`);
	const lock = await gitIn(dir, ["diff", "--quiet", commit, remote, "--", "bun.lock"], [0, 1]);
	if (head !== remote && (await gitIn(dir, ["merge-base", "--is-ancestor", head, remote], [0, 1])).code === 1) {
		throw new UpdateRefused(`${branch} has commits origin/${branch} lacks, so it cannot fast-forward.`);
	}
	return { to: remote, lockChanged: lock.code === 1 };
}

/** Fast-forwards the checkout to `to`, which {@link aim} answered. */
async function moveTo({ dir }: RunningBuild, to: string): Promise<void> {
	if ((await commitOf(dir, "HEAD")) !== to) await gitIn(dir, ["merge", "--ff-only", "--quiet", to]);
}

/** The update that did not start while `origin/<branch>`, as last fetched, still holds its commit: what the bell and **Update dashboard** report. */
async function failedUpdate({ build, journal }: Extract<Checkout, { kind: "checkout" }>): Promise<FailedUpdate | null> {
	const remote = await commitOf(build.dir, originRef(build.branch));
	const record = remote === null ? null : journal.blocking(remote);
	return record && { commit: record.move.to, failure: record.failed.failure };
}

/** `err` with `more` after its message, keeping its class, so a refusal stays one. */
function withMore(err: unknown, more: string): unknown {
	if (!(err instanceof Error)) return new Error(`${String(err)} ${more}`);
	err.message = `${err.message} ${more}`;
	return err;
}

/** Installs the packages `bun.lock` names, as `bun install --frozen-lockfile` does. */
async function bunInstall(dir: string): Promise<void> {
	try {
		await runChecked([process.execPath, "install", "--frozen-lockfile"], { cwd: dir, timeoutMs: INSTALL_TIMEOUT_MS });
	} catch (err) {
		throw new Error(`bun install --frozen-lockfile failed, so omp-agents did not restart: ${err instanceof Error ? err.message : String(err)}`);
	}
}

/**
 * Runs the updated checkout's starter kit installer with `--files`, which replaces only the kit files you never edited
 * and needs a recorded install. A failure is logged and does not stop the server.
 */
async function installKitFiles(dir: string): Promise<void> {
	try {
		const out = await runChecked([process.execPath, join(dir, "templates", "omp", "install.ts"), "--files"], { cwd: dir, env: { PI_CODING_AGENT_DIR: agentDir }, timeoutMs: INSTALL_TIMEOUT_MS });
		console.log(out.trimEnd());
	} catch (err) {
		console.error(`The starter kit's files were not updated: ${err instanceof Error ? err.message : String(err)}`);
	}
}

/** What an update runs in the moved checkout. */
export interface UpdateSteps {
	/** Installs the packages before the restart, only when `bun.lock` changed. */
	install?: (dir: string) => Promise<void>;
	/** Brings the starter kit's files up to date at the update's first start. */
	installKit?: (dir: string) => Promise<void>;
}

const CHANGELOG = "CHANGELOG.md";
const DAY_HEADING = /^## (\d{4}-\d{2}-\d{2})\s*$/;
const HEADING = /^#{1,6}\s/;
const BULLET = /^- (.*\S)\s*$/;

type ChangelogLine = Pick<ChangelogEntry, "day" | "text">;

/**
 * The `- ` lines under each `## YYYY-MM-DD` heading of a `CHANGELOG.md`, newest day first and in file order within a
 * day. A day's headings count as one, since the union merge can leave the same day twice, and so does a repeated line.
 */
function parseChangelog(markdown: string): ChangelogLine[] {
	const days = new Map<string, Set<string>>();
	let lines: Set<string> | null = null;
	for (const line of markdown.split("\n")) {
		const day = DAY_HEADING.exec(line)?.[1];
		const text = BULLET.exec(line)?.[1];
		if (day) {
			lines = days.get(day) ?? new Set();
			days.set(day, lines);
		} else if (HEADING.test(line)) lines = null;
		else if (text) lines?.add(text);
	}
	return [...days].sort(([a], [b]) => b.localeCompare(a)).flatMap(([day, lines]) => [...lines].map(text => ({ day, text })));
}

/** `CHANGELOG.md` as commit `rev` holds it, empty when it holds none. */
async function changelogAt(dir: string, rev: string): Promise<string> {
	const listed = (await gitIn(dir, ["ls-tree", "--name-only", rev, "--", CHANGELOG])).stdout.trim();
	return listed ? (await gitIn(dir, ["show", `${rev}:${CHANGELOG}`])).stdout : "";
}

/**
 * The lines of `CHANGELOG.md` on `origin/<branch>` as last fetched, each installed when the running build's file holds
 * it too, then those only the running build's file holds, newest day first.
 */
async function readChangelog({ dir, branch, commit }: RunningBuild): Promise<ChangelogEntry[]> {
	const remote = await commitOf(dir, originRef(branch));
	const [running, origin] = await Promise.all([changelogAt(dir, commit), remote === null ? "" : changelogAt(dir, remote)]);
	const key = ({ day, text }: ChangelogLine): string => `${day}\n${text}`;
	const runningLines = parseChangelog(running);
	const originLines = parseChangelog(origin);
	const installed = new Set(runningLines.map(key));
	const onOrigin = new Set(originLines.map(key));
	const entries = [
		...originLines.map(line => ({ ...line, installed: installed.has(key(line)) })),
		...runningLines.filter(line => !onOrigin.has(key(line))).map(line => ({ ...line, installed: true })),
	];
	return entries.sort((a, b) => b.day.localeCompare(a.day));
}

/** The server's own update: the build it runs, or why it cannot update; one git call chain at a time; and the restart it ends with. */
export class SelfUpdate {
	readonly #checkout: Checkout;
	readonly #restart: () => void;
	readonly #install: (dir: string) => Promise<void>;
	readonly #installKit: (dir: string) => Promise<void>;
	/** The fetches, the counts, and the update, one at a time, so a check never fetches under a fast-forward. */
	readonly #lane = new SerialLane();
	/** The update that started the restart, which any later one answers too. */
	#restarting: DashboardUpdateOutcome | null = null;

	/** `restart` stops the server and runs it again on the checkout as it now is. */
	constructor(checkout: Checkout, restart: () => void, { install = bunInstall, installKit = installKitFiles }: UpdateSteps = {}) {
		this.#checkout = checkout;
		this.#restart = restart;
		this.#install = install;
		this.#installKit = installKit;
	}

	/**
	 * The server's own, on `port`: a packaged app updates through its own updater, and a checkout through this where
	 * `restart` can run the server again, keeping its update record per port. `restart` is `null` where nothing can, as
	 * in a terminal on Windows.
	 */
	static async forServer(port: number, restart: (() => void) | null): Promise<SelfUpdate> {
		const cannot = (reason: string): SelfUpdate => new SelfUpdate(unavailable(reason), () => {});
		if (packagedResources) return cannot("The packaged app updates itself: choose Check for Updates in its app menu.");
		if (restart === null) return cannot("This system cannot run the server again in place, so restart it by hand after a pull, or run it with bun run desktop, which restarts it.");
		const build = await readBuild(sourceDir);
		if ("reason" in build) return new SelfUpdate(build, restart);
		const journal = await UpdateJournal.at(build.dir, port, process.execPath);
		return new SelfUpdate(journal ? { kind: "checkout", build, journal } : unavailable(`${build.dir} has no git directory to keep its update record in.`), restart);
	}

	/**
	 * Once the server listens: clears the update record, which tells the desktop shell this build started, and at an
	 * update's first start brings the starter kit's files up to date in the background. Throws when the record cannot
	 * be cleared, which makes this start a failed one.
	 */
	started(): void {
		const checkout = this.#checkout;
		if (checkout.kind === "checkout" && checkout.journal.started(checkout.build.commit)) void this.#installKit(checkout.build.dir);
	}

	/** Where the server stands, as of the last fetch: this asks origin nothing. */
	status(): Promise<DashboardUpdateStatus> {
		return this.#lane.run(async () => {
			const checkout = this.#checkout;
			if (checkout.kind === "unavailable") return checkout;
			const { branch, commit } = checkout.build;
			return { kind: "checkout", branch, running: commit, behind: await commitsPast(checkout.build), failed: await failedUpdate(checkout) };
		});
	}

	/**
	 * Fetches the branch and counts the commits past the running build, or names the update that did not start while
	 * origin still holds its commit; `null` when there are no commits, the server cannot update, or it restarts: a fetch
	 * then would outlive the restart and hold `.git`'s lock against the new server's check.
	 */
	news(): Promise<DashboardNews | null> {
		return this.#lane.run(async () => {
			const checkout = this.#checkout;
			if (this.#restarting || checkout.kind === "unavailable" || !(await fetchBranch(checkout.build))) return null;
			const commits = await commitsPast(checkout.build);
			if (commits === 0) return null;
			const { branch, commit: running } = checkout.build;
			const failed = await failedUpdate(checkout);
			return failed ? { kind: "dashboard-failed", branch, running, failed } : { kind: "dashboard", branch, running, commits };
		});
	}

	/** The header's What's new: the lines of `CHANGELOG.md` the checkout holds, as of the last fetch; this asks origin nothing. */
	changelog(): Promise<DashboardChangelog> {
		return this.#lane.run(async () => {
			const checkout = this.#checkout;
			if (checkout.kind === "unavailable") return checkout;
			return { kind: "checkout", branch: checkout.build.branch, entries: await readChangelog(checkout.build) };
		});
	}

	/**
	 * Fast-forwards the checkout, installs the packages when `bun.lock` changed, and restarts the server shortly after
	 * answering, once origin holds another commit than the running one. The update record goes from `moving` to
	 * `starting` before the restart; a move or install that fails takes the checkout back first. Rejects with
	 * {@link UpdateRefused} when the checkout cannot fast-forward, or origin still holds the commit that did not start.
	 */
	update(): Promise<DashboardUpdateOutcome> {
		return this.#lane.run(async () => {
			if (this.#restarting) return this.#restarting;
			const checkout = this.#checkout;
			if (checkout.kind === "unavailable") throw new UpdateRefused(checkout.reason);
			const { build, journal } = checkout;
			const { to, lockChanged } = await aim(build);
			if (to === build.commit) return { kind: "current" };
			const blocked = journal.blocking(to);
			if (blocked) {
				const { failure, error } = blocked.failed;
				const last = error === null ? "" : ` Its last output was "${error}".`;
				throw new UpdateRefused(`${didNotStart({ commit: to, failure })}, so omp-agents went back to ${shortCommit(blocked.move.from)}.${last} Update dashboard runs again once origin/${build.branch} has a newer commit.`);
			}
			const move: Move = { branch: build.branch, from: build.commit, to, lockChanged };
			journal.begin(move);
			try {
				await moveTo(build, to);
				if (lockChanged) await this.#install(build.dir);
			} catch (err) {
				const recovery = await journal.recover(null);
				throw recovery.kind === "stuck" ? withMore(err, `omp-agents could not go back to ${shortCommit(build.commit)} either: ${recovery.reason}`) : err;
			}
			journal.handOver(move);
			this.#restarting = { kind: "restarting", from: build.commit, to, installed: lockChanged };
			setTimeout(this.#restart, RESTART_DELAY_MS);
			return this.#restarting;
		});
	}
}
