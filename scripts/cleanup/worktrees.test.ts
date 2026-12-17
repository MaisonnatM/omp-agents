import { afterEach, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discover, removeOrphans } from "./worktrees";

const roots: string[] = [];
afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, stdio: "pipe" });

/** A checkout whose `.git` file points at worktree `name` of a repository whose Git directory never existed. */
function pointing(path: string, gitDir: string, name: string): void {
	mkdirSync(path, { recursive: true });
	writeFileSync(join(path, ".git"), `gitdir: ${join(gitDir, "worktrees", name)}\n`);
	writeFileSync(join(path, "work.txt"), "left behind\n");
}

test("--apply deletes an orphan in a -wt folder and keeps a worktree whose repository exists", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "wt-cleanup-")));
	roots.push(root);
	const repo = join(root, "live");
	mkdirSync(repo);
	git(repo, "init", "--quiet", "-b", "main");
	git(repo, "commit", "--quiet", "--allow-empty", "-m", "first");
	const live = join(root, "live-wt", "topic");
	git(repo, "worktree", "add", "--quiet", "-b", "topic", live);
	const orphan = join(root, "repo-wt", "eng-1");
	const gone = join(root, "evals", "repo", ".git");
	pointing(orphan, gone, "eng-1");
	const unmanaged = join(root, "elsewhere", "eng-2");
	pointing(unmanaged, gone, "eng-2");

	const found = await discover(root);
	expect(found.orphans).toEqual([{ path: orphan, repository: gone }]);
	expect(found.listed.map(item => item.path)).toContain(live);
	expect(found.warnings).toEqual([expect.stringContaining(unmanaged)]);

	expect(await removeOrphans(found.orphans, {})).toBe(0);
	expect(existsSync(orphan)).toBe(false);
	expect(existsSync(join(live, ".git"))).toBe(true);
	expect(existsSync(unmanaged)).toBe(true);
});

test("an orphan a session or process holds stays", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "wt-cleanup-")));
	roots.push(root);
	const orphan = join(root, "repo-wt", "eng-1");
	pointing(orphan, join(root, "gone", ".git"), "eng-1");
	const { orphans } = await discover(root);
	expect(await removeOrphans(orphans, { [orphan]: ["live omp session"] })).toBe(0);
	expect(existsSync(orphan)).toBe(true);
});
