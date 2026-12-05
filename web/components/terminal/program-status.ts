/** `parseProgramStatus`: reads a Program Status Protocol report, the body of an `ESC ] 7501 ; … ST` sequence a program in a terminal prints. */
import type { RowStatus } from "../../attention";

export const PROGRAM_STATUS_OSC = 7501;

export type ProgramState = "idle" | "working" | "done" | "blocked" | "error" | "clear";
export type ProgramBlockedKind = "permission" | "question" | "auth";

/** One report; `kind` only with `blocked`, `progress` only with `working` or `blocked`. A report with an `id` is a child record's. */
export interface ProgramStatus {
	state: ProgramState;
	kind?: ProgramBlockedKind;
	progress?: number;
	app?: string;
	msg?: string;
	title?: string;
	id?: string;
}

const STATES: ReadonlySet<string> = new Set<ProgramState>(["idle", "working", "done", "blocked", "error", "clear"]);
const KINDS: ReadonlySet<string> = new Set<ProgramBlockedKind>(["permission", "question", "auth"]);
const MAX_KEY_BYTES = 16;
const MAX_MSG_BYTES = 2048;
const MAX_TITLE_BYTES = 192;
const MAX_ID_BYTES = 128;
const MAX_ID_LEVELS = 8;
const NAME = /^[A-Za-z0-9_.+-]{1,32}$/;
const PROGRESS = /^\d{1,3}$/;
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

const encoder = new TextEncoder();
const utf8 = new TextDecoder("utf-8", { fatal: true });
const byteLength = (text: string): number => encoder.encode(text).length;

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

/** The report in `body`, the text between `7501;` and the terminator, or `null` when the protocol says to discard it, a query `?` included. */
export function parseProgramStatus(body: string): ProgramStatus | null {
	const fields = new Map<string, string>();
	for (const pair of body.split(":")) {
		const equals = pair.indexOf("=");
		if (equals === -1) continue;
		const key = pair.slice(0, equals).trim();
		if (key === "") continue;
		if (byteLength(key) > MAX_KEY_BYTES) return null;
		fields.set(key, pair.slice(equals + 1).trim());
	}
	const state = fields.get("state");
	if (state === undefined || !STATES.has(state)) return null;
	const report: ProgramStatus = { state: state as ProgramState };

	const kind = fields.get("kind");
	if (state === "blocked" && kind !== undefined && KINDS.has(kind)) report.kind = kind as ProgramBlockedKind;
	const progress = fields.get("progress");
	if ((state === "working" || state === "blocked") && progress !== undefined && PROGRESS.test(progress) && Number(progress) <= 100) report.progress = Number(progress);
	const app = fields.get("app");
	if (app !== undefined && NAME.test(app)) report.app = app;

	const msg = fields.get("msg");
	if (msg !== undefined) {
		const text = decodeBase64(msg, MAX_MSG_BYTES);
		if (text === null) return null;
		report.msg = text;
	}
	const title = fields.get("title");
	if (title !== undefined) {
		const text = decodeBase64(title, MAX_TITLE_BYTES);
		if (text === null) return null;
		report.title = text;
	}
	const id = fields.get("id");
	if (id !== undefined) {
		const segments = id.split("/");
		if (byteLength(id) > MAX_ID_BYTES || segments.length > MAX_ID_LEVELS || !segments.every(segment => NAME.test(segment))) return null;
		report.id = id;
	}
	return report;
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
		case "clear":
			return null;
		default: {
			const unhandled: never = state;
			return unhandled;
		}
	}
}

const STATE_WORDS: Record<ProgramState, string> = { idle: "Idle", working: "Working", done: "Done", blocked: "Blocked", error: "Error", clear: "Idle" };
const KIND_WORDS: Record<ProgramBlockedKind, string> = { permission: "asks permission", question: "asks a question", auth: "needs sign-in" };

/** The status in words for the tab's tooltip, such as "Working · Syncing · 40%". */
export function programStatusSummary(status: ProgramStatus): string {
	const parts = [STATE_WORDS[status.state]];
	if (status.kind) parts.push(KIND_WORDS[status.kind]);
	if (status.msg) parts.push(status.msg);
	if (status.progress !== undefined) parts.push(`${status.progress}%`);
	return parts.join(" · ");
}
