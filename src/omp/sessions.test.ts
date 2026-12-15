import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { packageDir } from "./install";
import { readSessionFile, readSessionHeader, renameSessionFile, sessionFileOf, threadReplies, writeForkFile, writeThreadFile } from "./sessions";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const at = "2026-10-01T12:00:00.000Z";
const model = { api: "anthropic-messages", provider: "anthropic", model: "claude" };
const header = { type: "session", version: 3, id: "s1", timestamp: at, cwd: "/tmp" };
const prompt = { type: "message", id: "u1", parentId: null, timestamp: at, message: { role: "user", content: "run it", timestamp: 1 } };

function sessionFile(entries: object[]): string {
	const dir = mkdtempSync(join(tmpdir(), "omp-agents-omp-"));
	dirs.push(dir);
	const path = join(dir, "session.jsonl");
	writeFileSync(path, entries.map(entry => `${JSON.stringify(entry)}\n`).join(""));
	return path;
}

describe("readSessionFile", () => {
	const reply = { type: "message", id: "a1", parentId: "u1", timestamp: at, message: { role: "assistant", ...model, content: [{ type: "text", text: "ok" }], stopReason: "stop", timestamp: 2 } };

	test("an untitled session reads as its first prompt, unless the dashboard sent that prompt", async () => {
		expect((await readSessionFile(sessionFile([header, prompt, reply])))?.title).toBe("run it");
		const update = { ...prompt, message: { ...prompt.message, content: "[omp-agents] Project update.\n- w1 stopped." } };
		expect((await readSessionFile(sessionFile([header, update, reply])))?.title).toBeNull();
	});

	test("a session dates from its last message, not from a later title written to its file", async () => {
		const path = sessionFile([header, prompt, reply]);
		await renameSessionFile(path, "Billing migration", "/tmp");
		expect((await readSessionFile(path))?.lastMessageAt).toBe(Date.parse(at));
	});

	test("a session with no message yet dates from its file", async () => {
		const path = sessionFile([header]);
		expect((await readSessionFile(path))?.lastMessageAt).toBe(Bun.file(path).lastModified);
	});
});

describe("renameSessionFile", () => {
	test("a saved session reads with the title it was given, again after a second rename", async () => {
		const path = sessionFile([header, prompt]);
		await renameSessionFile(path, "Billing migration", "/tmp");
		expect((await readSessionFile(path))?.title).toBe("Billing migration");
		await renameSessionFile(path, "Billing cutover", "/tmp");
		expect((await readSessionFile(path))?.title).toBe("Billing cutover");
	});

	test("a title of only spaces is refused, and the session keeps its title", async () => {
		const path = sessionFile([header, prompt]);
		await expect(renameSessionFile(path, "   ", "/tmp")).rejects.toThrow("omp kept the old title");
		await expect(renameSessionFile(path, "\u0001 \u0007", "/tmp")).rejects.toThrow("omp kept the old title");
		expect((await readSessionFile(path))?.title).toBe("run it");
	});

	// Skipped: omp 19.6.1 registers the helper's lease with its daemon in the background, and in land's runs it often never
	// reaches the test's own daemon, so the rename passes; it passes locally even under the full suite's load.
	// biome-ignore lint/suspicious/noSkippedTests: flaky only in land's runs with omp 19.6.1, cause not found yet.
	test.skip("a session another omp process holds keeps its title until that process lets it go", async () => {
		const id = `rename-lease-${process.pid}-${Date.now()}`;
		const path = sessionFile([{ ...header, id }, prompt]);
		// omp's own lease, taken by another process as a terminal omp writing the file takes it.
		const script = `
			import { FileSessionStorage } from ${JSON.stringify(join(packageDir, "src", "session", "session-storage.ts"))};
			console.log(new FileSessionStorage().claimSession(${JSON.stringify(id)}, ${JSON.stringify(path)}) ? "held" : "refused");
			for await (const _ of Bun.stdin.stream());
		`;
		// Two processes share a lease only through omp's daemon. Since omp 19.6 a test run never reaches the user's, so the
		// test starts one of its own, which the child finds through the environment; the installed omp's module, hence the dynamic import.
		const daemon = await import(join(packageDir, "src", "daemon", "client.ts"));
		const restore: (() => Promise<void>) | null = daemon.isolateDaemonForSmokeTest ? await daemon.isolateDaemonForSmokeTest() : null;
		try {
			if (restore) await daemon.smokeTestDaemon();
			const holder = Bun.spawn([process.execPath, "--eval", script], { env: { ...process.env }, stdin: "pipe", stdout: "pipe", stderr: "inherit" });
			try {
				const { value } = await holder.stdout.getReader().read();
				expect(new TextDecoder().decode(value)).toBe("held\n");
				await expect(renameSessionFile(path, "Billing migration", "/tmp")).rejects.toThrow("This session is open in another omp window. Rename it there with /rename.");
				expect((await readSessionFile(path))?.title).toBe("run it");
			} finally {
				holder.stdin.end();
				await holder.exited;
			}
			await renameSessionFile(path, "Billing migration", "/tmp");
			expect((await readSessionFile(path))?.title).toBe("Billing migration");
		} finally {
			await restore?.();
		}
	});
});

