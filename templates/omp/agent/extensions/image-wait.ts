// A `read` of an image that does not exist yet waits while a command that may still make it runs, such as a screenshot
// taken in the same response, then answers with the image. omp judges a whole response's calls before it runs any of
// them, so the wait starts once the read failed, when the other calls run.
import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";

/** How long a read waits at most; omp stops a handler at 30 seconds. */
const LIMIT_MS = 20_000;
const POLL_MS = 200;
const IMAGE = /\.(png|jpe?g|webp|gif)$/i;
/** The calls that can make an image; an agent's own reads and searches cannot. */
const MAKERS = new Set(["bash", "eval", "write"]);
/** The longest side and the size Claude takes as they are; omp's own read shrinks a larger image. */
const MAX_SIDE = 2000;
const MAX_BYTES = 3_500_000;

const sizeOf = (file: string): number => statSync(file, { throwIfNoEntry: false })?.size ?? 0;

export default function imageWait(pi: ExtensionAPI, limitMs = LIMIT_MS) {
	/** The calls running now that may make a file. */
	const calls = new Set<string>();
	/** When each read running now started. */
	const reads = new Map<string, number>();
	pi.on("tool_execution_start", event => {
		if (MAKERS.has(event.toolName)) calls.add(event.toolCallId);
		else if (event.toolName === "read") reads.set(event.toolCallId, Date.now());
	});
	pi.on("tool_execution_end", event => {
		calls.delete(event.toolCallId);
		reads.delete(event.toolCallId);
	});
	pi.on("agent_end", () => {
		calls.clear();
		reads.clear();
	});

	pi.on("tool_result", async (event, ctx) => {
		const { path } = event.input as { path?: unknown };
		if (event.toolName !== "read" || !event.isError || typeof path !== "string" || !IMAGE.test(path) || /^[a-z][\w+.-]*:\/\//i.test(path)) return;
		const file = resolve(ctx.cwd, path.replace(/^~(?=\/)/, homedir()));
		// An image last written before the read started failed for another reason, such as its size, so omp's own error stands.
		if ((statSync(file, { throwIfNoEntry: false })?.ctimeMs ?? Infinity) < (reads.get(event.toolCallId) ?? 0)) return;
		// The eval cell that made this read waits for it, so it cannot make the file meanwhile.
		const running = () => [...calls].some(id => id !== event.parentToolCallId) || (ctx.getAsyncJobSnapshot()?.running ?? []).some(job => job.type !== "task");
		if (!existsSync(file) && !running()) return;
		const until = Date.now() + limitMs;
		let size = sizeOf(file);
		for (;;) {
			// Read before the pause, so a command that ends during it still gets one last look.
			const more = running() && Date.now() < until;
			await Bun.sleep(POLL_MS);
			const before = size;
			size = sizeOf(file);
			// Two equal sizes in a row mean the file is written in full.
			if (size > 0 && size === before) break;
			if (more || (size > 0 && Date.now() < until + POLL_MS)) continue;
			// "Not found" alone reads as a wrong path, so the agent would ask for the image again instead of waiting.
			if (running())
				return { content: [{ type: "text" as const, text: `${path} is not ready after ${limitMs / 1000} seconds, and a command is still running. If that command makes it, call \`wait\` until it ends, then read the image; otherwise check the path.` }] };
			return;
		}
		const bytes = readFileSync(file);
		const png = bytes.length > 24 && bytes.toString("latin1", 1, 4) === "PNG";
		if (!png || bytes.length > MAX_BYTES || Math.max(bytes.readUInt32BE(16), bytes.readUInt32BE(20)) > MAX_SIDE)
			return { content: [{ type: "text" as const, text: `${path} was not written yet when this read ran. It is there now: read it again.` }] };
		return {
			content: [
				{ type: "text" as const, text: `Read image file ${path}, once the command that makes it had written it.` },
				{ type: "image" as const, data: bytes.toString("base64"), mimeType: "image/png" },
			],
			isError: false,
		};
	});
}
