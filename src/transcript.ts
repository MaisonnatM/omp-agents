/**
 * Folds a session file's entries, plus live agent events, into display items.
 *
 * The session file is the record: every message it holds renders from it. Live
 * events only fill the gap before a message reaches the file, streaming the
 * assistant's partial text and the running state of tool calls. Both sources key
 * a message by its `timestamp`, which omp writes to the file unchanged, so the
 * file's copy replaces the streamed one in place and a late event cannot undo it.
 */
import { askRecord, askSummary } from "./ask-record";
import { isObject, str } from "./json";
import { imagesOf, textOf, toolSummary, UNREAD_LINE } from "./session-entries";
import { type ArtifactSave, parseArtifactSave } from "./shared/artifacts";
import { type PromptFile, splitFiles } from "./shared/prompt-files";
import type { PromptImage } from "./shared/sessions";
import { type AskRecord, isPrompt, type Item, type PromptItem, promptAuthor, splitSuggestions } from "./shared/transcript";

/** How much of a tool call its transcript line carries: more than the three lines it shows, so its hover title reads further. */
const TOOL_LINE_MAX = 600;

type Json = Record<string, unknown>;
type ToolItem = Extract<Item, { kind: "tool" }>;
type SentItem = PromptItem | Extract<Item, { kind: "dashboard" }>;

/** A prompt omp admitted while the main agent was idle and whose turn has not shown it yet; `id` is its RPC request id. */
export interface StartingPrompt {
	id: string;
	text: string;
	images: PromptImage[];
}

/** omp's `JOB_RESULT_CUSTOM_TYPE`: the entry holding the result of a tool call that finished in the background. */
const JOB_RESULT = "job_result";
const COLLAB_PROMPT = "collab-prompt";
/** A peer's or the parent agent's message to this session; omp's `irc_message` event also carries relays this session only observes. */
const IRC_INCOMING = "irc:incoming";
/** How omp's terminal and RPC clients record a `/skill:<name>` prompt: the skill's text, with the invocation in `details`. */
export const SKILL_PROMPT = "skill-prompt";
/**
 * omp's `prompts/skills/user-invocation.md` as rendered: the skill's name, its body, its directory, then what the user
 * typed around the `/skill:` token. Collab and subagent prompts carry only this text, since the dashboard expands
 * skills before sending them.
 */
const SKILL_INVOCATION =
	/^\[IMPORTANT: User invoked the "([^"]+)" skill; follow its instructions\. Full skill below\.\]\n[\s\S]*\n\[Skill directory: [^\n]*\]\n[^\n]*(?:\nUser: ([\s\S]*))?$/;

const UNREAD_SHOWN = 500;

/** The key a message shares between its live events and its file entry. */
const messageKey = (message: Json): string | undefined =>
	typeof message.timestamp === "number" ? `m${message.timestamp}` : undefined;

/** Plain user messages and `/skill:` prompts the user typed; a subagent's skill is hidden context instead. */
export const isUserPrompt = (value: Json): boolean =>
	value.role === "user" || (value.customType === SKILL_PROMPT && value.attribution === "user");

/** What the user typed after the `/skill:` token of {@link SKILL_PROMPT} message `message`, which omp trims. */
export const skillArgs = (message: Json): string => (isObject(message.details) && str(message.details.args)) || "";

/** A prompt with an expanded skill as the skill's name and what the user typed after the `/skill:` token. */
function unwrapSkill(prompt: string): { text: string; skill: string | null } {
	const match = SKILL_INVOCATION.exec(prompt);
	return match ? { text: match[2]?.trim() ?? "", skill: match[1]! } : { text: prompt, skill: null };
}

/** The item a prompt shows as, `skill` the one it invoked: the dashboard's, or the user's as typed, with attached files apart from its text. */
function promptItem(id: string, { text, skill }: { text: string; skill: string | null }, rest: { from: string | null; entryId: string | null; images?: string[]; pending?: true }): SentItem {
	return promptAuthor(text).kind === "dashboard" ? { id, kind: "dashboard", text, entryId: rest.entryId } : { id, kind: "user", ...typed(text), skill, ...rest };
}

