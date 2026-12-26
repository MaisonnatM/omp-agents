/**
 * Settings sync's project memory: one file per GitHub repository in the sync repository, merged memory by memory with
 * each checkout's `refs/omp/memory`. What a checkout last synced is a ref beside its memory, so a repository this machine
 * lacks, or clones again, never reads as one whose memories were deleted.
 */
import { commitOf, docText, EMPTY, type Memory, type MemoryDoc, memoryTip, parseDoc, readMemory, replaceMemory, type Slug, swapDoc } from "../templates/omp/agent/extensions/project-memory/memory";
import { placeOf } from "../templates/omp/agent/extensions/project-memory/repo";
import { errorText } from "./json";
import { run } from "./proc";
import { parseRemote } from "./shared/github";
import { neverSynced, type SyncSkip } from "./shared/settings-sync";
import type { RepoFile } from "./sync-repo";

/** The session name a sync's memory commits record. */
const SYNC_SESSION = "settings-sync";

const sameMemory = (a: Memory | undefined, b: Memory | undefined): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * Merges two docs memory by memory: a side that did not change one since `base` takes the other's. A memory both changed
 * keeps the later day's, the remote's on the same day, since other machines already have it; a change wins over a delete.
 */
export function mergeDocs(base: MemoryDoc, local: MemoryDoc, remote: MemoryDoc): MemoryDoc {
	const memories: Record<Slug, Memory> = {};
	for (const slug of new Set([...Object.keys(local.memories), ...Object.keys(remote.memories)] as Slug[])) {
		const [was, mine, theirs] = [base.memories[slug], local.memories[slug], remote.memories[slug]];
		let kept: Memory | undefined;
		if (sameMemory(mine, was)) kept = theirs;
		else if (sameMemory(theirs, was)) kept = mine;
		else kept = mine && (!theirs || mine.updated > theirs.updated) ? mine : theirs;
		if (kept) memories[slug] = kept;
	}
	return { memories };
}

/** One checkout's memory in a sync: what it held, and what both sides hold after. */
interface MemoryMerge {
	path: string;
	commonDir: string;
	/** The ref that names what this checkout last synced with this remote. */
	syncedRef: string;
	local: MemoryDoc;
	merged: MemoryDoc;
	/** The merge changes this checkout's memory. */
	received: boolean;
}

/** The `owner/name`, in lowercase, of the GitHub repository `root`'s `origin` names; `null` for another host or no `origin`. */
export async function githubSlug(root: string): Promise<string | null> {
	const { code, stdout } = await run(["git", "-C", root, "remote", "get-url", "origin"]);
	const repo = code === 0 ? parseRemote(stdout) : null;
	return repo && `${repo.owner}/${repo.repo}`.toLowerCase();
}

function parseRemoteDoc(path: string, text: string): MemoryDoc {
	try {
		return parseDoc(text);
	} catch (error) {
		throw new Error(`${path} from the remote is not a project memory: ${errorText(error)}`);
	}
}

/** Merges the memory of each checkout in `roots` with `remote`'s files, changing nothing; `baseRef` tells one sync remote from another. */
export async function planMemories(
	roots: readonly string[],
	remote: ReadonlyMap<string, RepoFile>,
	baseRef: string,
	holdsCredential: (text: string) => boolean,
): Promise<{ repos: MemoryMerge[]; toRemote: Map<string, RepoFile>; skipped: SyncSkip[] }> {
	const repos: MemoryMerge[] = [];
	const toRemote = new Map<string, RepoFile>();
	const skipped: SyncSkip[] = [];
	const syncedRef = `refs/omp/memory-synced/${baseRef.slice(baseRef.lastIndexOf("/") + 1)}`;
	for (const root of roots) {
		const slug = await githubSlug(root);
		const path = slug && `memory/${slug}.json`;
		const commonDir = path && placeOf(root)?.root.commonDir;
		if (!path || !commonDir || neverSynced(path)) continue;
		// Two clones of one repository merge in turn, so the second starts from what the first sends.
		const theirs = (toRemote.get(path) ?? remote.get(path))?.text;
		const tip = memoryTip(commonDir);
		if (tip === null && theirs === undefined) continue;
		const local = readMemory(commonDir, tip);
		// With either side gone, nothing was deleted from it: it starts again from the other.
		const base = tip !== null && theirs !== undefined ? readMemory(commonDir, commitOf(commonDir, syncedRef)) : EMPTY;
		const merged = mergeDocs(base, local, theirs === undefined ? EMPTY : parseRemoteDoc(path, theirs));
		const text = docText(merged);
		if (holdsCredential(text)) {
			skipped.push({ path, reason: "credential" });
			continue;
		}
		if (text !== theirs) toRemote.set(path, { text, executable: false });
		repos.push({ path, commonDir, syncedRef, local, merged, received: text !== docText(local) });
	}
	return { repos, toRemote, skipped };
}

/** Writes each merge to its checkout's memory, over a memory a session changed meanwhile only as another merge would, and records what was synced. */
export function applyMemories(merges: readonly MemoryMerge[]): void {
	for (const { commonDir, syncedRef, local, merged } of merges) {
		replaceMemory(commonDir, SYNC_SESSION, "Sync from another computer", now => mergeDocs(local, now, merged));
		const synced = commitOf(commonDir, syncedRef);
		if (synced && docText(readMemory(commonDir, synced)) === docText(merged)) continue;
		const lost = swapDoc(commonDir, syncedRef, synced, merged, "Synced", SYNC_SESSION);
		if (lost !== null) throw new Error(`Could not record the synced project memory: ${lost}`);
	}
}
