/** The conversations the user archived, by session id: the sidebar leaves them out, though search and the palette still find them. The server keeps them, so every window agrees. */
import { applyPins } from "./pins";

/** Archives or unarchives `sessionIds`; a change sent twice leaves the archive as one did, so it never toggles. */
export interface ArchiveChange {
	op: "archive" | "unarchive";
	sessionIds: string[];
}

/** `archived` after `change`, or `archived` itself when it changes nothing; the same set arithmetic as the pins. */
export function applyArchive(archived: string[], { op, sessionIds }: ArchiveChange): string[] {
	return applyPins(archived, { op: op === "archive" ? "pin" : "unpin", sessionIds });
}
