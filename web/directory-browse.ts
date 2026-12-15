/** What the directory picker shows of a folder it browses: the folders a typed name start matches, the text that browses into one, and the directory the typed text names. */
import { isWindowsPath } from "../src/shared/any-path";
import type { DirectoryEntry, DirectoryListing } from "../src/shared/workspaces";

/** The folders of `listing` whose name starts with `filter`, in any case; a dot folder only once `filter` starts with a dot. */
export function matchingFolders(listing: DirectoryListing, filter: string): DirectoryEntry[] {
	const start = filter.toLowerCase();
	const dotted = start.startsWith(".");
	return listing.entries.filter(({ name }) => (dotted || !name.startsWith(".")) && name.toLowerCase().startsWith(start));
}

/** The text that browses inside `folder` of `listing`: its path and the separator of the computer that listed it. */
export const drillText = (listing: DirectoryListing, folder: DirectoryEntry): string => `${folder.path}${isWindowsPath(listing.path) ? "\\" : "/"}`;

/** The directory `typed` names, without the separator a drill left after it, a root such as `/` or `C:\` kept whole. */
export const typedDir = (typed: string): string => (/^(?:[a-z]:)?[\\/]$/i.test(typed) || !/[\\/]$/.test(typed) ? typed : typed.slice(0, -1));
