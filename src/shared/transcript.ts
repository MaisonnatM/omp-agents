/** What a transcript shows: its items, the files its agent changed, its images, and the files it opens. */

import type { ArtifactSave } from "./artifacts";
import type { DiffRow } from "./changes";
import type { Frontmatter } from "./models";
import type { PromptFile } from "./prompt-files";

/** The extensions of the files that agent text may open in the page's file dialog, `GET /api/file`. */
export const TEXT_FILE_EXTENSIONS: readonly string[] = ["md", "markdown", "txt", "log", "csv", "tsv", "json", "jsonl", "yaml", "yml", "toml", "xml", "diff", "patch"];
/** The most bytes of a text file that `GET /api/file` reads. */
export const MAX_TEXT_FILE_BYTES = 1024 * 1024;

/** The numbered lists a reply ends on: `Suggestions:`, the next steps, then optionally `Further:`, the ideas beyond them. */
const SUGGESTIONS_HEADING = /^\s*Suggestions:\s*$/;
const FURTHER_HEADING = /^\s*Further:\s*$/;
const SUGGESTION_LINE = /^\s*\d+\.\s+(.+?)\s*$/;

/** The numbered list under `heading` that `text` ends on, with the text before that heading; null when it ends on none. */
function trailingList(text: string, heading: RegExp): { body: string; prompts: string[] } | null {
	const prompts: string[] = [];
	for (let end = text.length; end > 0; ) {
		const start = text.lastIndexOf("\n", end - 1) + 1;
		const line = text.slice(start, end);
		end = start - 1;
		if (line.trim() === "") continue;
		const match = SUGGESTION_LINE.exec(line);
		if (match) prompts.unshift(match[1]);
		else if (prompts.length > 0 && heading.test(line)) return { body: text.slice(0, start).trimEnd(), prompts };
		else break;
	}
	return null;
}

/** The body a reply keeps once its trailing `Suggestions:` block and the `Further:` block after it are split off, and the prompts of each. */
export function splitSuggestions(text: string): { body: string; suggestions: string[]; further: string[] } {
	const further = trailingList(text, FURTHER_HEADING);
	const rest = further?.body ?? text;
	const suggestions = trailingList(rest, SUGGESTIONS_HEADING);
	return { body: suggestions?.body ?? rest, suggestions: suggestions?.prompts ?? [], further: further?.prompts ?? [] };
}

/** What a reply's `**Not verified:**` line says the session did not check, or null when it has none. */
export function unverifiedNote(text: string): string | null {
	const match = /^\s*\*\*Not verified:\*\*\s*(.+?)\s*$/m.exec(text);
	return match ? match[1] : null;
}

/**
 * What `reply`, a turn's last reply without its suggested prompts, asks of you: its `**Needs you:**` line, or the first
 * line under it, else its last line when that is a question; `null` when it asks nothing.
 */
export function requestIn(reply: string): string | null {
	const needs = /^\s*(?:[-*•]\s+)?\*\*Needs you(?::\*\*|\*\*:)\s*(.+?)\s*$/m.exec(reply);
	if (needs) return needs[1];
	const last = reply.trimEnd().split("\n").at(-1)!.trim();
	return /\?[*_)"»]*$/.test(last) ? last : null;
}

/** Whether a suggested prompt ships the work: merges, lands, or puts a pull request live. */
export function shipsWork(prompt: string): boolean {
	return /\b(merge|land|put\b.*\blive|mark\b.*\bready)\b/i.test(prompt);
}

/** A text file that `GET /api/file` read: at most its first `MAX_TEXT_FILE_BYTES`, then `truncated`. */
export interface TextFile {
	/** Absolute, with `~` and a relative path resolved. */
	path: string;
	text: string;
	/** The whole file's size in bytes. */
	size: number;
	truncated: boolean;
	frontmatter?: Frontmatter;
}

/** The images and videos a path in agent text shows, by extension, with the type `GET /api/media` serves each as. */
export const MEDIA_FILE_TYPES: Readonly<Record<string, string>> = {
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	gif: "image/gif",
	webp: "image/webp",
	avif: "image/avif",
	svg: "image/svg+xml",
	mp4: "video/mp4",
	m4v: "video/mp4",
	webm: "video/webm",
	mov: "video/quicktime",
};
export const MEDIA_FILE_EXTENSIONS: readonly string[] = Object.keys(MEDIA_FILE_TYPES);

/** Whether a media file, by its extension, plays as a video rather than showing as an image. */
export const isVideoExtension = (extension: string): boolean => MEDIA_FILE_TYPES[extension.toLowerCase()]?.startsWith("video/") ?? false;

