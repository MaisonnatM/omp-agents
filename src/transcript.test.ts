import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSkillPromptMessage } from "./omp/prompts";
import { withFiles } from "./shared/prompt-files";
import { messageItemsOf, Transcript } from "./transcript";
import { requestIn, splitSuggestions, unverifiedNote } from "./shared/transcript";

const assistant = (timestamp: number, content: unknown[], extra: Record<string, unknown> = {}) => ({
	role: "assistant",
	timestamp,
	content,
	...extra,
});
const text = (value: string) => ({ type: "text", text: value });

test("a tool call's line carries more of a long command than a one-line summary, up to a limit", () => {
	const summaryOf = (command: string) => {
		const items = new Transcript().applyEntry({ type: "message", id: "e1", message: assistant(100, [{ type: "toolCall", id: "a", name: "bash", arguments: { command } }]) });
		return items.find(item => item.kind === "tool")?.summary;
	};
	expect(summaryOf("x".repeat(500))).toBe("x".repeat(500));
	expect(summaryOf("x".repeat(5000))?.length).toBe(600);
});

describe("Transcript", () => {
	test("artifact saves fold live and from disk only once, while invalid or failed results stay ordinary tools", () => {
		const details = { file: "page.html", title: "Page", note: "Adjusted spacing", kind: "html", sha256: "a".repeat(64), bytes: 12, savedAt: 1_700_000_000_000 };
		const live = new Transcript();
		expect(live.applyEvent({ type: "tool_execution_end", toolCallId: "a", toolName: "artifact", result: { details }, isError: false })).toMatchObject([{ artifact: details, status: "ok" }]);
		expect(live.applyEntry({ type: "message", id: "e1", message: { role: "toolResult", timestamp: 200, toolCallId: "a", toolName: "artifact", details: { ...details } } })).toEqual([]);
		const disk = new Transcript();
		expect(disk.applyEntry({ type: "message", id: "e1", message: { role: "toolResult", timestamp: 200, toolCallId: "a", toolName: "artifact", details } })).toMatchObject([{ artifact: details }]);
		for (const [toolName, isError, record] of [["artifact", true, details], ["write", false, details], ["artifact", false, { ...details, sha256: "bad" }]] as const) {
			const t = new Transcript();
			t.applyEvent({ type: "tool_execution_end", toolCallId: "a", toolName, isError, result: { details: record } });
			expect(t.items()[0]).not.toHaveProperty("artifact");
		}
		const failedOnDisk = new Transcript();
		failedOnDisk.applyEntry({ type: "message", id: "e1", message: { role: "toolResult", timestamp: 200, toolCallId: "a", toolName: "artifact", isError: true, details } });
		expect(failedOnDisk.items()[0]).toMatchObject({ kind: "tool", status: "error" });
		expect(failedOnDisk.items()[0]).not.toHaveProperty("artifact");
	});

	describe("artifacts saved from an eval cell", () => {
		const save = (file: string, savedAt: number) => ({ file, title: "Page", note: null, kind: "html", sha256: "a".repeat(64), bytes: 12, savedAt });
		const reply = "Saved Page. The user sees it in the Artifacts tab.";
		const saved = { op: "artifact", chars: reply.length };
		const printed = (details: unknown) => ({ text: "{'text': …}", view: { kind: "json", value: { text: reply, details } } });
		const cell = (statusEvents: unknown[], views?: unknown[]) => ({ index: 0, code: "print(await tool.artifact(...))", status: "complete", statusEvents, views });
		const result = (...cells: unknown[]) => ({ type: "message", id: "e1", message: { role: "toolResult", timestamp: 200, toolCallId: "c", toolName: "eval", isError: false, details: { cells } } });
		const savesIn = (entry: unknown) => {
			const t = new Transcript();
			t.applyEntry(entry);
			return t.items().flatMap(item => (item.kind === "tool" && item.artifact ? [item.artifact.file] : []));
		};

		test("each save shows once, live and from disk", () => {
			const entry = result(cell([saved, { op: "run", code: 0 }, saved], [printed(save("a.html", 1)), printed(save("a.html", 1)), printed(save("b.html", 2))]));
			expect(savesIn(entry)).toEqual(["a.html", "b.html"]);

			const live = new Transcript();
			live.applyEvent({ type: "tool_execution_end", toolCallId: "c", toolName: "eval", isError: false, result: { details: entry.message.details } });
			expect(live.items()).toMatchObject([{ name: "eval" }, { name: "artifact", summary: "Page", status: "ok", artifact: { file: "a.html" } }, { artifact: { file: "b.html" } }]);
			expect(live.applyEntry(entry)).toEqual([]);
		});

		test("a cell that finished in the background shows its save", () => {
			const { details } = result(cell([saved], [printed(save("a.html", 1))])).message;
			expect(savesIn({ type: "custom", id: "e2", customType: "job_result", data: { toolCallId: "c", toolName: "eval", result: { details } } })).toEqual(["a.html"]);
		});

		test("a failed save, or a printed record the cell did not save, shows nothing", () => {
			const view = printed(save("a.html", 1));
			expect(savesIn(result(cell([{ ...saved, hasError: true, error: "The file must stay under local://." }], [view])))).toEqual([]);
			expect(savesIn(result(cell([{ op: "artifact", error: "Invalid arguments" }], [view])))).toEqual([]);
			expect(savesIn(result(cell([{ op: "read", chars: reply.length }], [view])))).toEqual([]);
			expect(savesIn(result(cell([saved])))).toEqual([]);
		});
	});

	test("a streamed reply is replaced in place by its file entry, and later events cannot undo it", () => {
		const t = new Transcript();
		t.applyEntry({ type: "message", id: "e1", message: { role: "user", timestamp: 100, content: "say pong" } });
		t.applyEvent({ type: "message_start", message: assistant(200, []) });
		const streaming = t.applyEvent({
			type: "message_update",
			assistantMessageEvent: { type: "text_delta", delta: "po", partial: assistant(200, [text("po")]) },
		});
		expect(streaming).toEqual([{ id: "m200:0", kind: "assistant", text: "po", streaming: true, entryId: null, suggestions: [], at: 200 }]);

		t.applyEntry({ type: "message", id: "e2", message: assistant(200, [text("pong")], { stopReason: "stop" }) });
		// The relay delivers the last update after the local file already has the message.
		const late = t.applyEvent({ type: "message_update", assistantMessageEvent: { partial: assistant(200, [text("pon")]) } });

		expect(late).toEqual([]);
		expect(t.items()).toEqual([
			{ id: "m100", kind: "user", text: "say pong", skill: null, from: null, entryId: "e1", at: 100 },
			{ id: "m200:0", kind: "assistant", text: "pong", streaming: false, entryId: "e2", suggestions: [], at: 200 },
		]);
	});

	test("a replayed message reports only what changed in it", () => {
		const t = new Transcript();
		const update = (reply: string, ...blocks: unknown[]) =>
			t.applyEvent({ type: "message_update", assistantMessageEvent: { partial: assistant(200, [text(reply), ...blocks]) } });
		const call = { type: "toolCall", id: "c1", name: "bash", arguments: { command: "ls" } };

		expect(update("po", call).map(item => item.id)).toEqual(["m200:0", "tool:c1"]);
		expect(update("po", call)).toEqual([]);
		expect(update("pong", call)).toEqual([{ id: "m200:0", kind: "assistant", text: "pong", streaming: true, entryId: null, suggestions: [], at: 200 }]);
		expect(t.applyEvent({ type: "tool_execution_end", toolCallId: "c1", toolName: "bash", isError: true })).toEqual([
			{ id: "tool:c1", kind: "tool", name: "bash", summary: "ls", status: "error", at: 200 },
		]);
	});

	test("a collab prompt renders from its file entry only: the entry carries no message timestamp to merge on", () => {
		const t = new Transcript();
		const prompt = { role: "custom", customType: "collab-prompt", timestamp: 300, content: "hi", details: { from: "probe" } };
		expect(t.applyEvent({ type: "message_start", message: prompt })).toEqual([]);
		t.applyEntry({ type: "custom_message", id: "e3", customType: "collab-prompt", content: "hi", details: { from: "probe" } });
		expect(t.items()).toEqual([{ id: "e3", kind: "user", text: "hi", skill: null, from: "probe", entryId: null, at: 0 }]);
	});

	test("a peer's message shows once, as a prompt from its sender, live and from its file entry", () => {
		const t = new Transcript();
		const details = { id: "irc1", from: "Main", message: "Rebase onto main first." };
		const record = { role: "custom", customType: "irc:incoming", timestamp: 310, content: "<irc>wrapped</irc>", display: true, details };
		const card = { id: "irc:irc1", kind: "user" as const, text: "Rebase onto main first.", skill: null, from: "Main", entryId: null, at: 310 };
		expect(t.applyEvent({ type: "irc_message", message: record })).toEqual([card]);
		t.applyEntry({ type: "custom_message", id: "e4", customType: "irc:incoming", content: "<irc>wrapped</irc>", display: true, details });
		expect(t.items()).toEqual([card]);
	});

	test("a relay this session only observes and a hidden parent steer record show no card", () => {
		const t = new Transcript();
		const relay = { role: "custom", customType: "irc:relay", timestamp: 320, content: "x", details: { id: "r1", from: "A", to: "B", body: "hi" } };
		const hidden = { role: "custom", customType: "irc:incoming", timestamp: 330, content: "x", display: false, details: { id: "irc2", from: "Main", message: "stop" } };
		expect(t.applyEvent({ type: "irc_message", message: relay })).toEqual([]);
		expect(t.applyEvent({ type: "irc_message", message: hidden })).toEqual([]);
	});

	test("a parent's steer shows its message from the parent, not omp's wrapper", () => {
		const t = new Transcript();
		const steer = { role: "user", timestamp: 340, content: "<parent>stop</parent>", parentIrc: { from: "Main", body: "stop" }, steering: true };
		t.applyEntry({ type: "message", id: "e5", message: steer });
		expect(t.items()).toEqual([{ id: "m340", kind: "user", text: "stop", skill: null, from: "Main", entryId: "e5", at: 340 }]);
	});

	test("a prompt's images show inline until omp moves them to its blob store, then through the image route", () => {
		const t = new Transcript();
		const hash = "a".repeat(64);
		const image = (data: string, mimeType = "image/png") => ({ type: "image", data, mimeType });
		const prompt = (data: string) => ({ role: "user", timestamp: 700, content: [text("like this"), image(data), image("PHN2Zz4=", "image/svg+xml")] });
		expect(t.applyEvent({ type: "message_end", message: prompt("aGVsbG8=") })).toMatchObject([{ text: "like this", images: ["data:image/png;base64,aGVsbG8="] }]);
		t.applyEntry({ type: "message", id: "e7", message: prompt(`blob:sha256:${hash}`) });
		expect(t.items()).toMatchObject([{ id: "m700", images: [`/api/image?hash=${hash}&type=image%2Fpng`] }]);
	});

	test("a /skill: prompt keeps its images, live and from its file entry, as omp sends them after the skill's text", () => {
		const t = new Transcript();
		const hash = "b".repeat(64);
		const details = { name: "mma-mode", path: "/s/SKILL.md", args: "match this", prompt: "/skill:mma-mode match this" };
		const prompt = (data: string) => ({ role: "custom", customType: "skill-prompt", content: [text("[IMPORTANT: …]"), { type: "image", data, mimeType: "image/png" }], display: true, details, attribution: "user", timestamp: 800 });
		expect(t.applyEvent({ type: "message_end", message: prompt("aGVsbG8=") })).toEqual([
			{ id: "m800", kind: "user", text: "match this", skill: "mma-mode", from: null, entryId: null, images: ["data:image/png;base64,aGVsbG8="], at: 800 },
		]);
		const { role: _, timestamp: __, ...fields } = prompt(`blob:sha256:${hash}`);
		t.applyEntry({ type: "custom_message", id: "e1", ...fields, timestamp: new Date(800).toISOString() });
		expect(t.items()).toMatchObject([{ id: "m800", images: [`/api/image?hash=${hash}&type=image%2Fpng`] }]);
	});

	test("a prompt's attached files show apart from its text, a skill prompt's arguments included", () => {
		const t = new Transcript();
		const files = withFiles("sum these up", [{ name: "notes.md", text: "# Notes" }, { name: "spec.pdf", text: "Spec" }]);
		t.applyEntry({ type: "message", id: "e1", message: { role: "user", timestamp: 100, content: files } });
		const details = { name: "mma-mode", path: "/s/SKILL.md", args: withFiles("", [{ name: "log.txt", text: "boom" }]) };
		t.applyEntry({ type: "custom_message", id: "e2", customType: "skill-prompt", content: "[IMPORTANT: …]", display: true, attribution: "user", details });
		expect(t.items()).toMatchObject([
			{ id: "m100", text: "sum these up", files: [{ name: "notes.md", text: "# Notes" }, { name: "spec.pdf", text: "Spec" }] },
			{ id: "e2", text: "", skill: "mma-mode", files: [{ name: "log.txt", text: "boom" }] },
		]);
	});

	test("a starting prompt shows after every item as its live message will, and replacing or clearing it reports it removed", () => {
		const t = new Transcript();
		t.applyEvent({ type: "message_end", message: assistant(600, [text("Done")], { stopReason: "stop" }) });
		const prompt = withFiles("sum these up", [{ name: "notes.md", text: "# Notes" }]);
		expect(t.setStarting({ id: "req_1", text: prompt, images: [{ data: "aGk=", mimeType: "image/png" }] })).toEqual([
			{ id: "starting:req_1", kind: "user", text: "sum these up", skill: null, from: null, entryId: null, files: [{ name: "notes.md", text: "# Notes" }], images: ["data:image/png;base64,aGk="], pending: true },
		]);
		expect(t.setStarting({ id: "req_1", text: prompt, images: [] })).toEqual([]);
		expect(t.takeRemoved()).toEqual([]);

		const skill = { id: "req_2", text: `/skill:mma-mode ${withFiles("check this", [{ name: "log.txt", text: "boom" }])}`, images: [] };
		expect(t.setStarting(skill)).toMatchObject([{ id: "starting:req_2", text: "check this", skill: "mma-mode", files: [{ name: "log.txt", text: "boom" }] }]);
		expect(t.items().map(item => item.id)).toEqual(["m600:0", "starting:req_2"]);
		expect(t.takeRemoved()).toEqual(["starting:req_1"]);

		expect(t.setStarting(null)).toEqual([]);
		expect(t.items().map(item => item.id)).toEqual(["m600:0"]);
		expect(t.takeRemoved()).toEqual(["starting:req_2"]);
	});

	test("a prompt the dashboard sent is a dashboard item, live and from the file, never a starting prompt, and not a message", () => {
		const t = new Transcript();
		const update = "[omp-agents] Project update.\n- w1 stopped.";
		expect(t.setStarting({ id: "req_1", text: update, images: [] })).toEqual([]);
		expect(t.items()).toEqual([]);
		expect(t.applyEvent({ type: "message_end", message: { role: "user", timestamp: 100, content: update } })).toEqual([{ id: "m100", kind: "dashboard", text: update, entryId: null, at: 100 }]);
		const entry = { type: "message", id: "e1", message: { role: "user", timestamp: 100, content: [text(update)] } };
		t.applyEntry(entry);
		expect(t.items()).toEqual([{ id: "m100", kind: "dashboard", text: update, entryId: "e1", at: 100 }]);
		expect(messageItemsOf(entry)).toEqual([]);
	});

	test("a fresh session's first prompt shows at once and stays ahead of its reply when the file catches up", () => {
		const t = new Transcript();
		const prompt = { role: "user", timestamp: 600, content: "say pong" };
		t.applyEvent({ type: "message_end", message: prompt });
		t.applyEvent({ type: "message_update", assistantMessageEvent: { partial: assistant(610, [text("po")]) } });
		expect(t.takeDisplaced()).toEqual([]);

		// omp writes the prompt to a new session file only together with the finished reply.
		const reply = assistant(610, [text("pong")], { stopReason: "stop" });
		t.applyEntry({ type: "message", id: "e1", message: prompt });
		t.applyEntry({ type: "message", id: "e2", message: reply });
		t.applyEvent({ type: "notice", level: "info", message: "Saved." });

		expect(t.items().map(item => item.id)).toEqual(["m600", "m610:0", "notice1"]);
		expect(t.items()[1]).toEqual({ id: "m610:0", kind: "assistant", text: "pong", streaming: false, entryId: "e2", suggestions: [], at: 610 });
	});

	test("omp's notices show, except Collab joins and the xd:// tools mounted as MCP servers connect", () => {
		const t = new Transcript();
		t.applyEvent({ type: "notice", level: "info", message: "xd://: mounted mcp__chrome_devtools_click, mcp__chrome_devtools_take_screenshot", source: "xdev" });
		t.applyEvent({ type: "notice", level: "info", message: "omp-agents joined the collab session", source: "collab" });
		t.applyEvent({ type: "notice", level: "warning", message: "Prewalk not armed: no model.", source: "prewalk" });

		expect(t.items()).toEqual([{ id: "notice1", kind: "notice", level: "warning", text: "Prewalk not armed: no model.", at: expect.any(Number) }]);
	});

	test("a fresh session's first /skill: prompt shows at once, and its file entry replaces it in place", () => {
		const t = new Transcript();
		const details = { name: "mma-mode", path: "/s/SKILL.md", args: "fix the scroll", prompt: "/skill:mma-mode fix the scroll" };
		const prompt = { role: "custom", customType: "skill-prompt", content: "[IMPORTANT: …]", display: true, details, attribution: "user", timestamp: 600 };
		expect(t.applyEvent({ type: "message_end", message: prompt })).toEqual([
			{ id: "m600", kind: "user", text: "fix the scroll", skill: "mma-mode", from: null, entryId: null, at: 600 },
		]);
		t.applyEvent({ type: "message_update", assistantMessageEvent: { partial: assistant(610, [text("po")]) } });

		const { role: _, timestamp: __, ...fields } = prompt;
		t.applyEntry({ type: "custom_message", id: "e1", ...fields, timestamp: new Date(600).toISOString() });
		t.applyEntry({ type: "message", id: "e2", message: assistant(610, [text("pong")], { stopReason: "stop" }) });
		t.applyEvent({ type: "message_end", message: prompt });

		expect(t.takeDisplaced()).toEqual([]);
		expect(t.items().map(item => item.id)).toEqual(["m600", "m610:0"]);
	});

	test("a prompt omp can branch at carries its entry id once the file holds it", () => {
		const t = new Transcript();
		const prompt = { role: "user", timestamp: 700, content: "fork me" };
		expect(t.applyEvent({ type: "message_end", message: prompt })).toEqual([
			{ id: "m700", kind: "user", text: "fork me", skill: null, from: null, entryId: null, at: 700 },
		]);
		expect(t.applyEntry({ type: "message", id: "a1b2c3d4", message: prompt })).toEqual([
			{ id: "m700", kind: "user", text: "fork me", skill: null, from: null, entryId: "a1b2c3d4", at: 700 },
		]);
	});

	test("a prompt that reaches the file after its streamed reply moves ahead of it and hands back what it displaced", () => {
		const t = new Transcript();
		t.applyEvent({ type: "message_update", assistantMessageEvent: { partial: assistant(600, [text("hi")]) } });
		t.applyEvent({ type: "message_update", assistantMessageEvent: { partial: assistant(610, [text("po")]) } });
		expect(t.takeDisplaced()).toEqual([]);

		t.applyEntry({ type: "custom_message", id: "e1", customType: "collab-prompt", content: "say pong", timestamp: new Date(605).toISOString() });

		expect(t.takeDisplaced().map(item => item.id)).toEqual(["e1", "m610:0"]);
		expect(t.takeDisplaced()).toEqual([]);
		expect(t.items().map(item => item.id)).toEqual(["m600:0", "e1", "m610:0"]);
	});

	test("a tool call merges its content block, execution events, and result; a late start cannot reopen it", () => {
		const t = new Transcript();
		const call = { type: "toolCall", id: "c1", name: "bash", arguments: { command: "sleep 30 && echo done" } };
		t.applyEntry({ type: "message", id: "e1", message: assistant(400, [call], { stopReason: "toolUse" }) });
		t.applyEvent({ type: "tool_execution_start", toolCallId: "c1", toolName: "bash", args: call.arguments });
		expect(t.items()).toEqual([{ id: "tool:c1", kind: "tool", name: "bash", summary: "sleep 30 && echo done", status: "running", at: 400 }]);

		t.applyEntry({ type: "message", id: "e2", message: { role: "toolResult", timestamp: 401, toolCallId: "c1", toolName: "bash", isError: true } });
		t.applyEvent({ type: "tool_execution_start", toolCallId: "c1", toolName: "bash", args: call.arguments });

		expect(t.items()).toEqual([{ id: "tool:c1", kind: "tool", name: "bash", summary: "sleep 30 && echo done", status: "error", at: 400 }]);
	});

	test("a tool result's images show on its call, and a replayed call keeps them", () => {
		const t = new Transcript();
		const call = { type: "toolCall", id: "s1", name: "browser", arguments: { action: "screenshot" } };
		const hash = "a".repeat(64);
		const content = [
			{ type: "text", text: "Screenshot captured" },
			{ type: "image", data: `blob:sha256:${hash}`, mimeType: "image/webp" },
			{ type: "image", data: "aGk=", mimeType: "image/png" },
			{ type: "image", data: "PHN2Zz4=", mimeType: "image/svg+xml" },
		];
		t.applyEntry({ type: "message", id: "e1", message: assistant(600, [call], { stopReason: "toolUse" }) });
		t.applyEntry({ type: "message", id: "e2", message: { role: "toolResult", timestamp: 601, toolCallId: "s1", toolName: "browser", isError: false, content } });
		t.applyEntry({ type: "message", id: "e1", message: assistant(600, [call], { stopReason: "toolUse" }) });

		expect(t.items()).toEqual([
			{ id: "tool:s1", kind: "tool", name: "browser", summary: "screenshot", status: "ok", images: [`/api/image?hash=${hash}&type=image%2Fwebp`, "data:image/png;base64,aGk="], at: 600 },
		]);
	});

	test("a subagent's yield shows its answer, not the payload type", () => {
		const t = new Transcript();
		const call = { type: "toolCall", id: "y1", name: "yield", arguments: { type: "result", data: "done banana" } };
		t.applyEntry({ type: "message", id: "e1", message: assistant(500, [call], { stopReason: "toolUse" }) });
		expect(t.items()).toEqual([{ id: "tool:y1", kind: "tool", name: "yield", summary: "done banana", status: "running", at: 500 }]);
	});

	test("a tool cut off by an interrupt stops showing as running when the turn ends", () => {
		const t = new Transcript();
		t.applyEvent({ type: "tool_execution_start", toolCallId: "c2", toolName: "bash", args: { command: "sleep 40" } });
		t.applyEvent({ type: "agent_end" });
		expect(t.items()).toEqual([{ id: "tool:c2", kind: "tool", name: "bash", summary: "sleep 40", status: "error", at: expect.any(Number) }]);
	});

	test("thinking streams in place, a redacted block is left out, and an interrupt stops it streaming", () => {
		const t = new Transcript();
		const thinking = (value: string) => ({ type: "thinking", thinking: value });
		const partial = (value: string) =>
			t.applyEvent({
				type: "message_update",
				assistantMessageEvent: { partial: assistant(200, [thinking(value), { type: "redactedThinking", data: "x" }]) },
			});
		expect(partial("")).toEqual([]);
		expect(partial("hm")).toEqual([{ id: "m200:0", kind: "thinking", text: "hm", streaming: true, at: 200 }]);
		expect(partial("hmm")).toEqual([{ id: "m200:0", kind: "thinking", text: "hmm", streaming: true, at: 200 }]);
		t.applyEvent({ type: "agent_end" });
		expect(t.items()).toEqual([{ id: "m200:0", kind: "thinking", text: "hmm", streaming: false, at: 200 }]);

		const saved = new Transcript();
		saved.applyEntry({
			type: "message",
			id: "e2",
			message: assistant(200, [thinking("hmm"), { type: "redactedThinking", data: "x" }, text("ok")], { stopReason: "stop" }),
		});
		expect(saved.items()).toEqual([
			{ id: "m200:0", kind: "thinking", text: "hmm", streaming: false, at: 200 },
			{ id: "m200:2", kind: "assistant", text: "ok", streaming: false, entryId: "e2", suggestions: [], at: 200 },
		]);
	});

	test("a steer and a follow-up show where the agent took them, though omp stamps them when they were queued", () => {
		const t = new Transcript();
		const call = { type: "toolCall", id: "c1", name: "bash", arguments: { command: "sleep 60" } };
		const user = (timestamp: number, content: string) => ({ role: "user", timestamp, content });
		for (const entry of [
			{ type: "message", id: "e1", message: user(100, "sleep, then say DONE") },
			{ type: "message", id: "e2", message: assistant(101, [call], { stopReason: "toolUse" }) },
			{ type: "message", id: "e3", message: { role: "toolResult", timestamp: 110, toolCallId: "c1", toolName: "bash", isError: false } },
			{ type: "message", id: "e4", message: user(102, "steer: add apple") },
			{ type: "message", id: "e5", message: assistant(111, [text("DONE apple")], { stopReason: "stop" }) },
			{ type: "message", id: "e6", message: user(103, "follow-up: say banana") },
			{ type: "message", id: "e7", message: assistant(120, [text("banana")], { stopReason: "stop" }) },
		]) {
			t.applyEntry(entry);
		}
		expect(t.items().map(item => item.id)).toEqual(["m100", "tool:c1", "m102", "m111:0", "m103", "m120:0"]);
	});

	test("a follow-up omp starts live goes after the reply it waited on", () => {
		const t = new Transcript();
		t.applyEvent({ type: "message_end", message: assistant(111, [text("DONE")], { stopReason: "stop" }) });
		t.applyEvent({ type: "message_start", message: { role: "user", timestamp: 103, content: "follow-up: say banana" } });
		expect(t.takeDisplaced()).toEqual([]);
		expect(t.items().map(item => item.id)).toEqual(["m111:0", "m103"]);
	});

	test("file entries render prompts, replies, and settled tool calls; other custom messages stay hidden", () => {
		const t = new Transcript();
		for (const entry of [
			{ type: "model_change", id: "e0", model: "anthropic/claude-opus-5-5" },
			{ type: "message", id: "e1", message: { role: "user", timestamp: 1, content: [text("list files")] } },
			{ type: "custom_message", id: "e2", customType: "skill-injection", content: "secret", display: true },
			{ type: "message", id: "e3", message: assistant(2, [{ type: "toolCall", id: "c9", name: "read", arguments: { path: "." }, intent: "Listing files" }]) },
			{ type: "message", id: "e4", message: { role: "toolResult", timestamp: 3, toolCallId: "c9", toolName: "read", content: [], isError: false } },
			{ type: "message", id: "e5", message: assistant(4, [text("README.md")], { stopReason: "aborted" }) },
		]) {
			t.applyEntry(entry);
		}

		expect(t.items()).toEqual([
			{ id: "m1", kind: "user", text: "list files", skill: null, from: null, entryId: "e1", at: 1 },
			{ id: "tool:c9", kind: "tool", name: "read", summary: "Listing files", status: "ok", at: 2 },
			{ id: "m4:0", kind: "assistant", text: "README.md", streaming: false, entryId: "e5", suggestions: [], at: 4 },
			{ id: "m4:stop", kind: "notice", level: "warning", text: "Interrupted.", at: 4 },
		]);
	});

	test("a skill the dashboard expanded before sending reads as the skill and the words the user typed after it", async () => {
		const baseDir = mkdtempSync(join(tmpdir(), "skill-"));
		const filePath = join(baseDir, "SKILL.md");
		writeFileSync(filePath, "---\nname: poteto-mode\ndescription: d\n---\n\n# Poteto\n\nUser: not the user's words.\n");
		const skill = { name: "poteto-mode", description: "d", filePath, baseDir };
		const sent = (await buildSkillPromptMessage(skill, { args: "do X\nand Y" })).message;
		const bare = (await buildSkillPromptMessage(skill, { args: "" })).message;
		const t = new Transcript();
		t.applyEntry({ type: "custom_message", id: "e1", customType: "collab-prompt", content: sent, details: { from: "probe" } });
		t.applyEntry({ type: "message", id: "e2", message: { role: "user", timestamp: 2, content: [text(bare)] } });

		expect(t.items()).toEqual([
			{ id: "e1", kind: "user", text: "do X\nand Y", skill: "poteto-mode", from: "probe", entryId: null, at: 0 },
			{ id: "m2", kind: "user", text: "", skill: "poteto-mode", from: null, entryId: "e2", at: 2 },
		]);
	});

	test("a skill the user invoked in omp renders from the invocation omp records, and a subagent's hidden skill stays hidden", () => {
		const t = new Transcript();
		const details = { name: "mma-mode", path: "/s/SKILL.md", args: "fix the scroll", prompt: "/skill:mma-mode fix the scroll" };
		t.applyEntry({ type: "custom_message", id: "e1", customType: "skill-prompt", content: "[IMPORTANT: …]", display: true, attribution: "user", details });
		t.applyEntry({ type: "custom_message", id: "e2", customType: "skill-prompt", content: "body", display: false, details: { name: "mma-mode", path: "/s/SKILL.md" } });

		expect(t.items()).toEqual([{ id: "e1", kind: "user", text: "fix the scroll", skill: "mma-mode", from: null, entryId: null, at: 0 }]);
	});

	test("a ! command renders as the user's command and output, fenced past any backticks in it, with its failure", () => {
		const t = new Transcript();
		const run = (timestamp: number, extra: Record<string, unknown>) =>
			t.applyEntry({ type: "message", id: `e${timestamp}`, message: { role: "bashExecution", timestamp, command: "ls", output: "a\n", exitCode: 0, ...extra } });
		run(1, {});
		run(2, { command: "echo '```'", output: "```\n", exitCode: 0 });
		run(3, { output: "", exitCode: 2 });
		run(4, { output: "", exitCode: undefined, cancelled: true });

		expect(t.items().map(item => item.kind === "user" && item.text)).toEqual([
			"```sh\n$ ls\na\n```",
			"````sh\n$ echo '```'\n```\n````",
			"```sh\n$ ls\n```\n\nExit code 2.",
			"```sh\n$ ls\n```\n\nCancelled.",
		]);
	});
});

