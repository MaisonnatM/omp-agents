/** The directories Settings → Workspaces adds to the ones sessions ran in, the ones it hides, and the order it puts them in. */
import { isObject } from "../json";
import { isInside, isWindowsPath, segmentsOf } from "./any-path";

/** Absolute directories, or the page's rows for them; one in both lists is hidden, and showing it offers it again as added. */
export interface WorkspaceList<Entry = string> {
	/** Offered as workspaces, even before a session runs there. */
	added: Entry[];
	/** Left out of the pickers and the sidebar, with their sessions. */
	hidden: Entry[];
	/** The workspaces the user put in order, first to last; every other one follows them, in the order sessions give. */
	order: Entry[];
}

export type WorkspaceChange = { op: "add" | "hide" | "show"; cwd: string } | { op: "order"; cwds: string[] };

/** A directory as the page shows it, `~` for the home directory. */
export interface Workspace {
	cwd: string;
	cwdDisplay: string;
}

/** `path` with home directory `home` shortened to `~`, as a `cwdDisplay` shows it. */
export const displayPathIn = (path: string, home: string): string => (path === home || isInside(path, home) ? `~${isWindowsPath(home) ? path.slice(home.length).replaceAll("\\", "/") : path.slice(home.length)}` : path);

/** One folder of a {@link DirectoryListing}: its name, and its full path on the computer that listed it. */
export interface DirectoryEntry {
	name: string;
	path: string;
}

/** `GET` {@link DIRECTORIES_PATH}`?path=`: the folders directly inside `path` on the server's own computer, `path` absolute in that computer's form, `~` or no `path` meaning its home directory. */
export interface DirectoryListing {
	path: string;
	entries: DirectoryEntry[];
}

/** The route each server answers with a {@link DirectoryListing} of its own disk, which the directory picker browses. */
export const DIRECTORIES_PATH = "/api/directories";

const isDirectoryEntry = (value: unknown): value is DirectoryEntry => isObject(value) && typeof value.name === "string" && typeof value.path === "string";

/** `value` as a {@link DirectoryListing}, every field checked and nothing else kept; `null` when it is not one. */
export function parseDirectoryListing(value: unknown): DirectoryListing | null {
	if (!isObject(value)) return null;
	const { path, entries } = value;
	return typeof path === "string" && Array.isArray(entries) && entries.every(isDirectoryEntry) ? { path, entries: entries.map(({ name, path: entryPath }) => ({ name, path: entryPath })) } : null;
}

/**
 * The folder a directory picker's typed text browses and the start of a name it filters that folder's folders by:
 * `~/co` browses `~/` for names starting `co`, `C:\Users\` browses `C:\Users\` for any; `null` for text that names no
 * folder, such as a workspace search.
 */
export function browseTarget(typed: string): { dir: string; filter: string } | null {
	const cut = Math.max(typed.lastIndexOf("/"), typed.lastIndexOf("\\"));
	if (cut >= 0) return { dir: typed.slice(0, cut + 1), filter: typed.slice(cut + 1) };
	return typed === "~" ? { dir: "~", filter: "" } : null;
}

export const NO_WORKSPACES: WorkspaceList = { added: [], hidden: [], order: [] };

/** `workspaces` with the ones `order` names first, in its order, then the rest as they came. */
export function inOrder<W extends { cwd: string }>(workspaces: readonly W[], order: readonly string[]): W[] {
	const rank = new Map(order.map((cwd, index) => [cwd, index]));
	return workspaces.toSorted((a, b) => (rank.get(a.cwd) ?? order.length) - (rank.get(b.cwd) ?? order.length));
}

/** The General workspace as the page shows its directory: the sessions run outside every repository of the home folder count in it. */
export const GENERAL_DISPLAY = "~/code";

/** A workspace's name on the page: `general` for the General workspace, else its folder's name. */
export const workspaceName = (cwdDisplay: string): string => (cwdDisplay === GENERAL_DISPLAY ? "general" : (segmentsOf(cwdDisplay).pop() ?? cwdDisplay));

// `/var/folders` holds macOS's per-user `$TMPDIR`, where `mktemp -d` puts its directories.
const TEMP_ROOTS = ["/tmp", "/private/tmp", "/var/folders", "/private/var/folders"];
const WINDOWS_TEMP = /^[a-z]:\\(?:Windows|Users\\[^\\]+\\AppData\\Local)\\Temp(?:\\|$)/i;

/** Whether `dir` is a temp root or under one: no picker, list, or project list offers it. */
export const inTempDir = (dir: string): boolean => WINDOWS_TEMP.test(dir) || TEMP_ROOTS.some(root => dir === root || isInside(dir, root));

/** Whether `dir` is in an app's own data, a dot folder or a `Library` folder such as `~/.cache` or `~/Library`: no session there lists it as a workspace. */
export const inAppData = (dir: string): boolean => segmentsOf(dir).some(part => part.startsWith(".") || part === "Library" || (part === "AppData" && isWindowsPath(dir)));

/** `entries` with `entry` once, the same array when it already holds it. */
const withEntry = (entries: string[], entry: string): string[] => (entries.includes(entry) ? entries : [...entries, entry]);
const withoutEntry = (entries: string[], entry: string): string[] => entries.filter(other => other !== entry);

/** `list` after `change`, or `list` itself when it changes nothing. Adding also shows a hidden directory. */
export function applyWorkspace(list: WorkspaceList, change: WorkspaceChange): WorkspaceList {
	if (change.op === "order") {
		const order = [...new Set(change.cwds)];
		return order.length === list.order.length && order.every((cwd, index) => list.order[index] === cwd) ? list : { ...list, order };
	}
	const { cwd } = change;
	let next: WorkspaceList;
	switch (change.op) {
		case "add":
			next = { ...list, added: withEntry(list.added, cwd), hidden: withoutEntry(list.hidden, cwd) };
			break;
		case "hide":
			next = { ...list, hidden: withEntry(list.hidden, cwd) };
			break;
		case "show":
			next = { ...list, hidden: withoutEntry(list.hidden, cwd) };
			break;
		default: {
			const unhandled: never = change;
			return unhandled;
		}
	}
	// Each list only gains or loses `cwd`, so equal lengths mean nothing changed.
	return next.added.length === list.added.length && next.hidden.length === list.hidden.length ? list : next;
}
