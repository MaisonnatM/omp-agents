/** `parseProgramStatus`: reads a Program Status Protocol report, the body of an `ESC ] 7501 ; … ST` sequence a program in a terminal prints. */
import type { RowStatus } from "../../attention";

export const PROGRAM_STATUS_OSC = 7501;

export type ProgramState = "idle" | "working" | "done" | "blocked" | "error";
export type ProgramBlockedKind = "permission" | "question" | "auth";

/** What a terminal tab shows of its program's root status; `kind` only with `blocked`, `progress` only with `working` or `blocked`. */
export interface TabProgramStatus {
	state: ProgramState;
	kind?: ProgramBlockedKind;
	progress?: number;
	msg?: string;
}

/** A report's meaning: the root status, a reset of it, a child record's (with an `id`), or one the protocol discards, a `?` query included. */
export type ProgramReport = { t: "status"; status: TabProgramStatus } | { t: "clear" } | { t: "child" } | { t: "discard" };

const STATES: ReadonlySet<string> = new Set<ProgramState>(["idle", "working", "done", "blocked", "error"]);
const KINDS: ReadonlySet<string> = new Set<ProgramBlockedKind>(["permission", "question", "auth"]);
const isState = (value: string): value is ProgramState => STATES.has(value);
const isKind = (value: string): value is ProgramBlockedKind => KINDS.has(value);
const MAX_KEY_BYTES = 16;
const MAX_MSG_BYTES = 2048;
const MAX_TITLE_BYTES = 192;
const MAX_ID_BYTES = 128;
const MAX_ID_LEVELS = 8;
const ID_SEGMENT = /^[A-Za-z0-9_.+-]{1,32}$/;
const PROGRESS = /^\d{1,3}$/;
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
/** The most of a message the tab's tooltip and label show. */
const MAX_SHOWN_MSG = 200;

const encoder = new TextEncoder();
const utf8 = new TextDecoder("utf-8", { fatal: true });
const DISCARD: ProgramReport = { t: "discard" };

/** The UTF-8 text `value` encodes in base64, or `null` when it is not base64, not UTF-8, or longer than `maxBytes`. */
function decodeBase64(value: string, maxBytes: number): string | null {
	if (!BASE64.test(value)) return null;
	const binary = atob(value);
	if (binary.length > maxBytes) return null;
	try {
		return utf8.decode(Uint8Array.from(binary, char => char.charCodeAt(0)));
	} catch {
		return null;
	}
}

/** The report in `body`, the text between `7501;` and the terminator. */
export function parseProgramStatus(body: string): ProgramReport {
	const fields = new Map<string, string>();
	for (const pair of body.split(":")) {
		const equals = pair.indexOf("=");
		if (equals === -1) continue;
		const key = pair.slice(0, equals).trim();
		if (key === "") continue;
		if (encoder.encode(key).length > MAX_KEY_BYTES) return DISCARD;
		fields.set(key, pair.slice(equals + 1).trim());
	}
	const state = fields.get("state");
	if (state === undefined || (state !== "clear" && !isState(state))) return DISCARD;

	const rawMsg = fields.get("msg");
	const msg = rawMsg === undefined ? undefined : decodeBase64(rawMsg, MAX_MSG_BYTES);
	if (msg === null) return DISCARD;
	const title = fields.get("title");
	if (title !== undefined && decodeBase64(title, MAX_TITLE_BYTES) === null) return DISCARD;
	const id = fields.get("id");
	if (id !== undefined) {
		const segments = id.split("/");
		if (encoder.encode(id).length > MAX_ID_BYTES || segments.length > MAX_ID_LEVELS || !segments.every(segment => ID_SEGMENT.test(segment))) return DISCARD;
		return { t: "child" };
	}
	if (state === "clear") return { t: "clear" };

	const status: TabProgramStatus = { state };
	const kind = fields.get("kind");
	if (state === "blocked" && kind !== undefined && isKind(kind)) status.kind = kind;
	const progress = fields.get("progress");
	if ((state === "working" || state === "blocked") && progress !== undefined && PROGRESS.test(progress) && Number(progress) <= 100) status.progress = Number(progress);
	if (msg !== undefined) status.msg = msg;
	return { t: "status", status };
}

/** The dot a terminal tab draws for its program's `state`: none when idle, a finished one reads unread until you look. */
export function programDotStatus(state: ProgramState): RowStatus | null {
	switch (state) {
		case "working":
			return "working";
		case "done":
			return "unread";
		case "blocked":
		case "error":
			return "needs-input";
		case "idle":
			return null;
		default: {
			const unhandled: never = state;
			return unhandled;
		}
	}
}

const STATE_WORDS: Record<ProgramState, string> = { idle: "Idle", working: "Working", done: "Done", blocked: "Blocked", error: "Error" };
const KIND_WORDS: Record<ProgramBlockedKind, string> = { permission: "asks permission", question: "asks a question", auth: "needs sign-in" };

/** The status in words for the tab's tooltip and label, such as "Working · Syncing · 40%", its message cut to 200 characters. */
export function programStatusSummary(status: TabProgramStatus): string {
	const parts = [STATE_WORDS[status.state]];
	if (status.kind) parts.push(KIND_WORDS[status.kind]);
	if (status.msg) parts.push(status.msg.length > MAX_SHOWN_MSG ? `${status.msg.slice(0, MAX_SHOWN_MSG - 1)}…` : status.msg);
	if (status.progress !== undefined) parts.push(`${status.progress}%`);
	return parts.join(" · ");
}
