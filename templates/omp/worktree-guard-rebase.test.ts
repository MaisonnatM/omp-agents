import { afterAll, describe, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Handler = (event: object, ctx: object) => unknown;
// Imported by path, not statically: a static import pulls the extension into `tsc`, where its `@oh-my-pi/pi-coding-agent` import does not resolve.
const worktreeGuard: (pi: object) => void = (await import(join(import.meta.dir, "agent/extensions/worktree-guard.ts"))).default;

const root = realpathSync(mkdtempSync(join(tmpdir(), "guard-rebase-")));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const env = {
	...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_EDITOR: "true",
	GIT_AUTHOR_NAME: "test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "test", GIT_COMMITTER_EMAIL: "test@example.com",
};
let repos = 0;

/** A checkout on `feat`, whose rebase onto `main` stops on a conflict, and a session that starts, ends, and overlaps calls there. */
function session() {
	const dir = join(root, `repo-${++repos}`);
	mkdirSync(dir);
	const git = (...args: string[]) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: "pipe", env }).trim();
	const commit = (text: string) => {
		writeFileSync(join(dir, "file.txt"), text);
		git("add", "file.txt");
		git("commit", "-q", "-m", text);
	};
	git("init", "-q", "-b", "main");
	commit("start");
	git("branch", "other");
	git("switch", "-q", "-c", "feat");
	commit("feat");
	git("switch", "-q", "main");
	commit("main");
	git("switch", "-q", "feat");
	const hooks: Record<string, Handler> = {};
	worktreeGuard({ on: (name: string, handler: Handler) => { hooks[name] = handler; } });
	const running = new Set<string>();
	const ctx = { cwd: dir, hasUI: false, sessionManager: { getSessionId: () => "session" }, agent: { kind: "main" }, getAsyncJobSnapshot: () => ({ running: [...running].map(id => ({ id })), recent: [] }) };
	const call = async (id: string, toolName: string, input: object) => ((await hooks.tool_call!({ toolCallId: `${dir}-${id}`, toolName, input }, ctx)) as { reason?: string } | undefined)?.reason;
	return {
		git,
		/** The guard's reason against an edit of the checkout's file, or `undefined`. */
		edit: () => call("edit", "write", { path: join(dir, "file.txt") }),
		start: (id: string, command = "sh work.sh") => call(id, "bash", { command }),
		end: (id: string, job?: string) => {
			if (job) running.add(job);
			return hooks.tool_result!({ toolCallId: `${dir}-${id}`, toolName: "bash", isError: false, details: job ? { async: { state: "running", jobId: job } } : undefined }, ctx);
		},
		finish: (job: string) => running.delete(job),
		/** Starts a rebase that stops mid-way, with HEAD detached. */
		stopMidway: (...branch: string[]) => {
			spawnSync("git", ["-C", dir, "rebase", "main", ...branch], { stdio: "ignore", env });
			expect(git("branch", "--show-current")).toBe("");
		},
		complete: () => {
			writeFileSync(join(dir, "file.txt"), "both");
			git("add", "file.txt");
			git("rebase", "--continue");
		},
	};
}