test("unverifiedNote reads only a bold Not verified line", () => {
	expect(unverifiedNote("**Done.**\n\n**Not verified:** dark mode was not checked.\n\nSuggestions:\n1. Merge on main")).toBe("dark mode was not checked.");
	expect(unverifiedNote("**Done.**\n\nThe not verified part is fine.")).toBeNull();
});

test("requestIn reads the bold Needs you line, its first line below, or a closing question, and nothing else", () => {
	expect(requestIn("**Done.**\n\n**Needs you:** pick a name.\n\n**Done:** tests pass.")).toBe("pick a name.");
	expect(requestIn("**Done.**\n\n**Needs you**:\n- pick a name\n- pick a color")).toBe("- pick a name");
	expect(requestIn("Two ways work.\n\n**Which one do you want?**\n")).toBe("**Which one do you want?**");
	expect(requestIn("Why did it fail? The cache was stale.\n\nAll fixed.")).toBeNull();
});

describe("splitSuggestions", () => {
	test("the block splits off a reply's end, blank lines allowed between items", () => {
		expect(splitSuggestions("Done: tests pass.\n\nSuggestions:\n1. Open the PR\n\n2. Add a test for `x`  \n")).toEqual({
			body: "Done: tests pass.",
			suggestions: ["Open the PR", "Add a test for `x`"],
			further: [],
		});
	});

	test("a Further block after the suggestions splits off too, each list keeping its own prompts", () => {
		expect(splitSuggestions("Done.\n\nSuggestions:\n1. Merge on main\n\nFurther:\n1. Add a dark-mode test\n2. Cache the parse")).toEqual({
			body: "Done.",
			suggestions: ["Merge on main"],
			further: ["Add a dark-mode test", "Cache the parse"],
		});
	});

	test("a Further block alone splits off, and one above the suggestions stays in the body", () => {
		expect(splitSuggestions("Done.\n\nFurther:\n1. Cache the parse")).toEqual({ body: "Done.", suggestions: [], further: ["Cache the parse"] });
		expect(splitSuggestions("Done.\n\nFurther:\n1. Cache the parse\n\nSuggestions:\n1. Merge on main")).toEqual({
			body: "Done.\n\nFurther:\n1. Cache the parse",
			suggestions: ["Merge on main"],
			further: [],
		});
	});

	test("a numbered list without the heading, text after the block, a heading with no items, or a restyled heading stays in the body", () => {
		for (const text of [
			"Steps:\n1. Build\n2. Ship",
			"Suggestions:\n1. Open the PR\nThat is all.",
			"Suggestions:\n1. Open the PR\n- also this",
			"Done.\nSuggestions:",
			"See the Suggestions below\n1. Open the PR",
			"Done.\n**Suggestions:**\n1. Open the PR",
			"Done.\n\nSuggestions:\n1. Merge on main\n\n![Settings](/tmp/s.png)",
		]) {
			expect(splitSuggestions(text)).toEqual({ body: text, suggestions: [], further: [] });
		}
	});

	test("a screenshot above the block stays in the body, and the prompts still split off", () => {
		expect(splitSuggestions("Done.\n\n![Settings](/tmp/s.png)\n\nSuggestions:\n1. Merge on main")).toEqual({
			body: "Done.\n\n![Settings](/tmp/s.png)",
			suggestions: ["Merge on main"],
			further: [],
		});
	});

	test("a reply's item carries its suggestions and shows only the body", () => {
		const t = new Transcript();
		t.applyEntry({ type: "message", id: "e1", message: assistant(300, [text("Done.\nSuggestions:\n1. Ship it")], { stopReason: "stop" }) });
		expect(t.items()).toEqual([{ id: "m300:0", kind: "assistant", text: "Done.", streaming: false, entryId: "e1", suggestions: ["Ship it"], at: 300 }]);
	});
});
