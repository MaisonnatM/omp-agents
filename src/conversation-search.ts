/**
 * The saved conversations' prompts and replies, searched by every word typed. `Conversations` keeps a fold of each
 * session's own file, which `SessionFactsIndex` feeds from its own read of that file, so no file is read a second
 * time and the search itself reads none.
 */
import type { SavedFold } from "./line-reader";
import type { SessionFormat } from "./session-format";
import { formatOf, SESSION_FORMATS } from "./session-formats";
import { searchWords, snippetOf } from "./shared/every-word";
import type { ConversationHit } from "./shared/sessions";
import { messageItemsOf } from "./transcript";

/** Where a text differs from its lowercase: each index, and the text's character there. */
interface Cased {
	at: Uint32Array;
	chars: string;
}

/** A prompt or a reply, by the transcript item id the pane shows it under. */
interface ConversationMessage {
	id: string;
	role: "user" | "assistant";
	/** The text lowercased once when folded, so each search matches without lowercasing it again. */
	lower: string;
	/** What turns `lower` back into the text, kept instead of the text itself: `null` when they are the same, the text when lowercasing changed its length or most of it. */
	cased: Cased | string | null;
}

/** A text where more than one character in this many differs from its lowercase is kept whole: where it differs would take more memory. */
const CASED_SHARE = 8;

/** `text` kept as its lowercase and where it differs, which holds most texts in about half the memory of both. */
function messageOf(id: string, role: "user" | "assistant", text: string): ConversationMessage {
	const lower = text.toLowerCase();
	if (lower === text) return { id, role, lower, cased: null };
	if (lower.length !== text.length) return { id, role, lower, cased: text };
	const at: number[] = [];
	for (let i = 0; i < text.length; i++) {
		if (text.charCodeAt(i) === lower.charCodeAt(i)) continue;
		at.push(i);
		if (at.length * CASED_SHARE > text.length) return { id, role, lower, cased: text };
	}
	return { id, role, lower, cased: { at: Uint32Array.from(at), chars: at.map(i => text[i]).join("") } };
}

/** The text `message` holds, as folded. */
function textOf({ lower, cased }: ConversationMessage): string {
	if (cased === null) return lower;
	if (typeof cased === "string") return cased;
	let text = "";
	let from = 0;
	cased.at.forEach((i, k) => {
		text += lower.slice(from, i) + cased.chars[k];
		from = i + 1;
	});
	return text + lower.slice(from);
}

/** A {@link ConversationFold} as it saves itself: each message as `[id, role, text]`, in file order. */
type SavedMessages = [id: string, role: "user" | "assistant", text: string][];

const isSavedMessages = (saved: unknown): saved is SavedMessages =>
	Array.isArray(saved) &&
	saved.every(message => Array.isArray(message) && message.length === 3 && typeof message[0] === "string" && (message[1] === "user" || message[1] === "assistant") && typeof message[2] === "string");

/** A session file's prompts and replies in file order, by item id, so a message omp writes again keeps its place. */
class ConversationFold implements SavedFold<SavedMessages> {
	readonly messages = new Map<string, ConversationMessage>();
	readonly #format: SessionFormat;

	constructor(format: SessionFormat) {
		this.#format = format;
	}

	applyLine(line: string): void {
		if (!this.#format.messageLine.test(line)) return;
		for (const entry of this.#format.decode(line)) {
			for (const item of messageItemsOf(entry)) this.#set(item.id, item.kind, item.text);
		}
	}

	save(): SavedMessages {
		return Array.from(this.messages.values(), message => [message.id, message.role, textOf(message)]);
	}

	/** The fold `save` wrote down, in `format`; `null` when `saved` is not one. */
	static restore(format: SessionFormat, saved: unknown): ConversationFold | null {
		if (!isSavedMessages(saved)) return null;
		const fold = new ConversationFold(format);
		for (const [id, role, text] of saved) fold.#set(id, role, text);
		return fold;
	}

	#set(id: string, role: "user" | "assistant", text: string): void {
		this.messages.set(id, messageOf(id, role, text));
	}
}

/** The prompts and replies of each listed session's own file, not its subagents', as far as its reader folded them. */
export class Conversations {
	readonly #byPath = new Map<string, ConversationFold>();
	readonly #formats: readonly SessionFormat[];

	/** `formats`: the agents whose files it may be given, each read in its own format. */
	constructor(formats: readonly SessionFormat[] = SESSION_FORMATS) {
		this.#formats = formats;
	}

	/** An empty fold of session file `path`, in place of the one before: for its first read, and for each read that starts the file over. */
	start(path: string): SavedFold {
		const fold = new ConversationFold(formatOf(path, this.#formats));
		this.#byPath.set(path, fold);
		return fold;
	}

	/** The fold of session file `path` that `saved`, what a fold of it saved, holds, in place of the one before; `null`, and no change, when `saved` is not one. */
	restore(path: string, saved: unknown): SavedFold | null {
		const fold = ConversationFold.restore(formatOf(path, this.#formats), saved);
		if (fold) this.#byPath.set(path, fold);
		return fold;
	}

	/** Drop session file `path`, which left the list. */
	forget(path: string): void {
		this.#byPath.delete(path);
	}

	/** The conversations of `sessions`, in the order given, whose prompts or replies hold every word of `query`, each by its latest such message. */
	search(sessions: readonly { id: string; path: string }[], query: string): ConversationHit[] {
		const words = searchWords(query);
		return sessions.flatMap(session => {
			const messages = this.#byPath.get(session.path)?.messages;
			if (!messages) return [];
			let latest: ConversationMessage | undefined;
			let matches = 0;
			for (const message of messages.values()) {
				if (!words.every(word => message.lower.includes(word))) continue;
				latest = message;
				matches++;
			}
			return latest ? [{ sessionId: session.id, messageId: latest.id, role: latest.role, snippet: snippetOf(textOf(latest), query), matches }] : [];
		});
	}
}
