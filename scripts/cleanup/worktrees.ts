/**
 * Remove linked Git worktrees that have been idle for more than 72 hours.
 * Dry-run is the default. --apply is the only mode that removes a worktree, and it keeps the branch.
 */
import { createHash } from "node:crypto";
import { copyFile, lstat, readdir, readFile, realpath, rm, stat } from "node:fs/promises";
import { tmpdir, homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { canonical, collectProtection, type ProtectionOptions, type ProtectionSnapshot } from "./protection";

const HOUR = 60 * 60 * 1000;
const AGE_MS = 72 * HOUR;
const PATH = ["/opt/homebrew/bin", "/usr/local/bin", process.env.PATH ?? "", "/usr/bin", "/bin", "/usr/sbin"].filter(Boolean).join(":");
const ENV = { ...process.env, PATH, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", GH_PROMPT_DISABLED: "1" };

const DISCOVERY_SKIP = new Set(["node_modules", ".git", ".cache", ".turbo", "Pods", "DerivedData", ".pnpm-store", ".yarn", "coverage", ".venv", "venv", "site-packages"]);
const ACTIVITY_SKIP = new Set([...DISCOVERY_SKIP, "dist", "build", "out", ".next", "target", "vendor", "__pycache__", ".gradle", ".parcel-cache", ".svelte-kit", "storybook-static", ".react-router", ".netlify", ".code-review-graph", ".tanstack", ".expo", ".idea", ".run"]);
const NOISE = new Set([".DS_Store", "Thumbs.db", "desktop.ini", ".localized"]);

interface Listed {
	path: string;
	head: string;
	branch: string | null;
	locked: boolean;
	prunable: boolean;
}

/** A linked worktree in a `<name>-wt` folder under the root whose repository's Git directory no longer exists. */
export interface Orphan {
	path: string;
	repository: string;
}

interface Verdict {
	path: string;
	branch: string;
	reasons: string[];
	unknown: boolean;
	eligible: boolean;
	idleMs: number | null;
}

interface Options extends ProtectionOptions {
	root: string;
	apply: boolean;
}

function text(err: unknown): string {
	return err instanceof Error ? err.message : String(err);
}

async function run(args: string[], cwd?: string, timeoutMs = 30_000, extra: Record<string, string> = {}): Promise<{ code: number; stdout: string; stderr: string }> {
	try {
		const proc = Bun.spawn(args, {
			cwd,
			env: { ...ENV, ...extra },
			stdout: "pipe",
			stderr: "pipe",
			signal: AbortSignal.timeout(timeoutMs),
		});
		const [stdout, stderr, code] = await Promise.all([
			new Response(proc.stdout).text(),
			new Response(proc.stderr).text(),
			proc.exited,
		]);
		return { code, stdout, stderr };
	} catch (err) {
		return { code: 127, stdout: "", stderr: text(err) };
	}
}

async function git(cwd: string, args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
	return run(["git", "-c", "core.quotepath=false", ...args], cwd);
}

function parseWorktrees(stdout: string): Listed[] {
	const listed: Listed[] = [];
	for (const record of stdout.split("\0\0")) {
		if (!record) continue;
		const item: Listed = { path: "", head: "", branch: null, locked: false, prunable: false };
		for (const field of record.split("\0")) {
			if (!field) continue;
			if (field.startsWith("worktree ")) item.path = field.slice("worktree ".length);
			else if (field.startsWith("HEAD ")) item.head = field.slice("HEAD ".length);
			else if (field.startsWith("branch ")) item.branch = field.slice("branch ".length);
			else if (field === "detached" || field.startsWith("detached ")) item.branch = null;
			else if (field === "locked" || field.startsWith("locked ")) item.locked = true;
			else if (field === "prunable" || field.startsWith("prunable ")) item.prunable = true;
		}
		if (item.path) listed.push(item);
	}
	return listed;
}

async function missing(path: string): Promise<boolean> {
	try {
		await lstat(path);
		return false;
	} catch (err) {
		return (err as NodeJS.ErrnoException).code === "ENOENT";
	}
}

/**
 * The repository Git directory that the linked worktree `checkout`, directly in a `<name>-wt` folder of `root`, points
 * at through its `.git` file, when that directory is gone; `null` for any other checkout.
 */
async function orphanRepository(root: string, checkout: string): Promise<string | null> {
	const folder = dirname(checkout);
	if (dirname(folder) !== root || !basename(folder).endsWith("-wt")) return null;
	let pointer: string | undefined;
	try {
		pointer = /^gitdir: (.+)$/m.exec(await readFile(join(checkout, ".git"), "utf8"))?.[1]?.trim();
	} catch {
		return null;
	}
	if (!pointer) return null;
	const admin = resolve(checkout, pointer);
	if (basename(dirname(admin)) !== "worktrees") return null;
	const repository = dirname(dirname(admin));
	return (await missing(repository)) ? repository : null;
}

export async function discover(rootDir: string): Promise<{ listed: Listed[]; orphans: Orphan[]; warnings: string[] }> {
	const root = resolve(rootDir);
	const warnings: string[] = [];
	const orphans: Orphan[] = [];
	const checkouts: string[] = [];
	const walk = async (dir: string): Promise<void> => {
		let entries;
		try {
			entries = await readdir(dir, { withFileTypes: true });
		} catch (err) {
			warnings.push(`cannot read ${dir}: ${text(err)}`);
			return;
		}
		if (entries.some(entry => entry.name === ".git")) {
			checkouts.push(dir);
			return;
		}
		for (const entry of entries) {
			if (!entry.isDirectory() || entry.isSymbolicLink() || DISCOVERY_SKIP.has(entry.name)) continue;
			await walk(join(dir, entry.name));
		}
	};
	await walk(root);
	const seen = new Set<string>();
	const listed: Listed[] = [];
	for (const checkout of checkouts) {
		const common = await git(checkout, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
		if (common.code !== 0) {
			const repository = await orphanRepository(root, checkout);
			if (repository) orphans.push({ path: canonical(checkout), repository });
			else warnings.push(`${checkout}: ${common.stderr.trim() || "cannot read the Git directory"}`);
			continue;
		}
		let key = common.stdout.trim();
		try {
			key = await realpath(key);
		} catch {
			// Keep the path Git reported.
		}
		if (seen.has(key)) continue;
		seen.add(key);
		const list = await git(checkout, ["worktree", "list", "--porcelain", "-z"]);
		if (list.code !== 0) {
			warnings.push(`${checkout}: ${list.stderr.trim() || "cannot list worktrees"}`);
			continue;
		}
		listed.push(...parseWorktrees(list.stdout));
	}
	const byPath = new Map<string, Listed>();
	for (const item of listed) {
		const path = canonical(item.path);
		byPath.set(path, { ...item, path });
	}
	return { listed: [...byPath.values()], orphans, warnings };
}

/** Deletes each orphan nothing holds while its repository is still gone; how many it could not delete. */
export async function removeOrphans(orphans: Orphan[], holds: Record<string, string[]>): Promise<number> {
	let failures = 0;
	for (const orphan of orphans) {
		const held = holds[orphan.path] ?? [];
		if (held.length > 0) {
			console.log(`kept ${orphan.path}: ${held.join("; ")}`);
			continue;
		}
		if (!(await missing(orphan.repository))) {
			console.log(`kept ${orphan.path}: its repository ${orphan.repository} exists again`);
			continue;
		}
		try {
			await rm(orphan.path, { recursive: true, force: true });
			console.log(`removed ${orphan.path}; its repository ${orphan.repository} is gone`);
		} catch (err) {
			failures += 1;
			console.log(`kept ${orphan.path}: ${text(err)}`);
		}
	}
	return failures;
}

function isGenerated(path: string): boolean {
	const parts = path.split("/").filter(Boolean);
	if (parts.some(part => ACTIVITY_SKIP.has(part) || part.startsWith(".venv") || part.endsWith(".egg-info"))) return true;
	if (parts.includes(".husky") && parts.includes("_")) return true;
	const base = parts.at(-1) ?? "";
	return base === ".eslintcache" || base === ".stylelintcache" || base === "vitest.log" || base.includes(".tsbuildinfo");
}

async function fingerprint(path: string): Promise<string | null> {
	try {
		const info = await lstat(path);
		if (!info.isFile() || info.size > 8_000_000) return null;
		const data = await Bun.file(path).arrayBuffer();
		return `${info.size}:${createHash("sha256").update(Buffer.from(data)).digest("hex")}`;
	} catch {
		return null;
	}
}

async function relativeFiles(dir: string): Promise<string[]> {
	const found: string[] = [];
	const stack = [""];
	while (stack.length > 0) {
		const rel = stack.pop()!;
		const current = rel ? join(dir, rel) : dir;
		let entries;
		try {
			entries = await readdir(current, { withFileTypes: true });
		} catch {
			return found;
		}
		for (const entry of entries) {
			const next = rel ? `${rel}/${entry.name}` : entry.name;
			if (entry.isSymbolicLink()) continue;
			if (entry.isDirectory()) stack.push(next);
			else if (entry.isFile()) found.push(next);
		}
	}
	found.sort();
	return found;
}

/** True when `rel` has the same contents in the main checkout, so removing this worktree does not drop it. */
async function sameAsMain(main: string, cwd: string, rel: string): Promise<boolean> {
	const here = join(cwd, rel);
	const there = join(main, rel);
	let local;
	let base;
	try {
		local = await lstat(here);
		base = await lstat(there);
	} catch {
		return false;
	}
	if (local.isSymbolicLink() || base.isSymbolicLink()) return false;
	if (local.isDirectory() && base.isDirectory()) {
		const localFiles = await relativeFiles(here);
		const baseFiles = await relativeFiles(there);
		if (localFiles.length !== baseFiles.length) return false;
		for (let i = 0; i < localFiles.length; i += 1) if (localFiles[i] !== baseFiles[i]) return false;
		for (const file of localFiles) {
			const left = await fingerprint(join(here, file));
			const right = await fingerprint(join(there, file));
			if (left === null || left !== right) return false;
		}
		return true;
	}
	if (!local.isFile() || !base.isFile()) return false;
	const left = await fingerprint(here);
	return left !== null && left === (await fingerprint(there));
}

function personalIgnored(paths: string[]): boolean {
	return paths.some(path => {
		const name = path.split("/").at(-1) ?? path;
		return !isGenerated(path) && !NOISE.has(name);
	});
}

async function newestFile(dir: string): Promise<number> {
	let max = 0;
	const stack = [dir];
	while (stack.length > 0) {
		const current = stack.pop()!;
		let info;
		try {
			info = await lstat(current);
		} catch {
			continue;
		}
		if (info.mtimeMs > max) max = info.mtimeMs;
		if (!info.isDirectory() || info.isSymbolicLink()) continue;
		let entries;
		try {
			entries = await readdir(current, { withFileTypes: true });
		} catch {
			continue;
		}
		for (const entry of entries) {
			if (entry.name === ".git" || entry.isSymbolicLink()) continue;
			const path = join(current, entry.name);
			if (entry.isDirectory() && ACTIVITY_SKIP.has(entry.name)) {
				try {
					const skipped = await lstat(path);
					if (skipped.mtimeMs > max) max = skipped.mtimeMs;
				} catch {
					// A generated directory we cannot stat is not activity.
				}
				continue;
			}
			stack.push(path);
		}
	}
	return max;
}

async function gitMetadataActivity(gitDir: string): Promise<number> {
	let max = 0;
	const files = ["HEAD", "ORIG_HEAD", "FETCH_HEAD", "config", "index", "packed-refs", "logs/HEAD"];
	for (const file of files) {
		try {
			const info = await lstat(join(gitDir, file));
			if (info.mtimeMs > max) max = info.mtimeMs;
		} catch {
			// Optional metadata.
		}
	}
	const logs = join(gitDir, "logs", "refs");
	const stack = [logs];
	while (stack.length > 0) {
		const current = stack.pop()!;
		let entries;
		try {
			entries = await readdir(current, { withFileTypes: true });
		} catch {
			continue;
		}
		for (const entry of entries) {
			const path = join(current, entry.name);
			try {
				const info = await lstat(path);
				if (info.mtimeMs > max) max = info.mtimeMs;
				if (info.isDirectory() && !info.isSymbolicLink()) stack.push(path);
			} catch {
				// A reflog we cannot stat is handled by the caller when the Git dir itself is missing.
			}
		}
	}
	return max;
}

function porcelainPaths(stdout: string): { code: string; path: string }[] {
	const fields = stdout.split("\0");
	const rows: { code: string; path: string }[] = [];
	for (let i = 0; i < fields.length; i += 1) {
		const field = fields[i];
		if (!field) continue;
		const code = field.slice(0, 2);
		const path = field.slice(3);
		rows.push({ code, path });
		if (code.includes("R") || code.includes("C")) i += 1;
	}
	return rows;
}

/** Status against a copy of the index, so a stat refresh does not write the worktree's index. */
async function localChanges(cwd: string, main: string | null): Promise<{ reasons: string[]; unknown: boolean }> {
	const dir = await git(cwd, ["rev-parse", "--path-format=absolute", "--git-dir"]);
	if (dir.code !== 0) return { reasons: ["Git changes could not be read"], unknown: true };
	const index = join(dir.stdout.trim(), "index");
	const copy = join(tmpdir(), `worktree-index-${process.pid}-${Math.random().toString(16).slice(2)}`);
	try {
		await copyFile(index, copy);
	} catch (err) {
		return { reasons: [`Git changes could not be read: ${text(err)}`], unknown: true };
	}
	try {
		const status = await run(["git", "-c", "core.quotepath=false", "status", "--porcelain=v1", "-z", "--untracked-files=normal", "--ignored=matching"], cwd, 30_000, { GIT_INDEX_FILE: copy });
		if (status.code !== 0) return { reasons: ["Git changes could not be read"], unknown: true };
		const rows = porcelainPaths(status.stdout);
		const reasons: string[] = [];
		if (rows.some(row => row.code !== "??" && row.code !== "!!")) reasons.push("uncommitted changes");
		if (rows.some(row => row.code === "??")) reasons.push("untracked files");
		const ignored = rows.filter(row => row.code === "!!").map(row => row.path).filter(path => personalIgnored([path]));
		if (main === null || main === cwd) {
			if (ignored.length > 0) reasons.push("ignored files outside generated directories");
		} else {
			let unique = false;
			for (const rel of ignored) {
				if (!(await sameAsMain(main, cwd, rel))) {
					unique = true;
					break;
				}
			}
			if (unique) reasons.push("ignored files that are not in the main checkout");
		}
		return { reasons, unknown: false };
	} finally {
		await rm(copy, { force: true });
	}
}

async function contained(cwd: string, detached: boolean): Promise<{ reason: string | null; unknown: boolean }> {
	const refs = ["refs/remotes/origin/HEAD", "refs/heads/main", "refs/heads/master"];
	let target: string | null = null;
	for (const ref of refs) {
		const verified = await git(cwd, ["rev-parse", "--verify", "--quiet", ref]);
		if (verified.code === 0 && verified.stdout.trim()) {
			target = ref;
			break;
		}
	}
	if (!target) return { reason: "default branch is unknown", unknown: true };
	const ancestor = await git(cwd, ["merge-base", "--is-ancestor", "HEAD", target]);
	if (ancestor.code === 0) return { reason: null, unknown: false };
	if (ancestor.code !== 1) return { reason: "merge check failed", unknown: true };
	if (detached) return { reason: "detached HEAD is not on the default branch", unknown: false };
	const upstream = await git(cwd, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"]);
	if (upstream.code !== 0) return { reason: "commits are not on the default branch or a remote", unknown: false };
	const ahead = await git(cwd, ["rev-list", "--count", "@{upstream}..HEAD"]);
	if (ahead.code !== 0) return { reason: "upstream check failed", unknown: true };
	if (ahead.stdout.trim() === "0") return { reason: null, unknown: false };
	return { reason: "commits are not on the remote branch", unknown: false };
}

function githubRepo(url: string): string | null {
	const ssh = url.match(/^git@github\.com:([^/]+)\/(.+?)(?:\.git)?$/);
	if (ssh) return `${ssh[1]}/${ssh[2]}`;
	const https = url.match(/^https?:\/\/github\.com\/([^/]+)\/(.+?)(?:\.git)?$/);
	if (https) return `${https[1]}/${https[2]}`;
	const scheme = url.match(/^ssh:\/\/git@github\.com\/([^/]+)\/(.+?)(?:\.git)?$/);
	if (scheme) return `${scheme[1]}/${scheme[2]}`;
	return null;
}

async function openPullRequest(cwd: string, branch: string | null, ghReady: boolean, cache: Map<string, string | null>): Promise<{ reason: string | null; unknown: boolean }> {
	if (!branch) return { reason: null, unknown: false };
	const remote = await git(cwd, ["remote", "get-url", "origin"]);
	if (remote.code !== 0) return { reason: null, unknown: false };
	const repo = githubRepo(remote.stdout.trim());
	if (!repo) return { reason: "pull requests could not be checked for this remote", unknown: true };
	if (!ghReady) return { reason: "GitHub CLI is not authenticated", unknown: true };
	const name = branch.startsWith("refs/heads/") ? branch.slice("refs/heads/".length) : branch;
	const key = `${repo}#${name}`;
	if (cache.has(key)) {
		const cached = cache.get(key) ?? null;
		if (cached === null) return { reason: null, unknown: false };
		return { reason: cached, unknown: cached.startsWith("pull request lookup failed") || cached === "GitHub CLI is not authenticated" };
	}
	const listed = await run(["gh", "pr", "list", "--repo", repo, "--head", name, "--state", "open", "--json", "number,headRefName", "--limit", "20"], cwd, 25_000);
	if (listed.code !== 0) {
		const reason = `pull request lookup failed: ${(listed.stderr || listed.stdout).trim().slice(0, 180)}`;
		cache.set(key, reason);
		return { reason, unknown: true };
	}
	let rows: { headRefName?: string }[] = [];
	try {
		const parsed: unknown = JSON.parse(listed.stdout || "[]");
		if (!Array.isArray(parsed)) throw new Error("not a list");
		rows = parsed as { headRefName?: string }[];
	} catch {
		const reason = "pull request lookup failed: unexpected response";
		cache.set(key, reason);
		return { reason, unknown: true };
	}
	const open = rows.some(row => row.headRefName === name);
	const reason = open ? "open pull request" : null;
	cache.set(key, reason);
	return { reason, unknown: false };
}

const mainCache = new Map<string, string | null>();

async function mainCheckout(cwd: string): Promise<string | null> {
	const common = await git(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
	if (common.code !== 0) return null;
	let key = common.stdout.trim();
	try {
		key = await realpath(key);
	} catch {
		// The path Git reported is still a stable cache key.
	}
	if (mainCache.has(key)) return mainCache.get(key) ?? null;
	const list = await git(cwd, ["worktree", "list", "--porcelain", "-z"]);
	let found: string | null = null;
	if (list.code === 0) {
		for (const item of parseWorktrees(list.stdout)) {
			if ((await isMain(item.path)) === true) {
				found = canonical(item.path);
				break;
			}
		}
	}
	mainCache.set(key, found);
	return found;
}

async function isMain(cwd: string): Promise<boolean | null> {
	const gitDir = await git(cwd, ["rev-parse", "--path-format=absolute", "--git-dir"]);
	const common = await git(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
	if (gitDir.code !== 0 || common.code !== 0) return null;
	try {
		return (await realpath(gitDir.stdout.trim())) === (await realpath(common.stdout.trim()));
	} catch {
		return gitDir.stdout.trim() === common.stdout.trim();
	}
}

async function inspect(item: Listed, protection: ProtectionSnapshot, now: number, ghReady: boolean, cache: Map<string, string | null>): Promise<Verdict> {
	const path = canonical(item.path);
	const reasons = [...(protection.holds[path] ?? [])];
	let unknown = false;
	const branch = item.branch?.replace(/^refs\/heads\//, "") ?? "(detached)";
	let present = false;
	try {
		present = (await stat(path)).isDirectory();
	} catch {
		present = false;
	}
	if (!present) return { path, branch, reasons: [...reasons, "worktree directory is missing"], unknown: false, eligible: false, idleMs: null };
	if (item.locked) reasons.push("locked");
	if (item.prunable) reasons.push("prunable");
	const main = await isMain(path);
	if (main === null) {
		reasons.push("could not tell the main checkout from a linked worktree");
		unknown = true;
	} else if (main) reasons.push("main checkout");
	if (item.branch === "refs/heads/main" || item.branch === "refs/heads/master") reasons.push("default branch");
	const dirt = await localChanges(path, main === true ? null : await mainCheckout(path));
	reasons.push(...dirt.reasons.filter(reason => main !== true || !reason.startsWith("ignored files")));
	unknown ||= dirt.unknown;
	let gitDir = "";
	const dir = await git(path, ["rev-parse", "--path-format=absolute", "--git-dir"]);
	if (dir.code !== 0) {
		reasons.push("Git directory is unreadable");
		unknown = true;
	} else {
		try {
			gitDir = await realpath(dir.stdout.trim());
		} catch {
			gitDir = dir.stdout.trim();
		}
	}
	let filesAt = 0;
	try {
		filesAt = await newestFile(path);
	} catch (err) {
		reasons.push(`working tree could not be read: ${text(err)}`);
		unknown = true;
	}
	const metaAt = gitDir ? await gitMetadataActivity(gitDir) : 0;
	const sessionAt = protection.lastActivity[path] ?? 0;
	const activity = Math.max(filesAt, metaAt, sessionAt);
	const idleMs = activity > 0 ? now - activity : null;
	if (idleMs === null) {
		reasons.push("no activity evidence");
		unknown = true;
	} else if (idleMs <= AGE_MS) reasons.push(idleMs < HOUR ? "touched recently" : `touched ${Math.floor(idleMs / HOUR)}h ago`);
	const commits = await contained(path, item.branch === null);
	if (commits.reason) reasons.push(commits.reason);
	unknown ||= commits.unknown;
	const needsPullRequest = reasons.length === 0;
	if (needsPullRequest) {
		const pr = await openPullRequest(path, item.branch, ghReady, cache);
		if (pr.reason) reasons.push(pr.reason);
		unknown ||= pr.unknown;
	}
	const unique = [...new Set(reasons)];
	return { path, branch, reasons: unique, unknown, eligible: unique.length === 0 && !unknown, idleMs };
}

function printReport(mode: string, root: string, now: number, warnings: string[], fatal: string[], verdicts: Verdict[], orphans: Orphan[]): void {
	const eligible = verdicts.filter(item => item.eligible);
	const held = verdicts.filter(item => !item.eligible);
	const lines = [
		`worktree cleanup: ${mode}`,
		`root: ${root}`,
		`cutoff: ${new Date(now - AGE_MS).toISOString()} (older than 72h)`,
		`worktrees: ${verdicts.length}`,
		"",
	];
	if (warnings.length > 0) {
		lines.push("warnings:");
		for (const warning of warnings) lines.push(`- ${warning}`);
		lines.push("");
	}
	if (orphans.length > 0) {
		lines.push(`orphans, whose repository is gone: ${orphans.length}`);
		for (const orphan of orphans) lines.push(`- ${orphan.path}  ${orphan.repository}`);
		lines.push("");
	}
	if (fatal.length > 0) {
		lines.push("protection failed; nothing will be removed:");
		for (const item of fatal) lines.push(`- ${item}`);
		lines.push("");
	}
	lines.push(`eligible: ${eligible.length}`);
	for (const item of eligible) lines.push(`- ${item.path}  ${item.branch}  idle ${item.idleMs === null ? "unknown" : `${Math.floor(item.idleMs / HOUR)}h`}`);
	lines.push("");
	lines.push(`held: ${held.length}`);
	for (const item of held) {
		lines.push(`- ${item.path}  ${item.branch}`);
		for (const reason of item.reasons) lines.push(`  ${reason}`);
	}
	lines.push("");
	lines.push(`${eligible.length} eligible, ${held.length} held, ${fatal.length} protection failures.`);
	console.log(lines.join("\n"));
}

async function refreshOne(path: string): Promise<Listed | null> {
	const list = await git(path, ["worktree", "list", "--porcelain", "-z"]);
	if (list.code !== 0) return null;
	return parseWorktrees(list.stdout).find(item => canonical(item.path) === path) ?? null;
}

async function apply(verdicts: Verdict[], options: Options, now: number, ghReady: boolean): Promise<number> {
	let failures = 0;
	const cache = new Map<string, string | null>();
	for (const verdict of verdicts.filter(item => item.eligible)) {
		const protection = await collectProtection([verdict.path], options);
		if (protection.fatal.length > 0) {
			failures += 1;
			console.log(`kept ${verdict.path}: ${protection.fatal.join("; ")}`);
			continue;
		}
		const listed = await refreshOne(verdict.path);
		if (!listed) {
			failures += 1;
			console.log(`kept ${verdict.path}: it is no longer a registered worktree`);
			continue;
		}
		const again = await inspect(listed, protection, Date.now(), ghReady, cache);
		if (!again.eligible) {
			console.log(`kept ${verdict.path}: ${again.reasons.join("; ") || "no longer eligible"}`);
			continue;
		}
		const removed = await git(verdict.path, ["worktree", "remove", "--", verdict.path]);
		if (removed.code !== 0) {
			failures += 1;
			console.log(`kept ${verdict.path}: ${(removed.stderr || removed.stdout).trim()}`);
			continue;
		}
		console.log(`removed ${verdict.path}; branch ${verdict.branch} kept`);
	}
	void now;
	return failures;
}

function help(): void {
	console.log(`usage: worktrees.ts [--dry-run | --apply] [--root DIR] [--home DIR] [--config-dir DIR] [--dashboard-url URL]

Find linked Git worktrees of checkouts under DIR (default ~/code), including
worktrees that live outside DIR; a missing DIR has nothing to clean. A worktree is eligible only after more than
72 hours without activity and only when every safety check passes.

Activity is the newest of working-file mtimes, the worktree's Git metadata and
reflogs, and omp or Cursor session activity. Ignored files count. Generated
trees such as node_modules are not walked. Commit dates are not used.

The default is --dry-run: print candidates and remove nothing.
--apply removes each eligible worktree with \`git worktree remove\` and keeps
the branch. It does not pass --force.

A linked worktree directly in a \`<name>-wt\` folder of DIR whose repository's
Git directory no longer exists is an orphan: --apply deletes it unless a live
or pinned session, a process, or an open Cursor window holds it.

Held back: the main checkout, a locked, prunable, or missing worktree, a dirty
tree, ignored files that are not already in the main checkout, an open pull
request, commits that are not merged or pushed, a live or pinned session, a
process working inside the tree, an open Cursor window, and any check that
cannot be completed.`);
}

function parseArgs(argv: string[]): Options | "help" {
	const options: Options = { root: join(homedir(), "code"), apply: false };
	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i]!;
		const value = argv[i + 1];
		if (arg === "--help" || arg === "-h") return "help";
		if (arg === "--dry-run") options.apply = false;
		else if (arg === "--apply") options.apply = true;
		else if (arg === "--root" && value) {
			options.root = value;
			i += 1;
		} else if (arg === "--home" && value) {
			options.home = value;
			i += 1;
		} else if (arg === "--config-dir" && value) {
			options.configDir = value;
			i += 1;
		} else if (arg === "--dashboard-url" && value) {
			options.dashboardUrl = value;
			i += 1;
		} else throw new Error(`unknown argument ${arg}`);
	}
	if (argv.includes("--apply") && argv.includes("--dry-run")) throw new Error("pass only one of --apply and --dry-run");
	return options;
}

const ghAuth = { ready: false, checked: false };

async function githubReady(): Promise<boolean> {
	if (!ghAuth.checked) {
		const auth = await run(["gh", "auth", "status"], undefined, 20_000);
		ghAuth.ready = auth.code === 0;
		ghAuth.checked = true;
	}
	return ghAuth.ready;
}

async function main(): Promise<number> {
	let options: Options | "help";
	try {
		options = parseArgs(process.argv.slice(2));
	} catch (err) {
		console.error(text(err));
		return 2;
	}
	if (options === "help") {
		help();
		return 0;
	}
	if (await missing(options.root)) {
		console.log(`no ${options.root}: no worktrees to clean`);
		return 0;
	}
	try {
		const rootStat = await stat(options.root);
		if (!rootStat.isDirectory()) throw new Error(`${options.root} is not a directory`);
	} catch (err) {
		console.error(text(err));
		return 1;
	}
	const now = Date.now();
	const { listed, orphans, warnings } = await discover(options.root);
	const paths = listed.map(item => canonical(item.path));
	const protection = await collectProtection([...paths, ...orphans.map(orphan => orphan.path)], options);
	const ghReady = await githubReady();
	const cache = new Map<string, string | null>();
	const verdicts: Verdict[] = [];
	for (const item of listed) verdicts.push(await inspect({ ...item, path: canonical(item.path) }, protection, now, ghReady, cache));
	verdicts.sort((a, b) => a.path.localeCompare(b.path));
	const blocked = protection.fatal.length > 0;
	for (const verdict of verdicts) if (blocked) verdict.eligible = false;
	printReport(options.apply && !blocked ? "apply" : "dry-run", options.root, now, warnings, protection.fatal, verdicts, orphans);
	if (blocked) return 1;
	if (!options.apply) return verdicts.some(item => item.unknown) ? 1 : 0;
	const failures = (await removeOrphans(orphans, protection.holds)) + (await apply(verdicts, options, now, ghReady));
	return failures > 0 || verdicts.some(item => item.unknown && item.eligible) ? 1 : 0;
}

if (import.meta.main) process.exit(await main());
