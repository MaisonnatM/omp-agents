/**
 * Settings sync's design guides: each GitHub repository's `.omp/design`, its guide, sources, verdicts, and example
 * images, merged file by file by git blob id, so a sync reads from the remote only what changed. What a checkout last
 * synced is a ref in the sync repository, so a checkout that never had a guide never reads as one that deleted it.
 */
import { appendFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { githubSlug } from "./memory-sync";
import { run, runChecked } from "./proc";
import { neverSynced, type SyncConflict, type SyncSide, type SyncSkip } from "./shared/settings-sync";
import { blobId, plainPath, type RepoChange, type SyncRepo } from "./sync-repo";

/** The directory of every design guide in the sync repository. */
export const DESIGN_DIR = "design";
const MAX_BYTES = 10 * 1024 * 1024;
const SHOWN_CHARS = 20_000;

const isText = (path: string): boolean => extname(path) === ".md";

/** How a guide's text travels, as every other synced file's does. */
export interface DesignText {
	portable(text: string): string;
	holdsCredential(text: string): boolean;
}

/** One checkout's guide in a sync. */
interface DesignMerge {
	root: string;
	/** Its directory in the sync repository. */
	prefix: string;
	/** The ref that names the commit this checkout last synced. */
	syncedRef: string;
	/** The blob id of each file the checkout held, by repository path. */
	local: ReadonlyMap<string, string>;
	/** What changes in the checkout: a blob id, or `null` for a delete. */
	toLocal: Map<string, string | null>;
}

export interface DesignPlan {
	conflicts: SyncConflict[];
	repos: DesignMerge[];
	toRemote: Map<string, RepoChange>;
	skipped: SyncSkip[];
}

/** A guide file's bytes as sync carries them. */
async function carried(file: string, text: DesignText): Promise<Uint8Array<ArrayBuffer>> {
	const bytes = new Uint8Array(await readFile(file));
	return isText(file) ? new TextEncoder().encode(text.portable(new TextDecoder().decode(bytes))) : bytes;
}

async function readGuide(root: string, prefix: string, text: DesignText): Promise<{ files: Map<string, Uint8Array<ArrayBuffer>>; skipped: SyncSkip[] }> {
	const top = join(root, ".omp", "design");
	const files = new Map<string, Uint8Array<ArrayBuffer>>();
	const skipped: SyncSkip[] = [];
	for (const entry of await readdir(top, { withFileTypes: true, recursive: true }).catch(() => [])) {
		const file = join(entry.parentPath, entry.name);
		const path = `${prefix}/${relative(top, file).replaceAll(sep, "/")}`;
		if (entry.isDirectory() || neverSynced(path) || !plainPath(path)) continue;
		if (!entry.isFile()) {
			skipped.push({ path, reason: "link" });
			continue;
		}
		const bytes = await carried(file, text);
		if (bytes.length > MAX_BYTES) skipped.push({ path, reason: "large" });
		else if (isText(path) && text.holdsCredential(new TextDecoder().decode(bytes))) skipped.push({ path, reason: "credential" });
		else files.set(path, bytes);
	}
	return { files, skipped };
}

/** Merges two changes to one text; with `union`, for a list each side only adds to, both sides' lines stay, else `null` when they touch the same lines. */
async function mergeText(base: Uint8Array, local: Uint8Array, remote: Uint8Array, union: boolean): Promise<Uint8Array<ArrayBuffer> | null> {
	const dir = await mkdtemp(join(tmpdir(), "omp-agents-design-"));
	try {
		const [mine, was, theirs] = [join(dir, "local"), join(dir, "base"), join(dir, "remote")];
		await Promise.all([writeFile(mine, local), writeFile(was, base), writeFile(theirs, remote)]);
		const { code, stdout, stderr } = await run(["git", "merge-file", "-p", ...(union ? ["--union"] : []), mine, was, theirs]);
		// The exit code counts the conflicts, up to 127; above that git failed.
		if (code > 127) throw new Error(`git merge-file failed: ${stderr.trim()}`);
		return code === 0 ? new TextEncoder().encode(stdout) : null;
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/**
 * Merges the design guide of each checkout in `roots` with the remote's, writing only blobs to the sync repository. A
 * guide git tracks travels with its repository instead. Of several clones of one repository, the first by path syncs.
 */
export async function planDesigns(
	roots: readonly string[],
	repo: SyncRepo,
	head: string | null,
	baseRef: string,
	choices: Readonly<Record<string, SyncSide>>,
	text: DesignText,
): Promise<DesignPlan> {
	const plan: DesignPlan = { conflicts: [], repos: [], toRemote: new Map(), skipped: [] };
	const theirs = head ? await repo.tree(head, DESIGN_DIR) : new Map<string, string>();
	const seen = new Set<string>();
	for (const root of [...roots].sort()) {
		const slug = await githubSlug(root);
		if (!slug || seen.has(slug)) continue;
		seen.add(slug);
		if ((await runChecked(["git", "-C", root, "ls-files", "--", ".omp/design"])).trim()) continue;
		const prefix = `${DESIGN_DIR}/${slug}`;
		const { files, skipped } = await readGuide(root, prefix, text);
		plan.skipped.push(...skipped);
		const local = new Map([...files].map(([path, bytes]) => [path, blobId(bytes)]));
		const remote = new Map([...theirs].filter(([path]) => path.startsWith(`${prefix}/`)));
		if (local.size === 0 && remote.size === 0) continue;
		const syncedRef = `refs/omp-agents/design/${baseRef.slice(baseRef.lastIndexOf("/") + 1)}/${blobId(new TextEncoder().encode(root))}`;
		// With either side gone, nothing was deleted from it: it starts again from the other.
		const synced = local.size > 0 && remote.size > 0 ? await repo.resolve(syncedRef) : null;
		const base = synced ? await repo.tree(synced, prefix) : new Map<string, string>();
		const toLocal = new Map<string, string | null>();
		for (const path of [...new Set([...local.keys(), ...remote.keys()])].sort()) {
			if (neverSynced(path) || !plainPath(path) || skipped.some(skip => skip.path === path)) continue;
			const [b, l, r] = [base.get(path), local.get(path), remote.get(path)];
			let kept: string | undefined;
			if (l === r || r === b) kept = l;
			else if (l === b) kept = r;
			// A change wins over a delete.
			else if (!l || !r) kept = l ?? r;
			else if (choices[path]) kept = choices[path] === "local" ? l : r;
			else {
				const mine = files.get(path) as Uint8Array<ArrayBuffer>;
				const other = isText(path) ? await repo.blob(r) : null;
				const merged = other && (await mergeText(b ? await repo.blob(b) : new Uint8Array(), mine, other, path !== `${prefix}/guide.md`));
				if (!merged) {
					const shown = (bytes: Uint8Array | null): string => (bytes ? new TextDecoder().decode(bytes).slice(0, SHOWN_CHARS) : "An image");
					plan.conflicts.push({ path, item: "design-guides", local: shown(other && mine), remote: shown(other) });
					continue;
				}
				kept = await repo.store(merged);
			}
			if (kept !== r) {
				const mine = files.get(path);
				if (kept && kept === l && mine) await repo.store(mine);
				plan.toRemote.set(path, kept ? { oid: kept } : null);
			}
			if (kept !== l) toLocal.set(path, kept ?? null);
		}
		plan.repos.push({ root, prefix, syncedRef, local, toLocal });
	}
	return plan;
}

/** Keeps a guide sync wrote out of the repository's commits, for a repository that does not ignore it yet. */
async function keepOutOfGit(root: string): Promise<void> {
	if ((await run(["git", "-C", root, "check-ignore", "--quiet", ".omp/design/guide.md"])).code === 0) return;
	const exclude = resolve(root, (await runChecked(["git", "-C", root, "rev-parse", "--git-path", "info/exclude"])).trim());
	await mkdir(dirname(exclude), { recursive: true });
	await appendFile(exclude, "\n.omp/design/\n");
}

/**
 * Writes each merge to its checkout and records `applied` as what it synced. A file changed here since it was read keeps
 * that change, and the checkout its old record, so the next sync merges the two.
 */
export async function applyDesigns(merges: readonly DesignMerge[], repo: SyncRepo, applied: string, text: DesignText): Promise<void> {
	for (const { root, prefix, syncedRef, local, toLocal } of merges) {
		if (toLocal.size > 0) await keepOutOfGit(root);
		let changed = false;
		for (const [path, oid] of toLocal) {
			const file = join(root, ".omp", "design", path.slice(prefix.length + 1));
			const now = await carried(file, text).then(blobId, () => undefined);
			if (now !== local.get(path)) changed = true;
			else if (oid === null) await rm(file, { force: true });
			else {
				await mkdir(dirname(file), { recursive: true });
				await writeFile(file, await repo.blob(oid));
			}
		}
		if (!changed) await repo.setRef(syncedRef, applied);
	}
}
