import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CachedCheckouts, checkoutDir, defaultBranchOf, gitCheckout, headHistory, restoreWorktree, runCheckoutHook, worktreeAt } from "./git";
import { runChecked } from "./proc";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("runCheckoutHook", () => {
	test("adds a worktree without its checkout hook, which runs later on its own", async () => {
		const { parent, main } = await repo();
		const hooks = join(parent, "hooks");
		mkdirSync(hooks);
		writeFileSync(join(hooks, "post-checkout"), "#!/bin/sh\necho \"$1 $3\" > ran\n");
		chmodSync(join(hooks, "post-checkout"), 0o755);
		await git(main, "config", "core.hooksPath", hooks);
		let added = null as string | null;
		const dir = await checkoutDir(main, { kind: "existing", name: "old" }, at => {
			added = at;
		});
		expect(added).toBe(dir);
		expect(existsSync(join(dir, "ran"))).toBe(false);
		let started = false;
		const ran = await runCheckoutHook(dir, () => {
			started = true;
		});
		expect(started).toBe(true);
		expect(ran?.code).toBe(0);
		expect(existsSync(join(dir, "ran"))).toBe(true);
	});

	test("answers null for a repository without a checkout hook", async () => {
		const { main } = await repo();
		expect(await runCheckoutHook(main)).toBeNull();
	});
});

const IDENTITY = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const git = (cwd: string, ...args: string[]): Promise<string> => runChecked(["git", ...args], { cwd, env: IDENTITY });
const LATER = { ...IDENTITY, GIT_COMMITTER_DATE: "2030-01-01T00:00:00" };

/** A repository on `main` with branches `old` and `wip`, `wip` checked out in its own worktree, all in a fresh directory. */
async function repo(): Promise<{ parent: string; main: string }> {
	const parent = realpathSync(mkdtempSync(join(tmpdir(), "omp-agents-git-")));
	dirs.push(parent);
	const main = join(parent, "app");
	mkdirSync(main);
	await git(main, "init", "-q", "-b", "main");
	await git(main, "commit", "-q", "--allow-empty", "-m", "one");
	await git(main, "branch", "old");
	await runChecked(["git", "commit", "-q", "--allow-empty", "-m", "two"], { cwd: main, env: LATER });
	await git(main, "worktree", "add", "-q", "-b", "wip", join(parent, "app-wip"));
	return { parent, main };
}

test("a test's git ignores the developer's own git config, so a commit neither signs through their gpg-agent nor takes their name", () => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "omp-agents-git-")));
	dirs.push(dir);
	const sync = (...args: string[]): string => {
		const result = Bun.spawnSync(["git", ...args], { cwd: dir });
		expect(result.stderr.toString()).toBe("");
		return result.stdout.toString();
	};
	sync("init", "-q", "-b", "main");
	sync("commit", "-q", "--allow-empty", "-m", "one");
	expect(sync("log", "-1", "--format=%G?|%an")).toBe("N|omp-agents tests\n");
	expect(sync("config", "--list", "--show-scope")).not.toMatch(/^(global|system)\t/m);
});

describe("worktreeAt", () => {
	test("tells a linked worktree from the main checkout, with the branch each has checked out, none while HEAD is detached", async () => {
		const { parent, main } = await repo();
		mkdirSync(join(main, "src"));
		const common = join(main, ".git");
		expect(await worktreeAt(join(main, "src"))).toEqual({ top: main, common, gitDir: common, linked: false, branch: "main" });
		expect(await worktreeAt(join(parent, "app-wip"))).toEqual({ top: join(parent, "app-wip"), common, gitDir: join(common, "worktrees", "app-wip"), linked: true, branch: "wip" });
		await git(main, "update-ref", "refs/tags/wip", "HEAD");
		expect((await worktreeAt(join(parent, "app-wip")))?.branch).toBe("wip");
		await git(main, "switch", "-q", "--detach", "old");
		expect((await worktreeAt(main))?.branch).toBeNull();
	});
});

