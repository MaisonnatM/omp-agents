import { afterEach, expect, test } from "bun:test";
import { lstatSync, mkdirSync, mkdtempSync, readlinkSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";

const script = join(import.meta.dir, "worktree-deps.py");
const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function mainCheckout(): Promise<string> {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "omp-wt-deps-")));
	dirs.push(root);
	const repo = join(root, "repo");
	await $`git init -q -b main ${repo}`.quiet();
	writeFileSync(join(repo, "README"), "x");
	await $`git -C ${repo} add -A`.quiet();
	await $`git -C ${repo} -c user.name=t -c user.email=t@t commit -q -m init`.quiet();
	return repo;
}

/** Whether `python3` runs here: Windows may hold only the Microsoft Store's stand-in, which exits 49. */
const hasPython = (() => {
	try {
		return Bun.spawnSync(["python3", "--version"], { stdout: "ignore", stderr: "ignore" }).exitCode === 0;
	} catch {
		return false;
	}
})();

test.skipIf(!hasPython)("add links the main checkout's untracked .omp/rules into the new worktree and keeps it out of git status", async () => {
	const repo = await mainCheckout();
	mkdirSync(join(repo, ".omp", "rules"), { recursive: true });
	writeFileSync(join(repo, ".omp", "rules", "front-layout.md"), "rule");
	const wt = join(repo, "..", "wt");
	await $`python3 ${script} add ${repo} topic ${wt} main`.quiet();
	const target = join(wt, ".omp", "rules");
	expect(lstatSync(target).isSymbolicLink()).toBe(true);
	expect(readlinkSync(target)).toBe(join(repo, ".omp", "rules"));
	expect((await $`git -C ${wt} status --porcelain`.text()).trim()).toBe("");
});

test.skipIf(!hasPython)("add links the main checkout's design guide when an ignore rule names only the folder, and git status stays clean", async () => {
	const repo = await mainCheckout();
	mkdirSync(join(repo, ".omp", "design"), { recursive: true });
	writeFileSync(join(repo, ".omp", "design", "guide.md"), "guide");
	const wt = join(repo, "..", "wt");
	await $`python3 ${script} add ${repo} topic ${wt} main`.quiet();
	const target = join(wt, ".omp", "design");
	expect(lstatSync(target).isSymbolicLink()).toBe(true);
	expect(readlinkSync(target)).toBe(join(repo, ".omp", "design"));
	expect((await $`git -C ${wt} status --porcelain`.text()).trim()).toBe("");
});

test.skipIf(!hasPython)("add links nothing when the main checkout has no .omp/rules", async () => {
	const repo = await mainCheckout();
	const wt = join(repo, "..", "wt");
	await $`python3 ${script} add ${repo} topic ${wt} main`.quiet();
	expect(() => lstatSync(join(wt, ".omp", "rules"))).toThrow();
});
