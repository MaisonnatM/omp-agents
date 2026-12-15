/** What each server says of its own computer: its facts, and the folders of a directory, which a laptop that paired with it reads to start sessions there. */
import type { Dirent } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { SYSTEM_FACTS_PATH } from "../shared/machines";
import { DIRECTORIES_PATH, type DirectoryEntry, type DirectoryListing } from "../shared/workspaces";
import { answer, fail } from "./http";
import type { RouteKit, Routes } from "./route-kit";
import { systemFacts } from "./system-facts";

/** The most folders a listing holds, so a folder of thousands stays a small answer. */
const MAX_ENTRIES = 1_000;

const byName = new Intl.Collator(undefined, { sensitivity: "base" });

/** The absolute directory `typed` names: no text or `~` the home directory, `~/x` or `~\x` under it; `null` for any other relative path. */
function directoryPath(typed: string): string | null {
	if (typed === "" || typed === "~") return homedir();
	if (/^~[/\\]/.test(typed)) return resolve(homedir(), typed.slice(2));
	return isAbsolute(typed) ? resolve(typed) : null;
}

/** Whether `entry` of `dir` is a folder, following a symbolic link to one. */
async function isFolder(dir: string, entry: Dirent): Promise<boolean> {
	if (entry.isDirectory()) return true;
	return entry.isSymbolicLink() && (await stat(join(dir, entry.name)).then(link => link.isDirectory(), () => false));
}

/** The folders directly inside the directory `typed` names, sorted by name whatever its case; or why it lists none. */
export async function listDirectory(typed: string): Promise<DirectoryListing | string> {
	const path = directoryPath(typed);
	if (path === null) return `${typed} is not an absolute path.`;
	if (!(await stat(path).then(found => found.isDirectory(), () => false))) return `${path} is not a directory.`;
	const dirents = await readdir(path, { withFileTypes: true }).catch(() => null);
	if (!dirents) return `${path} cannot be read.`;
	const folders = await Promise.all(dirents.map(async entry => ((await isFolder(path, entry)) ? entry.name : null)));
	const entries: DirectoryEntry[] = folders
		.filter(name => name !== null)
		.sort(byName.compare)
		.slice(0, MAX_ENTRIES)
		.map(name => ({ name, path: join(path, name) }));
	return { path, entries };
}

/** The routes, through the route kit's `get`, which admits a paired device's token, as a laptop that paired with this computer signs in with. */
export function systemRoutes({ get }: RouteKit): Routes {
	return {
		/** This computer's {@link MachineFacts}. */
		[SYSTEM_FACTS_PATH]: { GET: get(() => answer(systemFacts)) },
		/** `?path=`: the {@link DirectoryListing} of that directory on this computer, a new session's directory picker browsing it. */
		[DIRECTORIES_PATH]: {
			GET: get(async params => {
				const listing = await listDirectory(params.get("path") ?? "");
				return typeof listing === "string" ? fail(400, listing) : Response.json(listing);
			}),
		},
	};
}