describe("sessionFileOf", () => {
	const root = resolve("/sessions");
	const at = (path: string): string => resolve(path);

	test("a session file, and the lock sidecars omp writes beside it, name the session file", () => {
		expect(sessionFileOf(at("/sessions/p/a.jsonl"), root)).toBe(at("/sessions/p/a.jsonl"));
		expect(sessionFileOf(at("/sessions/p/.a.jsonl.lock"), root)).toBe(at("/sessions/p/a.jsonl"));
		expect(sessionFileOf(at("/sessions/p/.a.jsonl.lock.os"), root)).toBe(at("/sessions/p/a.jsonl"));
	});

	test("subagent files, other files, and files elsewhere name no session file", () => {
		expect(sessionFileOf(at("/sessions/p/a/sub.jsonl"), root)).toBeNull();
		expect(sessionFileOf(at("/sessions/p/a.jsonl.1.bak"), root)).toBeNull();
		expect(sessionFileOf(at("/sessions/p"), root)).toBeNull();
		expect(sessionFileOf(at("/elsewhere/p/a.jsonl"), root)).toBeNull();
	});
});

describe("writeThreadFile", () => {
	const message = (id: string, parentId: string, role: "user" | "assistant", text: string, timestamp: number) => ({
		type: "message",
		id,
		parentId,
		timestamp: at,
		message: role === "user" ? { role, content: text, timestamp } : { role, ...model, content: [{ type: "text", text }], stopReason: "stop", timestamp },
	});
	const reply = message("a1", "u1", "assistant", "first answer", 2);
	const later = [message("u2", "a1", "user", "and then?", 3), message("a2", "u2", "assistant", "second answer", 4)];
	const label = { type: "label", id: "l1", parentId: "a1", timestamp: at, targetId: "a1", label: "keep" };

	test("a thread holds the history through its reply, its last message, is titled as a branch of it, and names the file it copied without changing it", async () => {
		const parent = sessionFile([header, prompt, reply, label, ...later]);
		const before = readFileSync(parent, "utf8");
		const thread = await writeThreadFile(parent, "a1", new Date(at));
		expect(thread.parentSessionId).toBe("s1");
		expect(thread.path.endsWith(`2026-10-01T12-00-00-000Z_${thread.sessionId}.jsonl`)).toBe(true);
		expect(await readSessionHeader(thread.path)).toEqual({ id: thread.sessionId, cwd: "/tmp", parentSession: parent });
		const entries = readFileSync(thread.path, "utf8").trim().split("\n").map(line => JSON.parse(line) as { type: string; id?: string });
		expect(entries.filter(entry => entry.type === "session" || entry.type === "message").map(entry => entry.id)).toEqual([thread.sessionId, "u1", "a1"]);
		expect(readFileSync(parent, "utf8")).toBe(before);
		expect(await threadReplies(thread.path, "a1")).toBe(0);
		expect((await readSessionFile(thread.path))?.title).toBe("Branch · run it");
	});

	test("a reply the file does not hold yet starts no thread", async () => {
		await expect(writeThreadFile(sessionFile([header, prompt]), "a1")).rejects.toThrow("not in the session's file yet");
	});

	test("a thread's replies are the prompts sent in it after its reply", async () => {
		const thread = await writeThreadFile(sessionFile([header, prompt, reply]), "a1");
		writeFileSync(thread.path, `${later.map(entry => JSON.stringify(entry)).join("\n")}\n`, { flag: "a" });
		expect(await threadReplies(thread.path, "a1")).toBe(1);
	});
});

describe("writeForkFile", () => {
	const reply = { type: "message", id: "a1", parentId: "u1", timestamp: at, message: { role: "assistant", ...model, content: [{ type: "text", text: "ok" }], stopReason: "stop", timestamp: 2 } };
	const image = { type: "custom_message", id: "i1", parentId: "a1", timestamp: at, customType: "image-attachment", content: "[image]", display: false, attribution: "user" };
	const second = { type: "message", id: "u2", parentId: "i1", timestamp: at, message: { role: "user", content: [{ type: "text", text: "and " }, { type: "text", text: "then?" }], timestamp: 3 } };
	const titled = { ...header, title: "Weekly check", titleSource: "user", providerPromptCacheKey: "root-1" };
	const ids = (path: string): string[] => readFileSync(path, "utf8").trim().split("\n").map(line => JSON.parse(line).id);

	test("a fork holds the history before its prompt and the notes sent with it, names the file it copied, and leaves that file as it was", async () => {
		const source = sessionFile([titled, prompt, reply, image, second]);
		const before = readFileSync(source, "utf8");
		const fork = await writeForkFile(source, "u2", new Date(at));
		const [forkHeader] = readFileSync(fork.path, "utf8").split("\n").map(line => line && JSON.parse(line));
		expect(forkHeader).toMatchObject({ cwd: "/tmp", title: "Weekly check", parentSession: source, branchOf: "s1", forkTrigger: "rewind", forkedAt: "a1", providerPromptCacheKey: "root-1" });
		expect(ids(fork.path).slice(1)).toEqual(["u1", "a1"]);
		expect(fork.prompt).toBe("and then?");
		expect(readFileSync(source, "utf8")).toBe(before);
	});

	test("a fork at the first prompt holds no history", async () => {
		const fork = await writeForkFile(sessionFile([header, prompt, reply]), "u1");
		expect(ids(fork.path)).toHaveLength(1);
		expect(fork.prompt).toBe("run it");
	});

	test("a reply is no prompt to fork at", async () => {
		await expect(writeForkFile(sessionFile([header, prompt, reply]), "a1")).rejects.toThrow("not in the session's file");
	});
});
