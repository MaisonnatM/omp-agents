import { globsOf } from "./publish";

/** What replies say when nobody looked at a UI change on screen, as in a `**Not verified:**` line; each matches within one line. */
export const NOT_SEEN: readonly RegExp[] = [
	/\bnot (?:been )?seen (?:it )?on (?:the )?screen\b/i,
	/\b(?:no|without(?: a| any)?) screenshots?\b/i,
	/\b(?:UI|page|screen|app)s? (?:was |were |is )?not (?:checked|seen|opened|viewed|looked at)\b/i,
	/\b(?:didn['’]t|did not|haven['’]t|have not|never|couldn['’]t|could not) (?:open|look at|see|seen|view|screenshot|check)\b[^.\n]*\b(?:browser|on screen|screenshots?|UI|app|page|dialog|popover)\b/i,
];

/** The first line of `text` that says a UI change was not seen on screen, trimmed, or `undefined`. */
export function notSeenLine(text: string): string | undefined {
	return text.split("\n").map(line => line.trim()).find(line => NOT_SEEN.some(phrase => phrase.test(line)));
}

/** Whether a tool call looked at a page on screen: a screenshot tool, a `read` of an image, or a bash or eval run of `browse.ts` or a screenshot. */
export function looksOnScreen(name: string, input: Record<string, unknown>): boolean {
	if (/screenshot/i.test(name)) return true;
	if (name === "read") return typeof input.path === "string" && /\.(?:png|jpe?g|webp|gif)(?::|$)/i.test(input.path);
	const script = name === "bash" ? input.command : name === "eval" ? input.code : undefined;
	return typeof script === "string" && /\bbrowse\.ts\b|screenshot/i.test(script);
}

interface Block {
	type?: string;
	text?: unknown;
	id?: unknown;
	name?: unknown;
	arguments?: unknown;
}

/** The fields of a session entry's message that `unseenClaim` reads; omp's `SessionEntry` holds them. */
interface BranchMessage {
	role: string;
	content?: unknown;
	toolCallId?: string;
	isError?: boolean;
}

/**
 * The line of the session's last reply, an assistant message with text and no tool call, that says the UI was not seen on screen,
 * or `undefined` when it says no such thing or a later successful tool call looked at a page on screen.
 */
export function unseenClaim(entries: readonly { type: string; message?: BranchMessage }[]): string | undefined {
	const calls = new Map<string, { name: string; input: Record<string, unknown> }>();
	let claim: string | undefined;
	for (const { type, message } of entries) {
		if (type !== "message" || !message) continue;
		if (message.role === "assistant" && Array.isArray(message.content)) {
			const blocks = message.content as Block[];
			if (blocks.some(block => block?.type === "toolCall")) {
				for (const block of blocks) {
					if (block?.type === "toolCall" && typeof block.id === "string" && typeof block.name === "string") calls.set(block.id, { name: block.name, input: (block.arguments ?? {}) as Record<string, unknown> });
				}
			} else {
				const text = blocks.flatMap(block => (block?.type === "text" && typeof block.text === "string" ? [block.text] : [])).join("\n");
				if (text.trim()) claim = notSeenLine(text);
			}
		} else if (message.role === "toolResult" && claim !== undefined && message.isError !== true) {
			const call = calls.get(message.toolCallId ?? "");
			if (call && looksOnScreen(call.name, call.input)) claim = undefined;
		}
	}
	return claim;
}

/** The files of `files` that `paths`, the text of `.omp/ui-paths`, matches; none without the file. */
export function uiFilesOf(paths: string | undefined, files: string[]): string[] {
	if (paths === undefined) return [];
	const globs = globsOf(paths);
	return files.filter(file => globs.some(glob => glob.match(file)));
}

/**
 * Why `action` may not go ahead, or `undefined` when it may: a branch changing `uiFiles` needs its change seen on screen,
 * and `claim`, a line of the last reply or of the stage call, says it was not.
 */
export function unseenRefusal(action: string, uiFiles: string[], claim: string | undefined): string | undefined {
	if (claim === undefined || uiFiles.length === 0) return undefined;
	const named = uiFiles.slice(0, 5).map(file => `\`${file}\``).join(", ");
	const more = uiFiles.length > 5 ? ` and ${uiFiles.length - 5} more` : "";
	const quote = claim.length > 200 ? `${claim.slice(0, 199)}…` : claim;
	return `${action}: the branch changes ${named}${more}, which \`.omp/ui-paths\` matches, and your last reply says the change was not seen on screen: "${quote}". Look at it first: serve the change (in omp-agents, \`bun scripts/smoke-server.ts --port <port>\` serves this checkout on a fixture), open each changed page headless (\`bun scripts/browse.ts <url>\`, or the headless-browser skill), \`read\` each screenshot, and take a before screenshot on the base branch and an after one in the same state and size. Attach both to your reply, then retry.`;
}
