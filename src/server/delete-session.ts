/** Deleting a conversation for good: its omp stops, its files go, and no list names it after. */
import { rm } from "node:fs/promises";
import { forgetSessions } from "../omp/forget-sessions";
import { readSessionHeader, type SavedSession } from "../omp/sessions";
import { artifactsDir, subagentFiles } from "../subagents";
import type { ListRegistry } from "./list-registry";

export interface DeleteSessionDeps {
	/** The listed session file of `sessionId`, `null` once it is gone. */
	savedOf(sessionId: string): SavedSession | null;
	/** Ends the omp that runs conversation `sessionId`, as **End session** does, and settles once it stopped; `false` when none runs it. */
	endLive(sessionId: string): Promise<boolean>;
	lists: Pick<ListRegistry, "apply" | "applyModule">;
	/** Lists the session files again, so the roster drops the deleted conversation. */
	refresh(): Promise<void>;
}

/**
 * Deletes conversation `sessionId`: ends its omp first, then removes every file of it, each earlier file it continues
 * too, with their subagents' transcripts and artifacts, and drops it from the pins, the archive, and its project.
 * Only omp conversations can be deleted; Claude Code's and Codex's files stay theirs.
 */
export async function deleteSession(deps: DeleteSessionDeps, sessionId: string): Promise<void> {
	if ((deps.savedOf(sessionId)?.source ?? "omp") !== "omp") throw new Error("Only omp conversations can be deleted here.");
	const ended = await deps.endLive(sessionId);
	const chain: SavedSession[] = [];
	for (let file = deps.savedOf(sessionId); file && !chain.includes(file); file = file.continuationOf === undefined ? null : deps.savedOf(file.continuationOf)) chain.push(file);
	// A private conversation's end already deleted its files, and one that never wrote a file has none.
	if (chain.length === 0 && !ended) throw new Error("This conversation's file is gone.");
	const files = chain.map(file => file.path);
	const subagents = (await Promise.all(files.map(subagentFiles))).flat();
	const subagentIds = (await Promise.all(subagents.map(readSessionHeader))).flatMap(header => (header ? [header.id] : []));
	await forgetSessions([...chain.map(file => file.id), ...subagentIds], [...files, ...subagents]);
	await Promise.all(files.flatMap(path => [rm(path, { force: true }), rm(artifactsDir(path), { recursive: true, force: true })]));
	const sessionIds = [...new Set([sessionId, ...chain.map(file => file.id)])];
	deps.lists.apply("pins", { op: "unpin", sessionIds });
	deps.lists.apply("archived", { op: "unarchive", sessionIds });
	for (const id of sessionIds) deps.lists.applyModule("projects", { op: "leave", sessionId: id });
	await deps.refresh();
}
