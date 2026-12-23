/** The vocabulary of omp's session-file entries: what the folds over a transcript read out of an entry, each in one place. */
import { isObject, parseJson, str } from "./json";
import { readTail } from "./read-tail";
import { PROMPT_IMAGE_TYPES } from "./shared/sessions";

const SUMMARY_MAX = 160;

/** The text of a message's `content`, which is a string or a list of blocks. */
export function textOf(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.filter(block => isObject(block) && block.type === "text")
		.map(block => String(block.text))
		.join("\n");
}

/** `text` as one line, cut at `max` characters, a summary's length unless given. */
export function oneLine(text: string, max = SUMMARY_MAX): string {
	const flat = text.replace(/\s+/g, " ").trim();
	return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** How omp's session files point at an image it moved to its blob store. */
const BLOB_REF = /^blob:sha256:([0-9a-f]{64})$/;

/**
 * The images of a message's content, as the page shows them: inline as a `data:` URL, or through `/api/image` once omp
 * moved them to its blob store. Types the page does not show are left out.
 */
export function imagesOf(content: unknown): { images?: string[] } {
	if (!Array.isArray(content)) return {};
	const images = content.flatMap(block => {
		if (!isObject(block) || block.type !== "image" || typeof block.data !== "string") return [];
		const type = str(block.mimeType);
		if (!type || !PROMPT_IMAGE_TYPES.includes(type)) return [];
		const hash = BLOB_REF.exec(block.data)?.[1];
		return [hash ? `/api/image?${new URLSearchParams({ hash, type })}` : `data:${type};base64,${block.data}`];
	});
	return images.length > 0 ? { images } : {};
}

/** Best one-line description of a tool call: its stated intent, else its most telling argument, cut at `max` characters. */
export function toolSummary(args: unknown, intent: unknown, max?: number): string {
	if (typeof intent === "string" && intent) return oneLine(intent, max);
	if (!isObject(args)) return "";
	if (typeof args.i === "string" && args.i) return oneLine(args.i, max);
	// `data` is a subagent's `yield` payload: its final answer.
	for (const key of ["command", "path", "pattern", "query", "url", "file_path", "description", "data", "message"]) {
		const value = args[key];
		if (typeof value === "string" && value) return oneLine(value, max);
	}
	const first = Object.values(args).find(value => typeof value === "string");
	return typeof first === "string" ? oneLine(first, max) : "";
}

/** An entry's ISO `timestamp` in ms since the epoch, or `null` when it has none. */
export function entryTime(entry: Record<string, unknown>): number | null {
	const at = Date.parse(str(entry.timestamp) ?? "");
	return Number.isFinite(at) ? at : null;
}

/** How much of a session file's end {@link tailEntries} reads; an entry further back is not looked at. */
const SESSION_TAIL = 256 * 1024;

/**
 * The entries in the last {@link SESSION_TAIL} bytes of session file `path`, newest first, read as the caller asks for
 * the next one; none when the file is gone. Throws what reading the file throws otherwise.
 */
export function* tailEntries(path: string): Generator<Record<string, unknown>> {
	const lines = readTail(path, SESSION_TAIL)?.text.split("\n") ?? [];
	for (let i = lines.length - 1; i >= 0; i--) {
		const entry = parseJson(lines[i]!);
		if (isObject(entry)) yield entry;
	}
}

/** The entry a Claude Code or Codex reader makes of a line it does not know, which the transcript shows as a warning. */
export const UNREAD_LINE = "unread-line";

/** A stable id from a line's own bytes, for a line that carries none: conversation search skips lines, so a line counter would not match the pane's. */
export const lineId = (prefix: string, line: string): string => `${prefix}:${Bun.hash(line).toString(36)}`;

/** `line` as an {@link UNREAD_LINE} entry, at `timestamp` when the line names one. */
export function unreadLine(line: string, timestamp: unknown): Record<string, unknown> {
	return { type: UNREAD_LINE, id: lineId("unread", line), ...(typeof timestamp === "string" ? { timestamp } : {}), text: line };
}

export interface ToolCall {
	id: string;
	/** Empty when the block names no tool. */
	name: string;
	args: Record<string, unknown>;
	/** The intent omp's harness asked the model to state, when it stated one. */
	intent: string | undefined;
}

/** The tool calls an assistant message made, in order; none for any other message. */
export function toolCallsOf(message: Record<string, unknown>): ToolCall[] {
	if (message.role !== "assistant" || !Array.isArray(message.content)) return [];
	return message.content.flatMap(block => {
		if (!isObject(block) || block.type !== "toolCall" || typeof block.id !== "string") return [];
		return [{ id: block.id, name: str(block.name) ?? "", args: isObject(block.arguments) ? block.arguments : {}, intent: str(block.intent) }];
	});
}

export interface ToolResult {
	callId: string | undefined;
	/** Empty when the message names no tool. */
	toolName: string;
	isError: boolean;
	details: Record<string, unknown>;
	content: unknown;
}

/** What a tool result message says, or `null` for any other message. */
export function toolResultOf(message: Record<string, unknown>): ToolResult | null {
	if (message.role !== "toolResult") return null;
	return {
		callId: str(message.toolCallId),
		toolName: str(message.toolName) ?? "",
		isError: message.isError === true,
		details: isObject(message.details) ? message.details : {},
		content: message.content,
	};
}
