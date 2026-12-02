/**
 * Rebuilds the reply omp streams in `messageUpdates: "delta"` mode (omp's `rpc-session-events.ts`) into the frames omp
 * writes in its default `"full"` mode, so every reader of a session event sees `message` and
 * `assistantMessageEvent.partial` whole. omp then sends each token once instead of the whole reply twice per token.
 */
import { isObject } from "../json";
import { utils } from "./modules";

type Json = Record<string, unknown>;

/** The filter command that turns delta mode on; omp without it answers with an error and keeps sending whole replies, which {@link StreamAssembler} passes through. */
export const DELTA_FILTER = { type: "set_event_filter", events: null, messageUpdates: "delta" };
/** omp's default, whole replies: asked for while a message streams whose start this server never saw, as after a restart mid-reply. */
export const FULL_FILTER = { type: "set_event_filter", events: null, messageUpdates: "full" };

/** A message omp is still streaming, as rebuilt so far. */
interface Open {
	message: Json;
	/**
	 * Each tool call's arguments as streamed so far, by content index, with the length last parsed; `null` for a call a
	 * whole frame showed mid-stream, whose earlier text no delta repeats, so it keeps those arguments until its end.
	 */
	json: Map<number, { text: string; parsedLen: number } | null>;
}

/** The empty block a `*_start` opens when omp sent no shell for it. */
const SHELLS: Record<string, Json> = {
	text_start: { type: "text", text: "" },
	thinking_start: { type: "thinking", thinking: "" },
	toolcall_start: { type: "toolCall", arguments: {} },
};

export class StreamAssembler {
	/** By omp's `messageId`. */
	readonly #open = new Map<string, Open>();

	/**
	 * `event` as omp writes it in full mode: a delta `message_update` gets its rebuilt message, every other frame passes
	 * as it came. `null` for a delta of a message whose start this assembler never saw, which its `message_end` carries whole.
	 */
	rebuild(event: unknown): unknown {
		if (!isObject(event)) return event;
		const id = typeof event.messageId === "string" ? event.messageId : null;
		switch (event.type) {
			case "message_start":
				if (id !== null && isObject(event.message)) this.#open.set(id, { message: copy(event.message), json: new Map() });
				return event;
			case "message_end":
				if (id !== null) this.#open.delete(id);
				return event;
			case "agent_end":
				this.#open.clear();
				return event;
			case "message_update":
				return id === null ? event : this.#update(id, event);
			default:
				return event;
		}
	}

	#update(id: string, event: Json): Json | null {
		const update = event.assistantMessageEvent;
		if (!isObject(update)) return event;
		if (isObject(update.partial)) {
			// A whole frame, sent before omp took the filter: it is the base the deltas after it apply to.
			const message = copy(update.partial);
			const json = new Map<number, null>();
			(message.content as unknown[]).forEach((block, index) => {
				if (isObject(block) && block.type === "toolCall") json.set(index, null);
			});
			this.#open.set(id, { message, json });
			return event;
		}
		let open = this.#open.get(id);
		if (update.type === "start" && isObject(update.message)) {
			open = { message: copy(update.message), json: new Map() };
			this.#open.set(id, open);
		}
		if (!open) return null;
		const message = (open.message = apply(open, update));
		return { ...event, message, assistantMessageEvent: { ...update, partial: message } };
	}
}

/** `message` with a content array of its own, so the blocks this assembler replaces never change a message a reader holds. */
function copy(message: Json): Json {
	return { ...message, content: Array.isArray(message.content) ? [...message.content] : [] };
}

/** The message after `update`, a new object whose content array is a new one; unchanged blocks are shared. */
function apply(open: Open, update: Json): Json {
	const index = typeof update.contentIndex === "number" ? update.contentIndex : -1;
	const content = Array.isArray(open.message.content) ? [...open.message.content] : [];
	const block: Json = isObject(content[index]) ? content[index] : {};
	const delta = typeof update.delta === "string" ? update.delta : "";
	const ended = typeof update.content === "string" ? update.content : "";
	switch (update.type) {
		case "done":
			return isObject(update.message) ? copy(update.message) : open.message;
		case "error":
			return isObject(update.error) ? copy(update.error) : open.message;
		case "text_start":
		case "thinking_start":
		case "toolcall_start":
			content[index] = isObject(update.block) ? { ...update.block } : { ...SHELLS[update.type] };
			open.json.delete(index);
			break;
		case "text_delta":
			content[index] = { type: "text", ...block, text: `${typeof block.text === "string" ? block.text : ""}${delta}` };
			break;
		case "thinking_delta":
			content[index] = { type: "thinking", ...block, thinking: `${typeof block.thinking === "string" ? block.thinking : ""}${delta}` };
			break;
		case "toolcall_delta": {
			const known = open.json.get(index);
			if (known === null) return open.message;
			const json = known ?? { text: "", parsedLen: 0 };
			json.text += delta;
			open.json.set(index, json);
			// Parsed again only once the arguments grew enough, as omp's providers do, so a long `write` costs O(N log N), not O(N²).
			const parsed = utils.parseStreamingJsonThrottled(json.text, json.parsedLen);
			if (!parsed) return open.message;
			json.parsedLen = parsed.parsedLen;
			content[index] = { type: "toolCall", ...block, arguments: parsed.value };
			break;
		}
		case "text_end":
			content[index] = { ...(isObject(update.block) ? update.block : block), type: "text", text: ended };
			break;
		case "thinking_end":
			content[index] = { ...(isObject(update.block) ? update.block : block), type: "thinking", thinking: ended };
			break;
		case "toolcall_end":
			if (isObject(update.toolCall)) content[index] = update.toolCall;
			open.json.delete(index);
			break;
		case "image_end":
			if (isObject(update.content)) content[index] = update.content;
			break;
		default:
			return open.message;
	}
	return { ...open.message, content };
}
