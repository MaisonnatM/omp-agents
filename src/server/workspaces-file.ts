/** The directories Settings → Workspaces added and hid, saved in `workspaces.json`. */
import { isAbsoluteDir } from "../shared/any-path";
import { linkSync, readFileSync, unlinkSync } from "node:fs";
import { ReducerFile } from "../fs";
import { errorText, isObject } from "../json";
import { applyWorkspace, NO_WORKSPACES, type WorkspaceChange, type WorkspaceList } from "../shared/workspaces";

const isPaths = (value: unknown): value is string[] => Array.isArray(value) && value.every(entry => typeof entry === "string" && isAbsoluteDir(entry));

/** The list `value` holds; a `personal` list an older version wrote is dropped, and a list from before the order gets none. */
function parseWorkspaces(value: unknown): WorkspaceList | null {
	if (!isObject(value) || !isPaths(value.added) || !isPaths(value.hidden)) return null;
	if (value.order === undefined) return { added: value.added, hidden: value.hidden, order: [] };
	return isPaths(value.order) ? { added: value.added, hidden: value.hidden, order: value.order } : null;
}

/** Whether the file at `path` holds a workspace list. */
function holdsWorkspaces(path: string): boolean {
	try {
		return parseWorkspaces(JSON.parse(readFileSync(path, "utf8"))) !== null;
	} catch {
		return false;
	}
}

/**
 * Moves `oldPath`, where an older version saved the list, to `path`, when it holds a workspace list; a file there in any
 * other shape is not this list and stays. Linking then unlinking never replaces `path`, which a server beside this one may
 * have written: when `path` exists the old file stays, and when another server moved it first there is nothing to move.
 * Runs before anything reads either file.
 */
export function adoptOldWorkspaces(oldPath: string, path: string): void {
	if (!holdsWorkspaces(oldPath)) return;
	try {
		linkSync(oldPath, path);
		unlinkSync(oldPath);
	} catch (err) {
		if (isObject(err) && (err.code === "EEXIST" || err.code === "ENOENT")) return;
		console.error(`omp-agents: cannot move ${oldPath}: ${errorText(err)}`);
	}
}

export class WorkspacesFile extends ReducerFile<WorkspaceList, [WorkspaceChange]> {
	constructor(path: string) {
		super(path, { parse: parseWorkspaces, holds: "a workspace list", empty: NO_WORKSPACES, reduce: applyWorkspace });
	}
}
