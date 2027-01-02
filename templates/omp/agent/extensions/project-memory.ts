import { homedir } from "node:os";
import { resolve } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { BODY_MAX, LINE_MAX, MEMORY_KINDS, SLUG_MAX } from "./project-memory/contract";
import { applyMemoryOps, indexText, MEMORY_LIMIT, memoryTip, parseOps, readMemory, type Slug } from "./project-memory/memory";
import { intentOf, isFirstPrompt, lastSeen, newsFor, NOTE_TYPE } from "./project-memory/news";
import { FEEDBACK_CHECK, FEEDBACK_NOTE, FEEDBACK_TYPE, marksOneOff, NO_PREFERENCES, PREFERENCE_PREFIX, PREFERENCES_TYPE, preferencesText, readsAsFeedback, shownPreferences } from "./project-memory/preferences";
import { placeOf, recordIntent } from "./project-memory/repo";

const text = (value: string, isError?: boolean) => ({ content: [{ type: "text" as const, text: value }], ...(isError ? { isError } : {}) });

const textOf = (content: unknown): string =>
	typeof content === "string" ? content : Array.isArray(content) ? content.map(part => (part?.type === "text" ? part.text : "")).join("\n") : "";
const oneShot = (ctx: ExtensionContext) => ctx.mode === "print" || ctx.mode === "json";