/** `prompt` without the files the composer attached after it, which `files` holds when there are any. */
function typed(prompt: string): { text: string; files?: PromptFile[] } {
	const { text, files } = splitFiles(prompt);
	return files.length > 0 ? { text, files } : { text };
}

/** The leading form of omp's `parseSkillInvocation`: `/skill:<name>`, then its arguments. */
const LEADING_SKILL = /^\s*\/skill:(\S+)([\s\S]*)$/;

/** A starting prompt as its live user message will show it; `null` for one the dashboard sent. */
function startingItem({ id, text, images }: StartingPrompt): PromptItem | null {
	const skill = LEADING_SKILL.exec(text);
	const item = promptItem(`starting:${id}`, skill ? { text: skill[2].trim(), skill: skill[1] } : unwrapSkill(text), {
		from: null,
		entryId: null,
		...imagesOf(images.map(image => ({ type: "image", ...image }))),
		pending: true,
	});
	return item.kind === "dashboard" ? null : item;
}

/** A `!` command the user ran, as omp's terminal shows it: the command and its output, then how it ended when it failed. */
function shellRun(message: Json): string {
	const run = [`$ ${str(message.command) ?? ""}`, (str(message.output) ?? "").replace(/\n+$/, "")].filter(Boolean).join("\n");
	const fence = "`".repeat(Math.max(3, ...[...run.matchAll(/`+/g)].map(match => match[0].length + 1)));
	const exitCode = message.exitCode;
	const ended = message.cancelled === true ? "Cancelled." : typeof exitCode === "number" && exitCode !== 0 ? `Exit code ${exitCode}.` : null;
	return [`${fence}sh\n${run}\n${fence}`, ended].filter(Boolean).join("\n\n");
}

/** The version an `artifact` call that did not fail saved, from its result's `details`; absent for any other call. */
function artifactSave(toolName: unknown, isError: unknown, details: unknown): { artifact?: ArtifactSave } {
	if (toolName !== "artifact" || isError) return {};
	const artifact = parseArtifactSave(details);
	return artifact ? { artifact } : {};
}

/**
 * The versions an `eval` result's cells saved through `tool.artifact(...)`, from its `details`. A cell records each call as a status
 * event with its reply's length, and the save itself only in the view of a printed result, so a view counts only for a
 * call that did not fail and whose reply it holds; a save the cell never printed leaves no record to show.
 */
function evalSaves(details: unknown): ArtifactSave[] {
	if (!isObject(details) || !Array.isArray(details.cells)) return [];
	return details.cells.flatMap((cell: unknown) => {
		if (!isObject(cell) || !Array.isArray(cell.statusEvents) || !Array.isArray(cell.views)) return [];
		const replies = cell.statusEvents.flatMap((event: unknown) => (isObject(event) && event.op === "artifact" && !event.hasError && event.error === undefined ? [event.chars] : []));
		const saves: ArtifactSave[] = [];
		for (const entry of cell.views as unknown[]) {
			const value = isObject(entry) && isObject(entry.view) && entry.view.kind === "json" ? entry.view.value : null;
			if (!isObject(value) || typeof value.text !== "string" || value.hasError) continue;
			const save = parseArtifactSave(value.details);
			const call = replies.indexOf(value.text.length);
			// A result printed twice is one save.
			if (!save || call < 0 || saves.some(other => sameValue(other, save))) continue;
			replies.splice(call, 1);
			saves.push(save);
		}
		return saves;
	});
}

/** Whether two field values are equal, primitives by value and lists or records by contents. */
function sameValue(a: unknown, b: unknown): boolean {
	if (a === b) return true;
	return isObject(a) && isObject(b) && JSON.stringify(a) === JSON.stringify(b);
}

/** Whether two items show the same thing, field by field. */
function sameItem(a: Item, b: Item): boolean {
	const x: Json = a;
	const y: Json = b;
	const keys = Object.keys(x);
	return keys.length === Object.keys(y).length && keys.every(key => sameValue(x[key], y[key]));
}

/** A prompt or a reply as the transcript shows it. */
export type MessageItem = PromptItem | Extract<Item, { kind: "assistant" }>;

/**
 * The prompts and replies one session-file entry holds, as a fold of the whole file shows
 * them, without a prompt the dashboard sent in the user's place. Their ids and text
 * come from the entry alone (its message's timestamp, else its own id), so one entry folded by itself names them the
 * same, without the thinking, tool calls, and order a whole fold keeps.
 */
export function messageItemsOf(entry: unknown): MessageItem[] {
	return new Transcript().applyEntry(entry).filter((item): item is MessageItem => isPrompt(item) || item.kind === "assistant");
}

export class Transcript {
	/** Display order: by message time, then first seen. */
	#items = new Map<string, Item>();
	/** Message keys and tool-call ids the file already settled; live events leave them alone. */
	#settled = new Set<string>();
	/** The HTML form of each `ask` call by its id, which its result is read against. */
	#askForms = new Map<string, string>();
	#noticeSeq = 0;
	/** Time given to items created by the entry or event being applied. */
	#now = 0;
	#latest = 0;
	/** The latest time a file message got. The file holds messages in the order the agent took them. */
	#fileLatest = 0;
	/** Where the first item that went ahead of items already there landed since the last {@link takeDisplaced}; `null` for none. */
	#displacedFrom: number | null = null;
	#starting: PromptItem | null = null;
	#removed: string[] = [];

	items(): Item[] {
		const items = [...this.#items.values()];
		return this.#starting ? [...items, this.#starting] : items;
	}

	/**
	 * The items from the first one that had to go ahead of items already there, since the last call, to the end, the
	 * starting prompt included; none when every item joined at the end. Upserts alone would misplace them: omp writes a
	 * fresh session's first prompt only together with the first reply, after that reply has streamed.
	 */
	takeDisplaced(): Item[] {
		const from = this.#displacedFrom;
		this.#displacedFrom = null;
		return from === null ? [] : this.items().slice(from);
	}

	/** The ids of the items gone since the last call. */
	takeRemoved(): string[] {
		const removed = this.#removed;
		this.#removed = [];
		return removed;
	}

	/**
	 * Show `prompt` as the session's starting prompt in place of the one shown, or none for `null` or a prompt the
	 * dashboard sent. Returns the item it added.
	 */
	setStarting(prompt: StartingPrompt | null): Item[] {
		if ((this.#starting?.id ?? null) === (prompt && `starting:${prompt.id}`)) return [];
		if (this.#starting) this.#removed.push(this.#starting.id);
		this.#starting = prompt && startingItem(prompt);
		return this.#starting ? [this.#starting] : [];
	}

	/** One session-file entry. Returns the items it created or changed. */
	applyEntry(entry: unknown): Item[] {
		if (!isObject(entry)) return [];
		const id = str(entry.id) ?? `entry${this.#items.size}`;
		const written = typeof entry.timestamp === "string" ? Date.parse(entry.timestamp) : Number.NaN;
		const sent = isObject(entry.message) ? entry.message.timestamp : undefined;
		// omp writes a `/skill:` prompt's entry with the timestamp of the message its live events carried.
		const skillPrompt = entry.type === "custom_message" && isUserPrompt(entry) && !Number.isNaN(written);
		this.#now = typeof sent === "number" ? sent : Number.isNaN(written) ? this.#latest : written;
		// omp stamps a queued steer or follow-up when it was sent, but the agent takes it later, after what the file holds before it.
		if ((entry.type === "message" && typeof sent === "number") || skillPrompt) {
			this.#now = Math.max(this.#now, this.#fileLatest);
			this.#fileLatest = this.#now;
		}
		switch (entry.type) {
			case "message": {
				if (!isObject(entry.message)) return [];
				const key = messageKey(entry.message) ?? id;
				this.#settled.add(key);
				return this.#applyMessage(key, entry.message, false, str(entry.id) ?? null);
			}
			case "custom_message": {
				if (entry.customType === IRC_INCOMING) return this.#applyIrc({ ...entry, role: "custom" });
				if (!skillPrompt) return this.#applyMessage(id, { ...entry, role: "custom" }, false, null);
				const key = `m${written}`;
				this.#settled.add(key);
				return this.#applyMessage(key, { ...entry, role: "custom" }, false, null);
			}
			case "custom":
				// A cell that went to the background reports its result here, after its call's own result.
				return entry.customType === JOB_RESULT && isObject(entry.data) && isObject(entry.data.result) ? this.#upsertEvalSaves(str(entry.data.toolCallId), entry.data.toolName, entry.data.result.details) : [];
			case "compaction":
				return this.#upsert({ id, kind: "notice", level: "info", text: "Earlier context was compacted." });
			case UNREAD_LINE: {
				const line = str(entry.text) ?? "";
				return this.#upsert({ id, kind: "notice", level: "warning", text: `Unread line: ${line.length > UNREAD_SHOWN ? `${line.slice(0, UNREAD_SHOWN)}…` : line}` });
			}
			default:
				return [];
		}
	}

	/** Live agent event. Returns the items it created or changed. */
	applyEvent(event: unknown): Item[] {
		if (!isObject(event)) return [];
		const message = isObject(event.assistantMessageEvent) && isObject(event.assistantMessageEvent.partial)
			? event.assistantMessageEvent.partial
			: event.message;
		this.#now = isObject(message) && typeof message.timestamp === "number" ? message.timestamp : Date.now();
		// A prompt starts when the agent takes it, so a queued one goes after everything already shown.
		if (isObject(message) && isUserPrompt(message)) this.#now = Math.max(this.#now, this.#latest);
		switch (event.type) {
			case "message_start":
			case "message_update":
				return this.#applyLive(message, true);
			case "message_end":
				return this.#applyLive(message, false);
			case "tool_execution_start":
				return this.#upsertLiveTool(str(event.toolCallId), str(event.toolName), this.#callSummary(event.toolCallId, event.toolName, event.args, event.intent), "running");
			case "tool_execution_end":
				return [
					...this.#upsertLiveTool(str(event.toolCallId), str(event.toolName), undefined, event.isError ? "error" : "ok", {
						...artifactSave(event.toolName, event.isError, isObject(event.result) ? event.result.details : undefined),
						...this.#askResult(event.toolCallId, isObject(event.result) ? event.result.content : undefined),
					}),
					...this.#upsertEvalSaves(str(event.toolCallId), event.toolName, isObject(event.result) ? event.result.details : undefined),
				];
			case "agent_end":
				// An interrupted turn ends without tool_execution_end for the call it cut off, or message_end for thinking still streaming.
				return [...this.#items.values()].flatMap(item => {
					if (item.kind === "tool" && item.status === "running") return this.#upsert({ ...item, status: "error" });
					if (item.kind === "thinking" && item.streaming) return this.#upsert({ ...item, streaming: false });
					return [];
				});
			case "notice": {
				// Collab joins and leaves (this dashboard's own included) and the `xd://` tool lists omp mounts as MCP servers connect are noise here.
				if (event.source === "collab" || event.source === "xdev") return [];
				const level = event.level === "warning" || event.level === "error" ? event.level : "info";
				return this.note(level, String(event.message));
			}
			case "auto_retry_start":
				return this.note("warning", `Retrying (${event.attempt}/${event.maxAttempts}): ${String(event.errorMessage)}`);
			case "irc_message":
				return isObject(event.message) ? this.#applyIrc(event.message) : [];
			default:
				return [];
		}
	}

	/** Out-of-band line (host errors, questions waiting in the terminal). */
	note(level: "info" | "warning" | "error", text: string): Item[] {
		this.#now = Date.now();
		return this.#upsert({ id: `notice${++this.#noticeSeq}`, kind: "notice", level, text });
	}

	/**
	 * A peer's or the parent agent's message to this session, shown as a prompt from its sender. The live
	 * `irc_message` event and the file entry share omp's message id, so the card appears once; omp marks the
	 * parent's steer `display: false` while the turn runs, since its card comes when the agent takes it.
	 */
	#applyIrc(message: Json): Item[] {
		const details = isObject(message.details) ? message.details : {};
		const id = str(details.id);
		const text = str(details.message);
		if (message.customType !== IRC_INCOMING || message.display === false || !id || text === undefined) return [];
		return this.#upsert({ id: `irc:${id}`, kind: "user", text, skill: null, from: str(details.from) ?? null, entryId: null });
	}

	/**
	 * Tool results reach the file as soon as they exist; prompts and replies may not (see
	 * {@link takeDisplaced}). Collab prompts stay file-only: their file entry carries no
	 * message timestamp to merge on.
	 */
	#applyLive(message: unknown, streaming: boolean): Item[] {
		if (!isObject(message) || (message.role !== "assistant" && !isUserPrompt(message))) return [];
		const key = messageKey(message);
		if (!key || this.#settled.has(key)) return [];
		return this.#applyMessage(key, message, streaming, null);
	}

	/** `entryId`: the file entry holding `message`, or `null` for a live event. */
	#applyMessage(key: string, message: Json, streaming: boolean, entryId: string | null): Item[] {
		switch (message.role) {
			case "user":
				if (message.synthetic) return [];
				// A parent's message that arrives mid-turn reaches the agent as a steer wrapped in omp's instructions.
				if (isObject(message.parentIrc)) {
					const parent = message.parentIrc;
					return this.#upsert({ id: key, kind: "user", text: str(parent.body) ?? "", skill: null, from: str(parent.from) ?? null, entryId });
				}
				return this.#upsert(promptItem(key, unwrapSkill(textOf(message.content)), { from: null, entryId, ...imagesOf(message.content) }));
			case "custom": {
				const details = isObject(message.details) ? message.details : {};
				if (message.customType === SKILL_PROMPT) {
					const skill = str(details.name);
					// Subagents get skills as hidden context the user never typed.
					if (message.attribution !== "user" || !skill) return [];
					return this.#upsert(promptItem(key, { text: skillArgs(message), skill }, { from: null, entryId: null, ...imagesOf(message.content) }));
				}
				if (message.customType !== COLLAB_PROMPT) return [];
				return this.#upsert(promptItem(key, unwrapSkill(textOf(message.content)), { from: str(details.from) ?? null, entryId: null, ...imagesOf(message.content) }));
			}
			case "assistant":
				return this.#applyAssistant(key, message, streaming, entryId);
			case "toolResult": {
				const callId = str(message.toolCallId);
				if (callId) this.#settled.add(`tool:${callId}`);
				return [
					...this.#upsertTool(callId, str(message.toolName), undefined, message.isError ? "error" : "ok", { ...imagesOf(message.content), ...artifactSave(message.toolName, message.isError, message.details), ...this.#askResult(callId, message.content) }),
					...this.#upsertEvalSaves(callId, message.toolName, message.details),
				];
			}
			case "bashExecution":
				return this.#upsert({ id: key, kind: "user", text: shellRun(message), skill: null, from: null, entryId: null });
			default:
				return [];
		}
	}

	#applyAssistant(key: string, message: Json, streaming: boolean, entryId: string | null): Item[] {
		const changed: Item[] = [];
		const content = Array.isArray(message.content) ? message.content : [];
		content.forEach((block, index) => {
			if (!isObject(block)) return;
			if (block.type === "text" && typeof block.text === "string" && block.text) {
				const { body, suggestions, further } = splitSuggestions(block.text);
				changed.push(...this.#upsert({ id: `${key}:${index}`, kind: "assistant", text: body, streaming, suggestions, ...(further.length > 0 && { further }), entryId }));
			} else if (block.type === "thinking" && typeof block.thinking === "string" && block.thinking) {
				changed.push(...this.#upsert({ id: `${key}:${index}`, kind: "thinking", text: block.thinking, streaming }));
			} else if (block.type === "toolCall") {
				changed.push(...this.#upsertTool(str(block.id), str(block.name), this.#callSummary(block.id, block.name, block.arguments, block.intent), undefined));
			}
		});
		if (!streaming && (message.stopReason === "error" || message.stopReason === "aborted")) {
			const text = message.stopReason === "aborted" ? "Interrupted." : `Error: ${str(message.errorMessage) ?? "request failed"}`;
			changed.push(...this.#upsert({ id: `${key}:stop`, kind: "notice", level: message.stopReason === "aborted" ? "warning" : "error", text }));
		}
		return changed;
	}

	#callSummary(callId: unknown, name: unknown, args: unknown, intent: unknown): string {
		if (name !== "ask" || !isObject(args) || typeof args.html !== "string") return toolSummary(args, intent, TOOL_LINE_MAX);
		if (typeof callId === "string") this.#askForms.set(callId, args.html);
		return askSummary(args.html);
	}

	#askResult(callId: unknown, content: unknown): { ask?: AskRecord } {
		const html = typeof callId === "string" ? this.#askForms.get(callId) : undefined;
		const ask = html === undefined ? null : askRecord(html, textOf(content));
		return ask ? { ask } : {};
	}

	#upsertLiveTool(
		callId: string | undefined,
		name: string | undefined,
		summary: string | undefined,
		status: ToolItem["status"] | undefined,
		result: { artifact?: ArtifactSave; ask?: AskRecord } = {},
	): Item[] {
		if (!callId || this.#settled.has(`tool:${callId}`)) return [];
		return this.#upsertTool(callId, name, summary, status, result);
	}

	/** Each artifact version an `eval` call saved, as the `artifact` call its cell made; a cell that failed after a save still saved it. */
	#upsertEvalSaves(callId: string | undefined, toolName: unknown, details: unknown): Item[] {
		if (!callId || toolName !== "eval") return [];
		return evalSaves(details).flatMap((artifact, index) => this.#upsertTool(`${callId}:artifact:${index}`, "artifact", artifact.title, "ok", { artifact }));
	}

	/** Tool calls show up as content blocks, execution events, and result messages; merge them by call id. */
	#upsertTool(
		callId: string | undefined,
		name: string | undefined,
		summary: string | undefined,
		status: ToolItem["status"] | undefined,
		result: { images?: string[]; artifact?: ArtifactSave; ask?: AskRecord } = {},
	): Item[] {
		if (!callId) return [];
		const id = `tool:${callId}`;
		const prev = this.#items.get(id);
		const base: ToolItem = prev?.kind === "tool" ? prev : { id, kind: "tool", name: name ?? "tool", summary: "", status: "running" };
		return this.#upsert({
			...base,
			name: name ?? base.name,
			summary: summary || base.summary,
			// A finished call stays finished when a later content-block replay reports no status.
			status: status ?? base.status,
			...result,
		});
	}

	#upsert(fresh: Item): Item[] {
		const prev = this.#items.get(fresh.id);
		const item: Item = { ...fresh, at: prev?.at ?? this.#now };
		if (prev && sameItem(prev, item)) return [];
		if (prev || this.#now >= this.#latest) this.#items.set(item.id, item);
		else this.#insert(item);
		if (!prev) this.#latest = Math.max(this.#latest, this.#now);
		return [item];
	}

	/** Put a new item older than the latest after the last item at or before its time, so items with the same time keep their first-seen order. */
	#insert(item: Item): void {
		const entries = [...this.#items];
		let at = entries.length;
		while (at > 0 && (entries[at - 1]![1].at ?? 0) > this.#now) at--;
		entries.splice(at, 0, [item.id, item]);
		this.#items = new Map(entries);
		this.#displacedFrom = Math.min(this.#displacedFrom ?? at, at);
	}
}
