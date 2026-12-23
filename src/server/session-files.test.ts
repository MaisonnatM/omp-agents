import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claudeCodeFormat } from "../foreign/claude-code";
import { codexFormat } from "../foreign/codex";
import { ompFormat } from "../session-formats";
import { SessionFiles } from "./session-files";

const roots: string[] = [];
afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const at = "2026-10-01T12:00:00.000Z";
const model = { api: "anthropic-messages", provider: "anthropic", model: "claude" };

/** A session file with one prompt answered at `mtime`, so that omp lists it, dated `mtime`. */
function writeSession(path: string, id: string, title: string, mtime: number): void {
	const time = new Date(mtime).toISOString();
	const lines = [
		{ type: "session", version: 3, id, timestamp: at, cwd: "/tmp", title },
		{ type: "message", id: "u1", parentId: null, timestamp: time, message: { role: "user", content: "hello", timestamp: 1 } },
		{ type: "message", id: "a1", parentId: "u1", timestamp: time, message: { role: "assistant", ...model, content: [{ type: "text", text: "hi" }], stopReason: "stop", timestamp: 2 } },
	];
	writeFileSync(path, `${lines.map(line => JSON.stringify(line)).join("\n")}\n`);
	utimesSync(path, mtime / 1000, mtime / 1000);
}

const writeLines = (path: string, lines: unknown[]): void => writeFileSync(path, `${lines.map(line => JSON.stringify(line)).join("\n")}\n`);

function setup() {
	const root = mkdtempSync(join(tmpdir(), "omp-agents-session-files-"));
	roots.push(root);
	const project = join(root, "omp", "project");
	mkdirSync(project, { recursive: true });
	const claude = join(root, "claude");
	const codex = join(root, "codex", "sessions");
	return { root, project, claude, codex, files: new SessionFiles([ompFormat(join(root, "omp")), claudeCodeFormat(claude), codexFormat(codex)]) };
}

const titles = (files: SessionFiles): (string | null)[] => files.past(() => false, () => false, () => null, () => false).map(session => session.title);
const pastIds = (files: SessionFiles): string[] => files.past(() => false, () => false, () => null, () => false).map(session => session.sessionId);

/** One message entry of an omp session file, written at `time`. */
const message = (id: string, parentId: string | null, time: string, role: "user" | "assistant", text: string) => ({
	type: "message",
	id,
	parentId,
	timestamp: time,
	message: role === "user" ? { role, content: text, timestamp: Date.parse(time) } : { role, ...model, content: [{ type: "text", text }], stopReason: "stop", timestamp: Date.parse(time) },
});

/**
 * Session `orig`, and the copy omp went on with in a new file when it could not keep writing `orig`'s, as omp's move off a
 * held file writes it: a new id whose header names `orig`, every turn of `orig`, and a newer one.
 */
function continuedSession(project: string) {
	const original = join(project, "2026-11-01T10-00-00-000Z_orig.jsonl");
	const copy = join(project, "2026-11-01T10-05-00-000Z_copy.jsonl");
	const turn = [message("m1", null, "2026-11-01T10:00:01.000Z", "user", "Fix the login in https://github.com/acme/app/pull/7"), message("m2", "m1", "2026-11-01T10:00:02.000Z", "assistant", "On it")];
	writeLines(original, [{ type: "session", version: 3, id: "orig", timestamp: "2026-11-01T10:00:00.000Z", cwd: "/tmp" }, ...turn]);
	utimesSync(original, 1_000, 1_000);
	const writeCopy = () => {
		writeLines(copy, [
			{ type: "session", version: 3, id: "copy", timestamp: "2026-11-01T10:05:00.000Z", cwd: "/tmp", parentSession: "orig", continuationOf: "orig" },
			...turn,
			message("m3", "m2", "2026-11-01T10:05:01.000Z", "user", "Carry on"),
		]);
		utimesSync(copy, 2_000, 2_000);
	};
	return { original, copy, writeCopy };
}