/** The extension a file of MIME type `type` takes, the first that {@link MEDIA_FILE_TYPES} gives it; `null` for a type it lacks. */
export const mediaExtension = (type: string): string | null => MEDIA_FILE_EXTENSIONS.find(extension => MEDIA_FILE_TYPES[extension] === type) ?? null;

/** The address of the image or video at absolute or `~/` path `path`, `GET /api/media`. */
export const mediaUrl = (path: string): string => `/api/media?${new URLSearchParams({ path })}`;

/** How a prompt the dashboard sent in the user's place starts, such as a pull request watch's wake; the agent reads it, the transcript hides it. */
export const DASHBOARD_PROMPT_PREFIX = "[omp-agents]";

/** Who sent a prompt: the user, or the dashboard in the user's place. */
export type PromptAuthor = { kind: "user" } | { kind: "dashboard" };

export const promptAuthor = (text: string): PromptAuthor => (text.startsWith(DASHBOARD_PROMPT_PREFIX) ? { kind: "dashboard" } : { kind: "user" });

/** A `/skill:` prompt as typed: the skill's token, then `text` after a space when there is any. */
export const skillInvocation = (skill: string, text: string): string => (text ? `/skill:${skill} ${text}` : `/skill:${skill}`);

/**
 * One question of a finished `ask` call; `context` is the form text around it, empty when none.
 * `options`: the labels it offered, empty for a text field. `answer`: the labels the user picked and the text they typed, empty when they gave none.
 */
export interface AskedQuestion {
	id: string;
	title: string;
	context: string;
	options: string[];
	answer: string[];
	/** What the user wrote beside an option, each led by the option's label. */
	notes: string[];
}

/** What a finished `ask` call asked, and how it ended. */
export interface AskRecord {
	ending: "answered" | "timedOut" | "interrupted" | "cancelled";
	questions: AskedQuestion[];
}

/** `at`: when the item began, in ms since the epoch, as its message's timestamp; absent on an item the server did not stamp. */
export type Item = { at?: number } & (
	/**
	 * `skill`: the skill a `/skill:<name>` prompt invoked, with `text` holding only what the user typed after it; `null` for
	 * any other prompt. `entryId`: the session-file entry omp can branch at; `null` for Collab and skill prompts and prompts
	 * not yet in the file. `images`: the addresses of the images the prompt carried, a `data:` URL or `/api/image`; absent
	 * when it carried none. `files`: the files attached to it as text, which `text` leaves out; absent when none.
	 * `pending`: a prompt omp admitted whose turn has not shown it yet, which the live user message replaces; absent otherwise.
	 */
	| { id: string; kind: "user"; text: string; skill: string | null; from: string | null; entryId: string | null; images?: string[]; files?: PromptFile[]; pending?: true }
	/**
	 * A prompt the dashboard sent in the user's place, which {@link promptAuthor} tells.
	 * The page shows nothing for it, but it opens a turn as a prompt does. `entryId` as a prompt's.
	 */
	| { id: string; kind: "dashboard"; text: string; entryId: string | null }
	/** `entryId`: the session-file entry holding the reply, which a thread can start on; `null` while the reply is not in the file yet. */
	| { id: string; kind: "assistant"; text: string; streaming: boolean; suggestions: string[]; further?: string[]; entryId: string | null }
	/** The model's reasoning text. `streaming` while that reply is still arriving. A redacted block has no text and is left out. */
	| { id: string; kind: "thinking"; text: string; streaming: boolean }
	/**
	 * `images`: the addresses of the images its result returned, such as a screenshot, as a prompt's; absent when none.
	 * `artifact`: the checked record of a successful artifact save, absent on other tools or failed saves.
	 * `ask`: the questions and answers of a finished `ask` call, absent on other tools or when the user saw no question.
	 */
	| { id: string; kind: "tool"; name: string; summary: string; status: "running" | "ok" | "error"; images?: string[]; artifact?: ArtifactSave; ask?: AskRecord }
	| { id: string; kind: "notice"; level: "info" | "warning" | "error"; text: string }
);

/** A prompt the page shows: the user's; the dashboard's opens a turn but shows nothing. */
export type PromptItem = Extract<Item, { kind: "user" }>;

export const isPrompt = (item: Item): item is PromptItem => item.kind === "user";

/** One successful `edit` or `write` result on a file; `at` is when omp recorded it, in ms since the epoch, or `null` when its entry carries no time. */
export type FileChange =
	/** An edit, with the lines its diff adds and removes; `diff` is omp's numbered-line form, `null` when omp recorded an empty one. */
	| { tool: "edit"; kind: "created" | "edited" | "deleted"; at: number | null; added: number; removed: number; diff: string | null }
	/**
	 * A write, which replaces the whole file and records no diff: `created` when the transcript had not read or changed
	 * the path before, else `rewritten`. `lines` counts what it wrote, `null` when the transcript lacks its call.
	 */
	| { tool: "write"; kind: "created" | "rewritten"; at: number | null; lines: number | null };

