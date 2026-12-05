/**
 * The Program Status Protocol: `parseProgramStatus` reads a report, the body of an `ESC ] 7501 ; … ST` sequence a
 * program in a terminal prints, and `programUpdateFromJson` the same fields as JSON, which a program outside the
 * dashboard's terminals sends to `POST /api/program-status`.
 */

export const PROGRAM_STATUS_OSC = 7501;

export type ProgramState = "idle" | "working" | "done" | "blocked" | "error";
export type ProgramBlockedKind = "permission" | "question" | "auth";

/** A program's status: `kind` only with `blocked`, `progress` only with `working` or `blocked`. */
export interface TabProgramStatus {
	state: ProgramState;
	kind?: ProgramBlockedKind;
	progress?: number;
	msg?: string;
}

/** Program record `id`'s status, or its reset (`status: null`), with the program's name when it gave one. */
export interface ProgramUpdate {
	id: string;
	status: TabProgramStatus | null;
	app: string | null;
}

/** A program record the server keeps: its last status, its name, and when it last reported. */
export interface ProgramRecord extends TabProgramStatus {
	id: string;
	app: string | null;
	at: number;
}

/** A report's meaning: the root status, a reset of it, a child record's update, or one the protocol discards, a `?` query included. */
export type ProgramReport = { t: "status"; status: TabProgramStatus } | { t: "clear" } | { t: "child"; update: ProgramUpdate } | { t: "discard" };

const STATES: ReadonlySet<string> = new Set<ProgramState>(["idle", "working", "done", "blocked", "error"]);
const KINDS: ReadonlySet<string> = new Set<ProgramBlockedKind>(["permission", "question", "auth"]);
const isState = (value: string): value is ProgramState => STATES.has(value);
const isKind = (value: string): value is ProgramBlockedKind => KINDS.has(value);
const MAX_KEY_BYTES = 16;
const MAX_MSG_BYTES = 2048;
const MAX_TITLE_BYTES = 192;
const MAX_APP_BYTES = 64;
const MAX_ID_BYTES = 128;
const MAX_ID_LEVELS = 8;
const ID_SEGMENT = /^[A-Za-z0-9_.+-]{1,32}$/;
const PROGRESS = /^\d{1,3}$/;
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

const encoder = new TextEncoder();
const utf8 = new TextDecoder("utf-8", { fatal: true });
const DISCARD: ProgramReport = { t: "discard" };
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

/** Whether `id` names a program record: up to 8 `/`-separated segments of letters, digits, and `_.+-`, 128 bytes at most. */
function isProgramId(id: string): boolean {
	const segments = id.split("/");
	return byteLength(id) <= MAX_ID_BYTES && segments.length <= MAX_ID_LEVELS && segments.every(segment => ID_SEGMENT.test(segment));
}

/** The program's name, trimmed, or `null` when it gave none or one over 64 bytes. */
const appOf = (app: string | undefined): string | null => (app === undefined || app === "" || byteLength(app) > MAX_APP_BYTES ? null : app);

/** The status of `state`, keeping `kind` only with blocked, and `progress`, a whole number up to 100, only with working or blocked. */
function statusOf(state: ProgramState, kind: string | undefined, progress: string | undefined, msg: string | undefined): TabProgramStatus {
	const status: TabProgramStatus = { state };
	if (state === "blocked" && kind !== undefined && isKind(kind)) status.kind = kind;
	if ((state === "working" || state === "blocked") && progress !== undefined && PROGRESS.test(progress) && Number(progress) <= 100) status.progress = Number(progress);
	if (msg !== undefined) status.msg = msg;
	return status;
}

/** The report in `body`, the text between `7501;` and the terminator. */
export function parseProgramStatus(body: string): ProgramReport {
	const fields = new Map<string, string>();
	for (const pair of body.split(":")) {
		const equals = pair.indexOf("=");
		if (equals === -1) continue;
		const key = pair.slice(0, equals).trim();
		if (key === "") continue;
		if (byteLength(key) > MAX_KEY_BYTES) return DISCARD;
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
	if (id !== undefined && !isProgramId(id)) return DISCARD;

	const status = state === "clear" ? null : statusOf(state, fields.get("kind"), fields.get("progress"), msg);
	if (id !== undefined) return { t: "child", update: { id, status, app: appOf(fields.get("app")) } };
	return status === null ? { t: "clear" } : { t: "status", status };
}

/**
 * The update in `value`, JSON `{ id, state, kind?, msg?, progress?, app? }` with `msg` as plain text, under the same
 * rules as a report's fields; `null` when `id` or `state` is missing or invalid, or `msg` is over 2,048 bytes.
 */
export function programUpdateFromJson(value: unknown): ProgramUpdate | null {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
	const { id, state, kind, msg, progress, app } = value as Record<string, unknown>;
	if (typeof id !== "string" || !isProgramId(id) || typeof state !== "string" || (state !== "clear" && !isState(state))) return null;
	if (msg !== undefined && (typeof msg !== "string" || byteLength(msg) > MAX_MSG_BYTES)) return null;
	const status =
		state === "clear" ? null : statusOf(state, typeof kind === "string" ? kind : undefined, typeof progress === "number" ? String(progress) : undefined, msg === "" ? undefined : msg);
	return { id, status, app: typeof app === "string" ? appOf(app.trim()) : null };
}