test("a relative read of an ignored file passes only while the worktree has no copy of it", async () => {
	const dir = join(root, "ignored");
	const worktree = `${dir}-mine`;
	mkdirSync(join(dir, "sub"), { recursive: true });
	for (const args of [["init", "-q", "-b", "main"], ["commit", "-q", "--allow-empty", "-m", "start"], ["worktree", "add", "-q", "-b", "mine", worktree]]) execFileSync("git", ["-C", dir, ...args], { stdio: "pipe", env });
	writeFileSync(join(dir, ".git/info/exclude"), "*.png\n");
	mkdirSync(join(worktree, "sub"));
	for (const file of [join(dir, "sub/only-main.png"), join(dir, "sub/both.png"), join(worktree, "sub/both.png")]) writeFileSync(file, "");
	const hooks: Record<string, Handler> = {};
	worktreeGuard({ on: (name: string, handler: Handler) => { hooks[name] = handler; } });
	const refused = async (toolName: string, path: string, cwd = dir) => {
		const ctx = { cwd, hasUI: false, sessionManager: { getSessionId: () => "ignored" }, agent: { kind: "main" }, getAsyncJobSnapshot: () => ({ running: [], recent: [] }) };
		return ((await hooks.tool_call!({ toolCallId: "ignored", toolName, input: { path } }, ctx)) as { reason?: string } | undefined)?.reason?.includes(`works in the worktree ${worktree}`) ?? null;
	};
	expect(await refused("write", join(worktree, "file.txt"))).toBeNull();
	expect(await refused("read", "sub/only-main.png")).toBeNull();
	expect(await refused("read", "only-main.png:1-5", join(dir, "sub"))).toBeNull();
	expect(await refused("read", "sub/both.png")).toBe(true);
	expect(await refused("read", "both.png", join(dir, "sub"))).toBe(true);
	expect(await refused("write", "sub/only-main.png")).toBe(true);
});

describe("a session's own rebase", () => {
	test("passes when a quick command ended in the middle of it", async () => {
		const s = session();
		expect(await s.edit()).toBeUndefined();
		await s.start("rebase");
		await s.start("quick", "true");
		s.stopMidway();
		await s.end("quick");
		s.complete();
		await s.end("rebase");
		expect(await s.edit()).toBeUndefined();
	});

	test("passes when its call went to the background after a quick command ended, wherever the rebase left HEAD", async () => {
		const s = session();
		await s.edit();
		s.git("switch", "-q", "main");
		s.git("branch", "-q", "stay");
		s.git("switch", "-q", "feat");
		await s.start("rebase");
		await s.start("quick", "true");
		s.stopMidway();
		await s.end("quick");
		await s.end("rebase", "bg_1");
		s.complete();
		s.git("switch", "-q", "other");
		s.finish("bg_1");
		expect(await s.edit()).toBeUndefined();
		s.git("switch", "-q", "stay");
		expect(await s.edit()).toContain("another process switched it");
	});

	test("passes when an edit came in the middle of it", async () => {
		const s = session();
		await s.edit();
		await s.start("rebase");
		s.stopMidway();
		expect(await s.edit()).toBeUndefined();
		s.complete();
		await s.end("rebase");
		expect(await s.edit()).toBeUndefined();
	});

	test("passes when a script of a later call finishes it, from a detached HEAD", async () => {
		const s = session();
		s.git("switch", "-q", "--detach");
		await s.edit();
		await s.start("rebase");
		s.stopMidway();
		await s.end("rebase");
		expect(await s.edit()).toBeUndefined();
		await s.start("continue");
		s.complete();
		await s.end("continue");
		expect(await s.edit()).toBeUndefined();
	});

	test("passes when its checkout is first edited in the middle of it", async () => {
		const s = session();
		s.stopMidway();
		expect(await s.edit()).toBeUndefined();
		s.complete();
		expect(await s.edit()).toBeUndefined();
		s.git("switch", "-q", "other");
		expect(await s.edit()).toContain("another process switched it");
	});
});

test("a call that switched twice records where it ended, though a quick command ended between", async () => {
	const s = session();
	await s.edit();
	await s.start("switches");
	await s.start("quick", "true");
	s.git("switch", "-q", "--detach");
	await s.end("quick");
	s.git("switch", "-q", "other");
	await s.end("switches");
	expect(await s.edit()).toBeUndefined();
});

test("another process's switch while no command runs is still refused, after a rebase and a quick command", async () => {
	const s = session();
	await s.edit();
	await s.start("rebase");
	await s.start("quick", "true");
	s.stopMidway();
	await s.end("quick");
	s.complete();
	await s.end("rebase");
	expect(await s.edit()).toBeUndefined();
	s.git("switch", "-q", "other");
	expect(await s.edit()).toContain("another process switched it");
	await s.start("later", "true");
	await s.end("later");
	expect(await s.edit()).toContain("another process switched it");
});