export type FileChangeKind = FileChange["kind"];

/** A file the agent's `edit` and `write` calls changed. */
export interface ChangedFile {
	/** Relative to the transcript's working directory when inside it, else absolute with the home directory as `~`. */
	path: string;
	/** Every change, oldest first; never empty. */
	changes: FileChange[];
}

/** One line of omp's numbered diff: `+12|added`, `-12|removed`, ` 12|context`. */
export interface DiffLine {
	sign: "+" | "-" | " ";
	number: string;
	text: string;
}

const DIFF_LINE = /^([+\- ])\s*(\d+)\|(.*)$/;

/** A line of omp's numbered diff, or `null` for the blank line it puts between hunks. */
export function parseDiffLine(line: string): DiffLine | null {
	const parts = DIFF_LINE.exec(line);
	return parts ? { sign: parts[1] as DiffLine["sign"], number: parts[2], text: parts[3] } : null;
}

/**
 * omp's numbered diff as its hunks, each line numbered on both sides. omp numbers an added line on the new side and
 * every other line on the old, and its diff holds every change of the edit, so the offset between the sides is what
 * the lines before it added less what they removed.
 */
export function editHunks(diff: string): DiffRow[][] {
	const hunks: DiffRow[][] = [];
	let hunk: DiffRow[] = [];
	let offset = 0;
	for (const line of diff.split("\n")) {
		const parsed = parseDiffLine(line);
		if (!parsed) {
			if (hunk.length > 0) hunks.push(hunk);
			hunk = [];
			continue;
		}
		const { sign, text } = parsed;
		const number = Number(parsed.number);
		if (sign === "+") {
			hunk.push({ sign, old: null, new: number, text });
			offset++;
		} else if (sign === "-") {
			hunk.push({ sign, old: number, new: null, text });
			offset--;
		} else hunk.push({ sign, old: number, new: number + offset, text });
	}
	if (hunk.length > 0) hunks.push(hunk);
	return hunks;
}

/** Lines a change adds and removes: an edit's diff counts; a created file's write adds every line it wrote; a rewrite counts none, as omp records no diff of it. */
export function lineDelta(change: FileChange): { added: number; removed: number } {
	switch (change.tool) {
		case "edit":
			return { added: change.added, removed: change.removed };
		case "write":
			return { added: change.kind === "created" ? (change.lines ?? 0) : 0, removed: 0 };
		default: {
			const unhandled: never = change;
			return unhandled;
		}
	}
}

/** Lines added and removed over every change. */
export function lineTotals(changes: readonly FileChange[]): { added: number; removed: number } {
	let added = 0;
	let removed = 0;
	for (const change of changes) {
		const delta = lineDelta(change);
		added += delta.added;
		removed += delta.removed;
	}
	return { added, removed };
}

/** What the transcript did to a file over all its changes: deleted it last, created it first, else edited it. */
export type FileStatus = "created" | "edited" | "deleted";

export function fileStatus(changes: ChangedFile["changes"]): FileStatus {
	if (changes[changes.length - 1].kind === "deleted") return "deleted";
	return changes[0].kind === "created" ? "created" : "edited";
}

/** One image an agent's tool returned, such as a browser screenshot or a `read` of an image file, or an image file the session wrote and a tool call named. */
export interface AgentMedia {
	/** `/api/image?hash=…&type=…`, a `data:` URL for an image omp kept in the session file, or {@link mediaUrl} of a written file. */
	src: string;
	/** The image file on this computer, absolute: one a tool call or its result named and the session wrote, or the file a `read` returned; `null` for an image only the tool returned, such as a browser screenshot. */
	path: string | null;
	/** The agent whose transcript holds it, by subagent id; `null` for a session's main agent. */
	agentId: string | null;
	tool: string;
	/** What the tool call said it did, as one line; empty when it said nothing. */
	summary: string;
	/** When the tool returned it, in ms since the epoch. */
	at: number;
}

/** The media list's order: newest first. */
export const newestMediaFirst = (a: AgentMedia, b: AgentMedia): number => b.at - a.at;

/** One web page or remote item an agent's tool opened: a `read` or fetch of a URL, a browser it pointed at one, a GitHub `pr://` or `issue://` read, or a URL an MCP read named. */
export interface AgentSource {
	/** The `http:` or `https:` address, as the URL parser writes it. */
	url: string;
	/** The agent whose transcript holds it, by subagent id; `null` for a session's main agent. */
	agentId: string | null;
	tool: string;
	/** What the tool call said it did, as one line; empty when it said nothing. */
	summary: string;
	/** When the tool returned, in ms since the epoch. */
	at: number;
}