export default function projectMemory(pi: ExtensionAPI) {
	/** Whether the user's feedback still waits to be saved or marked as a one-off. */
	let waiting = false;
	let reply = { text: "", stopReason: "" };
	/** Preferences queued for the next prompt, which the branch does not show yet. */
	let queued = "";
	const z = pi.zod;
	const params = z.object({
		repo: z.string().optional().describe("A folder in another git repository, for a session that keeps several repositories' memory; omitted, the session's own."),
		read: z.string().optional().describe("A memory's slug: returns its line, source, and body."),
		ops: z
			.array(
				z.object({
					op: z.enum(["add", "update", "delete"]),
					slug: z.string().describe(`Lowercase letters, digits, and hyphens, at most ${SLUG_MAX}, such as \`release-needs-tag\`.`),
					kind: z.enum(MEMORY_KINDS).optional().describe("Required for add."),
					line: z.string().optional().describe(`Required for add: one self-contained line of at most ${LINE_MAX} characters, readable without the body.`),
					body: z.string().optional().describe(`Required for add: the detail, at most ${BODY_MAX} characters.`),
				}),
			)
			.optional()
			.describe("One batch of changes, applied all or nothing in order."),
	});

	pi.registerTool({
		loadMode: "essential",
		name: "project_memory",
		label: "Project memory",
		description: [
			"Reads and changes the memory this git repository's omp sessions share: facts and lessons, one per slug.",
			"With no arguments it lists the index; `read` returns one memory's body; `ops` applies one batch of add, update, and delete.",
			"Write a memory when you learn a fact the code does not show, or when a mistake teaches a lesson.",
			"A personal rule, or a word of the user's, that holds in one repository goes here too, never in the global files under ~/.omp/agent.",
			"A product or architecture decision is not a memory: record it in docs/decisions through the decision-records skill.",
			`What the user wants again and again in this repository, such as a look, a pattern, or a way of working, is a fact whose slug starts with \`${PREFERENCE_PREFIX}\`: its line stays in the context of every session and subagent.`,
			"Update an existing memory rather than add a near-duplicate, and keep each `line` self-contained.",
		].join(" "),
		parameters: params,
		async execute(_id, raw, _signal, _onUpdate, ctx) {
			const parsed = params.safeParse(raw);
			if (!parsed.success) return text("Invalid project_memory input.", true);
			const { repo } = parsed.data;
			const read = parsed.data.read === "" ? undefined : parsed.data.read;
			const ops = parsed.data.ops?.length ? parsed.data.ops : undefined;
			if (read !== undefined && ops !== undefined) return text("Pass either read or ops, not both.", true);
			const folder = repo === undefined ? ctx.cwd : resolve(ctx.cwd, repo.replace(/^~(?=\/|$)/, () => homedir()));
			const place = placeOf(folder);
			if (!place) return text(`Project memory needs a git repository, and ${folder} is not in one.`, true);
			const { commonDir } = place.root;
			try {
				if (ops === undefined) {
					const doc = readMemory(commonDir, memoryTip(commonDir));
					if (read === undefined) return text(indexText(doc) || "This repository has no memories yet.");
					const memory = doc.memories[read as Slug];
					if (!memory) return text(`No memory has the slug ${read}; project_memory with no arguments lists them.`, true);
					return text(`${read} [${memory.kind}] — ${memory.line} (updated ${memory.updated}, source ${memory.source})\n\n${memory.body}`);
				}
				if (ctx.agent.kind === "sub") return text("A subagent may read project memory but not change it; tell your parent session what to remember.", true);
				const domain = parseOps(ops);
				const plan = domain.ok ? applyMemoryOps(commonDir, ctx.sessionManager.getSessionId(), domain.ops, new Date().toISOString().slice(0, 10)) : domain;
				if (!plan.ok) return text(`Refused, nothing written: ${plan.reasons.join(" ")}`, true);
				if (ops.some(({ op, slug }) => op !== "delete" && slug.startsWith(PREFERENCE_PREFIX))) waiting = false;
				return text(`${plan.summary}. ${Object.keys(plan.doc.memories).length} of ${MEMORY_LIMIT} memories.`);
			} catch (error) {
				return text(`Project memory failed: ${error instanceof Error ? error.message : String(error)}`, true);
			}
		},
	});

	pi.on("before_agent_start", (event, ctx) => {
		if (event.reason === "revive" || ctx.agent.kind === "sub" || oneShot(ctx)) return;
		const place = placeOf(ctx.cwd);
		if (!place) return;
		const entries = ctx.sessionManager.getBranch();
		const session = ctx.sessionManager.getSessionId();
		const now = new Date();
		const intent = isFirstPrompt(entries) ? intentOf(event.prompt) : null;
		if (intent) recordIntent(place.root, session, intent, now.toISOString());
		const news = newsFor(place, session, lastSeen(entries), now);
		if (!news) return;
		return { message: { customType: NOTE_TYPE, content: news.text, display: false, details: { seen: news.seen } } };
	});

	/** The preferences message the context lacks since its last compaction, `""` when it is up to date. */
	const missingPreferences = (ctx: ExtensionContext): string => {
		const place = oneShot(ctx) ? null : placeOf(ctx.cwd);
		if (!place) return "";
		const { commonDir } = place.root;
		const shown = queued || shownPreferences(ctx.sessionManager.getBranch());
		const current = preferencesText(readMemory(commonDir, memoryTip(commonDir))) || (shown && NO_PREFERENCES);
		return current === shown ? "" : current;
	};

	pi.on("before_agent_start", (_event, ctx) => {
		const content = missingPreferences(ctx);
		queued = "";
		return content ? { message: { customType: PREFERENCES_TYPE, content, display: false } } : undefined;
	});

	// A compaction drops the preferences, and the run may go on for hours before the next prompt.
	pi.on("session_compact", (_event, ctx) => {
		queued = "";
		const content = missingPreferences(ctx);
		if (!content) return;
		const idle = ctx.isIdle();
		if (idle) queued = content;
		pi.sendMessage({ customType: PREFERENCES_TYPE, content, display: false, attribution: "agent" }, { deliverAs: idle ? "nextTurn" : "aside" });
	});

	const reset = () => {
		waiting = false;
		queued = "";
		reply = { text: "", stopReason: "" };
	};
	pi.on("session_switch", reset);
	pi.on("session_branch", reset);
	pi.on("session_tree", reset);

	const listens = (ctx: ExtensionContext) => ctx.agent.kind !== "sub" && !oneShot(ctx) && placeOf(ctx.cwd) !== null;

	pi.on("before_agent_start", (event, ctx) => {
		if (event.reason === "revive" || !readsAsFeedback(event.prompt) || !listens(ctx)) return;
		return { message: { customType: FEEDBACK_TYPE, content: FEEDBACK_NOTE, display: false } };
	});

	pi.on("message_end", (event, ctx) => {
		const { message } = event;
		if (message.role === "assistant") reply = { text: textOf(message.content), stopReason: message.stopReason };
		else if (message.role === "user" && !message.synthetic && message.attribution !== "agent" && readsAsFeedback(textOf(message.content)) && listens(ctx)) waiting = true;
	});

	pi.on("tool_result", event => {
		if (waiting && !event.isError && (event.toolName === "edit" || event.toolName === "write") && /\.omp\/agent\/AGENTS\.md/.test(JSON.stringify(event.input))) waiting = false;
	});

	pi.on("session_stop", () => {
		if (!waiting || reply.stopReason === "error" || reply.stopReason === "aborted") return;
		// Asked once per message, so an agent that answers neither way still gets to stop.
		waiting = false;
		return marksOneOff(reply.text) ? undefined : { continue: true, additionalContext: FEEDBACK_CHECK };
	});
}
