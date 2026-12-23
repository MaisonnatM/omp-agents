/** The comments pinned to a live view's diffs and artifacts, by its composer's draft key: they wait beside the draft and leave with the next message. */
import type { DiffSide } from "../src/shared/review-drafts";
import { keyedStore } from "./keyed-store";

/** Lines of one file's diff, with their code. */
export interface DiffPlace {
	kind: "diff";
	path: string;
	side: DiffSide;
	start: number;
	end: number;
	quote: string;
}

/** A passage of one artifact version. */
export interface ArtifactPlace {
	kind: "artifact";
	file: string;
	title: string;
	version: number;
	/** The passage as it reads, its line breaks as spaces. */
	quote: string;
	/** The passage as its text nodes join, which finds it again, and where it started. */
	text: string;
	start: number;
}

export type CommentPlace = DiffPlace | ArtifactPlace;

export interface PinnedComment {
	id: string;
	place: CommentPlace;
	body: string;
}

const NONE: readonly PinnedComment[] = [];
const comments = keyedStore<readonly PinnedComment[]>(NONE);

/** The line comment being typed under a session's diff, which outlives its form: picking other lines moves the form. */
export const lineDrafts = keyedStore("");

export const commentsOf = (key: string): readonly PinnedComment[] => comments.get(key);

/** The comments waiting beside the composer of `key`; none for a view that has no composer, `null`. */
export const usePinnedComments = (key: string | null): readonly PinnedComment[] => comments.use(key ?? "");

const setPinned = (key: string, next: readonly PinnedComment[]): void => comments.set(key, next.length === 0 ? NONE : next);

export const pinComment = (key: string, place: CommentPlace, body: string): void => setPinned(key, [...comments.get(key), { id: crypto.randomUUID(), place, body }]);

export const editPinned = (key: string, id: string, body: string): void =>
	setPinned(
		key,
		comments.get(key).map(comment => (comment.id === id ? { ...comment, body } : comment)),
	);

export const unpinComment = (key: string, id: string): void =>
	setPinned(
		key,
		comments.get(key).filter(comment => comment.id !== id),
	);

export const clearPinned = (key: string): void => setPinned(key, NONE);

/** Puts back comments a failed send took, before any pinned since. */
export const restorePinned = (key: string, taken: readonly PinnedComment[]): void => setPinned(key, [...taken, ...comments.get(key)]);

export const countLabel = (count: number): string => `${count} ${count === 1 ? "comment" : "comments"}`;

export const linesLabel = ({ side, start, end }: Pick<DiffPlace, "side" | "start" | "end">): string => `${side === "LEFT" ? "old " : ""}${start === end ? `line ${end}` : `lines ${start}–${end}`}`;

/** A place in a few words, such as "message-markdown.tsx, line 319". */
export function placeLabel(place: CommentPlace): string {
	switch (place.kind) {
		case "diff":
			return `${place.path.split("/").at(-1)}, ${linesLabel(place)}`;
		case "artifact":
			return `${place.title}, version ${place.version}`;
		default: {
			const never: never = place;
			return never;
		}
	}
}

/** Long enough to find the passage again, short enough to keep the message readable. */
const MAX_QUOTE = 240;
const quoted = (text: string): string => (text.length > MAX_QUOTE ? `${text.slice(0, MAX_QUOTE)}…` : text);

const indented = (text: string): string => text.replaceAll("\n", "\n   ");

/** Rendered text as a Markdown quote that reads the same: two prices in it must not become a formula. */
const blockquote = (text: string): string => `> ${text.replace(/[\\`*_$[\]<>~|]/g, "\\$&").replaceAll("\n", "\n> ")}`;

function promptItem({ place, body }: PinnedComment, index: number): string {
	const where = place.kind === "diff" ? `\`${place.path}\`, ${linesLabel(place)}` : `Artifact “${place.title}” (\`${place.file}\`, version ${place.version})`;
	const quote = quoted(place.quote);
	const passage = place.kind === "diff" ? `\`\`\`\`\n${quote}\n\`\`\`\`` : blockquote(quote);
	return `${index + 1}. ${where}\n\n   ${indented(passage)}\n\n   ${indented(body)}`;
}

/** `text` with the comments after it, each with its place and what it was pinned to. */
export function withPinned(text: string, pinned: readonly PinnedComment[]): string {
	if (pinned.length === 0) return text;
	const list = `**${countLabel(pinned.length)}**\n\n${pinned.map(promptItem).join("\n\n")}`;
	return text ? `${text}\n\n${list}` : list;
}