describe("CachedCheckouts", () => {
	test("answers as git does through switches, a detach, and origin/HEAD moving, and keeps its answers while none of that happens", async () => {
		const { parent, main } = await repo();
		const wip = join(parent, "app-wip");
		const cached = new CachedCheckouts();
		const read = (dir: string) => Promise.all([cached.worktreeAt(dir), cached.headHistory(dir), cached.defaultBranchOf(dir)]);
		const truth = (dir: string) => Promise.all([worktreeAt(dir), headHistory(dir), defaultBranchOf(dir)]);
		const agree = async () => {
			for (const dir of [main, wip]) expect(await read(dir)).toEqual(await truth(dir));
		};

		await agree();
		const kept = await read(main);
		const again = await read(main);
		kept.forEach((answer, i) => expect(again[i]).toBe(answer));

		await git(main, "switch", "-q", "old");
		await agree();
		await git(wip, "switch", "-q", "-c", "next");
		await agree();
		await git(main, "switch", "-q", "--detach", "main");
		await agree();
		await git(main, "update-ref", "refs/remotes/origin/main", "main");
		await git(main, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
		await agree();
		await git(main, "update-ref", "refs/remotes/origin/old", "old");
		await git(main, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/old");
		await agree();
		expect(await cached.defaultBranchOf(wip)).toBe("old");
	});
});

describe("gitCheckout", () => {
	test("lists the checked-out branch first and where each branch is checked out", async () => {
		const { parent, main } = await repo();
		mkdirSync(join(main, "src"));
		expect(await gitCheckout(join(main, "src"))).toEqual({
			branch: "main",
			branches: [
				{ name: "main", worktree: main },
				{ name: "wip", worktree: join(parent, "app-wip") },
				{ name: "old", worktree: null },
			],
			mainWorktree: main,
		});
	});

	test("is null outside a checkout", async () => {
		const dir = realpathSync(mkdtempSync(join(tmpdir(), "omp-agents-git-")));
		dirs.push(dir);
		expect(await gitCheckout(dir)).toBeNull();
	});
});

describe("checkoutDir", () => {
	test("keeps the directory for the branch it has checked out, and uses the worktree that has another", async () => {
		const { parent, main } = await repo();
		mkdirSync(join(main, "src"));
		expect(await checkoutDir(join(main, "src"), { kind: "existing", name: "main" })).toBe(join(main, "src"));
		expect(await checkoutDir(main, { kind: "existing", name: "wip" })).toBe(join(parent, "app-wip"));
	});

	test("adds a worktree beside the main one for a branch none has checked out", async () => {
		const { parent } = await repo();
		const dir = await checkoutDir(join(parent, "app-wip"), { kind: "existing", name: "old" });
		expect(dir).toBe(join(parent, "app-old"));
		expect((await git(dir, "branch", "--show-current")).trim()).toBe("old");
	});

	test("creates a new branch from its base in its own worktree, named after the branch", async () => {
		const { parent, main } = await repo();
		const dir = await checkoutDir(main, { kind: "new", name: "fix/login", base: "old" });
		expect(dir).toBe(join(parent, "app-fix-login"));
		expect((await git(dir, "branch", "--show-current")).trim()).toBe("fix/login");
		expect(await git(dir, "rev-parse", "HEAD")).toBe(await git(main, "rev-parse", "old"));
	});

	test("starts a new branch from the main worktree's branch when origin was added rather than cloned, so it has no origin/HEAD", async () => {
		const { parent, main } = await repo();
		const origin = join(parent, "origin.git");
		await git(parent, "init", "-q", "--bare", "-b", "main", origin);
		await git(main, "remote", "add", "origin", origin);
		await git(main, "push", "-q", "origin", "main");
		const dir = join(parent, "app-board-1");
		await restoreWorktree(main, dir, "board/1");
		expect((await git(dir, "branch", "--show-current")).trim()).toBe("board/1");
		expect(await git(dir, "rev-parse", "HEAD")).toBe(await git(main, "rev-parse", "main"));
	});

	test("refuses an unknown branch, a taken name, and a name git rejects, adding no worktree", async () => {
		const { main } = await repo();
		await expect(checkoutDir(main, { kind: "existing", name: "nope" })).rejects.toThrow("No local branch is named nope.");
		await expect(checkoutDir(main, { kind: "new", name: "x", base: "nope" })).rejects.toThrow("No local branch is named nope.");
		await expect(checkoutDir(main, { kind: "new", name: "old", base: "main" })).rejects.toThrow("A branch named old already exists.");
		await expect(checkoutDir(main, { kind: "new", name: "bad..name", base: "main" })).rejects.toThrow();
		expect((await gitCheckout(main))?.branches.map(branch => branch.name)).toEqual(["main", "wip", "old"]);
	});

	test("from a worktree nested in the main one, the main branch runs in the main worktree", async () => {
		const { main } = await repo();
		const nested = join(main, ".worktrees", "feat");
		await git(main, "worktree", "add", "-q", "-b", "feat", nested);
		expect(await checkoutDir(nested, { kind: "existing", name: "main" })).toBe(main);
		expect(await checkoutDir(nested, { kind: "existing", name: "feat" })).toBe(nested);
	});

	test("refuses a worktree path that is taken, leaving no branch behind", async () => {
		const { parent, main } = await repo();
		mkdirSync(join(parent, "app-fix-login"));
		await expect(checkoutDir(main, { kind: "new", name: "fix/login", base: "main" })).rejects.toThrow(`${join(parent, "app-fix-login")} already exists.`);
		expect((await gitCheckout(main))?.branches.map(branch => branch.name)).toEqual(["main", "wip", "old"]);
	});

	test("a work branch reuses the local branch, else tracks origin's, else starts from origin's default branch without tracking it", async () => {
		const { parent, main } = await repo();
		const origin = join(parent, "origin.git");
		await git(parent, "clone", "-q", "--bare", main, origin);
		await git(origin, "branch", "pr-head", "old");
		await git(main, "remote", "add", "origin", origin);
		await git(main, "fetch", "-q", "origin");
		await git(main, "remote", "set-head", "origin", "main");

		expect(await checkoutDir(main, { kind: "work", name: "wip" })).toBe(join(parent, "app-wip"));

		const pr = await checkoutDir(main, { kind: "work", name: "pr-head" });
		expect(pr).toBe(join(parent, "app-pr-head"));
		expect(await git(pr, "rev-parse", "HEAD")).toBe(await git(main, "rev-parse", "old"));
		expect((await git(pr, "rev-parse", "--abbrev-ref", "@{upstream}")).trim()).toBe("origin/pr-head");

		const fresh = await checkoutDir(main, { kind: "work", name: "fix-login" });
		expect(await git(fresh, "rev-parse", "HEAD")).toBe(await git(main, "rev-parse", "main"));
		await expect(git(fresh, "rev-parse", "--abbrev-ref", "@{upstream}")).rejects.toThrow();
	});

	test("a work branch that origin may have fails when origin cannot be reached, creating no branch", async () => {
		const { parent, main } = await repo();
		await git(main, "remote", "add", "origin", join(parent, "missing.git"));
		await expect(checkoutDir(main, { kind: "work", name: "pr-head" })).rejects.toThrow("Cannot reach origin");
		expect((await gitCheckout(main))?.branches.map(branch => branch.name)).toEqual(["main", "wip", "old"]);
	});
});