describe("SessionFiles", () => {
	test("a refresh reads only the files the watcher reported", async () => {
		const { project, files } = setup();
		const a = join(project, "a.jsonl");
		const b = join(project, "b.jsonl");
		writeSession(a, "a", "first", 1_000_000);
		writeSession(b, "b", "second", 2_000_000);
		expect(await files.scan()).toBe(true);
		expect(titles(files)).toEqual(["second", "first"]);

		// Both change on disk; only `a` is reported.
		writeSession(a, "a", "first, renamed", 3_000_000);
		writeSession(b, "b", "second, renamed", 4_000_000);
		expect(files.touch(a)).toBe(true);
		expect(await files.refresh()).toBe(true);
		expect(titles(files)).toEqual(["first, renamed", "second"]);

		expect(await files.refresh()).toBe(false);
	});

	test("the past list leaves out a session marked as an `omp -p` run once its facts are read", async () => {
		const { project, files } = setup();
		const headlessPath = join(project, "headless.jsonl");
		writeSession(join(project, "kept.jsonl"), "kept", "kept", 1_000_000);
		writeSession(headlessPath, "headless", "one-shot", 2_000_000);
		const mark = (headless: boolean, id: string) => writeFileSync(headlessPath, `${JSON.stringify({ type: "custom", customType: "omp-agents.headless", data: { headless }, id, parentId: "a1", timestamp: at })}\n`, { flag: "a" });
		mark(true, "h1");
		await files.scan();
		expect(await files.refreshFacts()).toBe(true);
		expect(titles(files)).toEqual(["kept"]);

		// Resumed in a terminal, it lists again.
		mark(false, "h2");
		files.touch(headlessPath);
		await files.refresh();
		expect(await files.refreshFacts()).toBe(true);
		expect(titles(files)).toEqual(["one-shot", "kept"]);
	});

	test("a listed session in a linked worktree counts in its main checkout before its transcript is read", async () => {
		const { root, project, files } = setup();
		const main = join(realpathSync(root), "app");
		const linked = join(realpathSync(root), "app-wt", "fix");
		mkdirSync(main);
		const git = (...args: string[]) => Bun.spawnSync(["git", "-C", main, ...args], { stderr: "ignore" });
		git("init", "-q");
		git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "init");
		git("worktree", "add", "-q", "-b", "fix", linked);
		writeLines(join(project, "linked.jsonl"), [{ type: "session", version: 3, id: "linked", timestamp: at, cwd: linked }, message("u1", null, at, "user", "hello"), message("a1", "u1", at, "assistant", "hi")]);
		await files.scan();
		expect(files.past(() => false, () => false, () => null, () => false).map(session => session.workspace?.cwd)).toEqual([main]);
	});

	test("a refresh adds a file that appeared and drops one that is gone", async () => {
		const { project, files } = setup();
		const a = join(project, "a.jsonl");
		writeSession(a, "a", "first", 1_000_000);
		await files.scan();

		const b = join(project, "b.jsonl");
		writeSession(b, "b", "second", 2_000_000);
		files.touch(b);
		expect(await files.refresh()).toBe(true);
		expect(files.pathOf("b")).toBe(b);

		unlinkSync(a);
		files.touch(a);
		expect(await files.refresh()).toBe(true);
		expect(files.pathOf("a")).toBeNull();
		expect(titles(files)).toEqual(["second"]);
	});

	test("a full scan picks up what no event reported, and reports nothing when the list is unchanged", async () => {
		const { project, files } = setup();
		writeSession(join(project, "a.jsonl"), "a", "first", 1_000_000);
		expect(await files.scan()).toBe(true);
		expect(await files.scan()).toBe(false);

		writeSession(join(project, "b.jsonl"), "b", "second", 2_000_000);
		expect(await files.scan()).toBe(true);
		expect(titles(files)).toEqual(["second", "first"]);
	});

	test("a past row keeps its identity until its file or its interruption changes", async () => {
		const { project, files } = setup();
		const a = join(project, "a.jsonl");
		writeSession(a, "a", "first", 1_000_000);
		writeSession(join(project, "b.jsonl"), "b", "second", 2_000_000);
		await files.scan();
		const [b1, a1] = files.past(() => false, () => false, () => null, () => false);
		const [b2, a2] = files.past(() => false, () => false, () => null, () => false);
		expect(b2).toBe(b1!);
		expect(a2).toBe(a1!);

		const [b3, a3] = files.past(() => false, id => id === "a", () => null, () => false);
		expect(b3).toBe(b1!);
		expect(a3).not.toBe(a1!);
		expect(a3!.interrupted).toBe(true);

		writeSession(a, "a", "first, renamed", 3_000_000);
		files.touch(a);
		await files.refresh();
		const [a4, b4] = files.past(() => false, id => id === "a", () => null, () => false);
		expect(b4).toBe(b1!);
		expect(a4!.title).toBe("first, renamed");
	});

	test("an omp past row says why the dashboard ended it unless it was interrupted, and takes a new identity when that changes", async () => {
		const { project, files } = setup();
		writeSession(join(project, "a.jsonl"), "a", "first", 1_000_000);
		await files.scan();
		const [before] = files.past(() => false, () => false, () => null, () => false);
		expect(before!.ended).toBeNull();
		const [after] = files.past(() => false, () => false, id => (id === "a" ? "idle" : null), () => false);
		expect(after).not.toBe(before!);
		expect(after!.ended).toBe("idle");
		const [interrupted] = files.past(() => false, () => true, () => "idle", () => false);
		expect(interrupted!.ended).toBeNull();
	});

	test("a session that was interrupted or stopped while idle keeps what it asked, in its reply or in a question left unanswered", async () => {
		const { project, files } = setup();
		const head = (id: string) => ({ type: "session", version: 3, id, timestamp: at, cwd: "/tmp" });
		const prompt = message("m1", null, at, "user", "Name it");
		const reply = message("m2", "m1", at, "assistant", "**Done.**\n\n**Needs you:** pick a name.\n\nSuggestions:\n1. Call it Ada");
		writeLines(join(project, "reply.jsonl"), [head("reply"), prompt, reply]);
		writeLines(join(project, "answered.jsonl"), [head("answered"), prompt, reply, message("m3", "m2", at, "user", "Ada"), message("m4", "m3", at, "assistant", "Named Ada.")]);
		const call = { type: "toolCall", id: "t1", name: "ask", arguments: { html: '<form><fieldset><legend>Which name?</legend><label><input type="radio" name="n" value="ada"> Ada</label></fieldset></form>' } };
		writeLines(join(project, "asked.jsonl"), [head("asked"), prompt, { ...message("m2", "m1", at, "assistant", ""), message: { role: "assistant", ...model, content: [call], stopReason: "toolUse", timestamp: Date.parse(at) } }]);
		await files.scan();
		const requests = (interrupted: boolean, end: "discard" | "user" | null) => Object.fromEntries(files.past(() => false, () => interrupted, () => end, () => false).map(row => [row.sessionId, row.request?.text ?? null]));
		const kept = { reply: "pick a name.", answered: null, asked: "Which name?" };
		expect(requests(false, "discard")).toEqual(kept);
		expect(requests(true, null)).toEqual(kept);
		expect(requests(false, "user")).toEqual({ reply: null, answered: null, asked: null });
	});

	test("Claude Code and Codex sessions list beside omp's, never interrupted, and their files' changes are touches", async () => {
		const { project, claude, codex, files } = setup();
		writeSession(join(project, "a.jsonl"), "a", "omp session", 1_000_000);
		mkdirSync(join(claude, "-tmp"), { recursive: true });
		const claudeFile = join(claude, "-tmp", "c1.jsonl");
		writeLines(claudeFile, [
			{ type: "user", uuid: "u1", sessionId: "c1", cwd: "/tmp", timestamp: at, message: { role: "user", content: "fix the login" } },
			{ type: "assistant", uuid: "a1", sessionId: "c1", cwd: "/tmp", timestamp: at, message: { role: "assistant", content: [{ type: "text", text: "done" }] } },
		]);
		utimesSync(claudeFile, 2_000, 2_000);
		mkdirSync(join(codex, "2026", "10", "01"), { recursive: true });
		const codexFile = join(codex, "2026", "10", "01", "rollout-2026-10-01T12-00-00-0199a000-0000-7000-8000-000000000001.jsonl");
		writeLines(codexFile, [
			{ type: "session_meta", timestamp: at, payload: { id: "x1", cwd: "/tmp", source: "vscode" } },
			{ type: "response_item", timestamp: at, payload: { type: "message", role: "user", content: [{ type: "input_text", text: "add a test" }] } },
		]);
		utimesSync(codexFile, 3_000, 3_000);

		expect(await files.scan()).toBe(true);
		const rows = files.past(() => false, () => true, () => null, () => false);
		expect(rows.map(row => [row.title, row.source, row.interrupted])).toEqual([
			["add a test", "codex", false],
			["fix the login", "claude-code", false],
			["omp session", "omp", true],
		]);
		expect(files.pathOf("c1")).toBe(claudeFile);
		expect(files.touch(claudeFile)).toBe(true);
		expect(files.touch(codexFile)).toBe(true);
		expect(files.touch(join(claude, "-tmp", "c1", "subagents", "agent-1.jsonl"))).toBe(false);
	});

	test("a session omp went on with in another file lists as that copy alone, which carries its links, and still resolves by its own id", async () => {
		const { project, files } = setup();
		const { original, writeCopy } = continuedSession(project);
		writeCopy();
		expect(await files.scan()).toBe(true);
		expect(pastIds(files)).toEqual(["copy"]);
		expect(files.pathOf("orig")).toBe(original);
		await files.refreshFacts();
		expect(files.past(() => false, () => false, () => null, () => false).map(row => row.pullRequests.map(pr => `${pr.owner}/${pr.repo}#${pr.number}`))).toEqual([["acme/app#7"]]);
		expect(await files.scan()).toBe(false);
		expect(pastIds(files)).toEqual(["copy"]);
	});

	test("the copy replaces its session's row once the watcher reports it, and both list once that session goes on past the copy", async () => {
		const { project, files } = setup();
		const { original, copy, writeCopy } = continuedSession(project);
		await files.scan();
		expect(pastIds(files)).toEqual(["orig"]);

		writeCopy();
		files.touch(copy);
		expect(await files.refresh()).toBe(true);
		expect(pastIds(files)).toEqual(["copy"]);

		// The process that held the original writes a turn the copy never got.
		writeFileSync(original, `${JSON.stringify(message("m3b", "m2", "2026-11-01T10:06:00.000Z", "user", "Also the signup"))}\n`, { flag: "a" });
		utimesSync(original, 3_000, 3_000);
		files.touch(original);
		expect(await files.refresh()).toBe(true);
		expect(pastIds(files)).toEqual(["orig", "copy"]);
	});

	test("a session whose copy is an `omp -p` run lists again once the copy's facts show that", async () => {
		const { project, files } = setup();
		const { copy, writeCopy } = continuedSession(project);
		writeCopy();
		writeFileSync(copy, `${JSON.stringify({ type: "custom", customType: "omp-agents.headless", data: { headless: true }, id: "h1", parentId: "m3", timestamp: at })}\n`, { flag: "a" });
		utimesSync(copy, 2_000, 2_000);
		await files.scan();
		expect(pastIds(files)).toEqual(["copy"]);
		expect(await files.refreshFacts()).toBe(true);
		expect(pastIds(files)).toEqual(["orig"]);
	});

	test("a fork that carries its parent's first prompt lists alone, and one that starts with another prompt lists beside it", async () => {
		const { project, files } = setup();
		const parent = join(project, "2026-11-01T10-00-00-000Z_parent.jsonl");
		const turn = [message("m1", null, "2026-11-01T10:00:01.000Z", "user", "Build the page"), message("m2", "m1", "2026-11-01T10:00:02.000Z", "assistant", "Done")];
		writeLines(parent, [{ type: "session", version: 3, id: "parent", timestamp: "2026-11-01T10:00:00.000Z", cwd: "/tmp" }, ...turn, message("m3", "m2", "2026-11-01T10:01:00.000Z", "user", "Add a chart")]);
		utimesSync(parent, 1_000, 1_000);
		const fresh = join(project, "2026-11-01T10-03-00-000Z_fresh.jsonl");
		writeLines(fresh, [
			{ type: "session", version: 3, id: "fresh", timestamp: "2026-11-01T10:03:00.000Z", cwd: "/tmp", parentSession: parent },
			message("n1", null, "2026-11-01T10:03:01.000Z", "user", "Something else"),
			message("n2", "n1", "2026-11-01T10:03:02.000Z", "assistant", "Sure"),
		]);
		utimesSync(fresh, 2_000, 2_000);
		await files.scan();
		expect(pastIds(files)).toEqual(["fresh", "parent"]);

		const fork = join(project, "2026-11-01T10-02-00-000Z_fork.jsonl");
		writeLines(fork, [{ type: "session", version: 3, id: "fork", timestamp: "2026-11-01T10:02:00.000Z", cwd: "/tmp", parentSession: parent }, ...turn, message("f3", "m2", "2026-11-01T10:02:01.000Z", "user", "Add a new page")]);
		utimesSync(fork, 3_000, 3_000);
		files.touch(fork);
		expect(await files.refresh()).toBe(true);
		expect(pastIds(files)).toEqual(["fork", "fresh"]);
	});

	test("a thread lists under its reply rather than in place of the session it started from, and alone once that session's file is gone", async () => {
		const { project, files } = setup();
		const parent = join(project, "2026-11-01T10-00-00-000Z_parent.jsonl");
		const turn = [message("m1", null, "2026-11-01T10:00:01.000Z", "user", "Build the page"), message("m2", "m1", "2026-11-01T10:00:02.000Z", "assistant", "Done")];
		writeLines(parent, [{ type: "session", version: 3, id: "parent", timestamp: "2026-11-01T10:00:00.000Z", cwd: "/tmp" }, ...turn]);
		utimesSync(parent, 1_000, 1_000);
		const thread = join(project, "2026-11-01T10-02-00-000Z_thread.jsonl");
		writeLines(thread, [{ type: "session", version: 3, id: "thread", timestamp: "2026-11-01T10:02:00.000Z", cwd: "/tmp", parentSession: parent }, ...turn, message("t3", "m2", "2026-11-01T10:02:01.000Z", "user", "Why?")]);
		utimesSync(thread, 2_000, 2_000);
		await files.scan();
		const listed = () => files.past(() => false, () => false, () => null, id => id === "thread").map(session => session.sessionId);
		expect(listed()).toEqual(["parent"]);

		unlinkSync(parent);
		files.touch(parent);
		expect(await files.refresh()).toBe(true);
		expect(listed()).toEqual(["thread"]);
	});
});
