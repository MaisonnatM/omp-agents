import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { copyRepos } from "../../src/test-repos";

const RESTACK = join(import.meta.dir, "agent", "scripts", "restack.py");
// Windows' python.org installers ship no `python3`, and the `python3.exe` Windows puts on the path only offers the
// Microsoft Store, as lander.ts's PYTHON says.
const PYTHON = process.platform === "win32" ? "python" : "python3";
const dirs: string[] = [];

afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

function commit(cwd: string, file: string, text: string, subject: string) {
	writeFileSync(join(cwd, file), text);
	git(cwd, "add", file);
	git(cwd, "commit", "-qm", subject);
}

/** The repositories {@link stack} copies for each test, built once. */
let template = "";
beforeAll(() => {
	template = mkdtempSync(join(tmpdir(), "omp-restack-"));
	build(template);
});
afterAll(() => rmSync(template, { recursive: true, force: true }));

/** A remote and two clones: `mine` holds the stacked branch `pr` on `base`, and `theirs` moves the base. */
function stack() {
	const root = mkdtempSync(join(tmpdir(), "omp-restack-"));
	dirs.push(root);
	copyRepos(template, root);
	return { mine: join(root, "mine"), theirs: join(root, "theirs") };
}

function build(root: string) {
	const remote = join(root, "remote.git");
	git(root, "init", "-q", "--bare", "-b", "main", remote);
	const [mine, theirs] = [join(root, "mine"), join(root, "theirs")];
	for (const clone of [mine, theirs]) {
		git(root, "clone", "-q", remote, clone);
		git(clone, "config", "user.email", "t@t");
		git(clone, "config", "user.name", "t");
	}
	commit(mine, "main.txt", "1\n", "main one");
	git(mine, "push", "-q", "origin", "main");
	git(mine, "switch", "-qc", "base");
	commit(mine, "base.txt", "base\n", "base one");
	commit(mine, "base2.txt", "base2\n", "base two");
	git(mine, "push", "-q", "origin", "base");
	git(mine, "switch", "-qc", "pr");
	commit(mine, "pr.txt", "pr\n", "pr one");
	commit(mine, "pr2.txt", "pr2\n", "pr two");
	git(mine, "remote", "set-head", "origin", "main");
	git(theirs, "fetch", "-q");
	git(theirs, "switch", "-q", "main");
	commit(theirs, "main2.txt", "2\n", "main two");
	git(theirs, "push", "-q", "origin", "main");
}

const restack = (cwd: string, ...args: string[]) => spawnSync(PYTHON, [RESTACK, ...args], { cwd, encoding: "utf8" });
const subjects = (cwd: string, range: string) => git(cwd, "log", "--format=%s", range).split("\n");

test("a base rebased onto main and force-pushed takes only the PR's own commits", () => {
	const { mine, theirs } = stack();
	git(theirs, "switch", "-q", "base");
	git(theirs, "rebase", "-q", "main");
	git(theirs, "push", "-qf", "origin", "base");
	git(mine, "fetch", "-q");
	const result = restack(mine, "base");
	expect(result.status, result.stderr).toBe(0);
	expect(subjects(mine, "origin/base..HEAD")).toEqual(["pr two", "pr one"]);
	expect(git(mine, "merge-base", "--is-ancestor", "origin/base", "HEAD")).toBe("");
});

test("a base squash-landed on main and deleted puts the PR's own commits on main", () => {
	const { mine, theirs } = stack();
	git(theirs, "merge", "-q", "--squash", "origin/base");
	git(theirs, "commit", "-qm", "Base (#1)");
	git(theirs, "push", "-q", "origin", "main", ":base");
	const result = restack(mine, "base");
	expect(result.status, result.stderr).toBe(0);
	expect(subjects(mine, "origin/main..HEAD")).toEqual(["pr two", "pr one"]);
	expect(git(mine, "log", "-1", "--format=%s", "origin/main")).toBe("Base (#1)");
});

test("without a reflog, the base commits the branch repeats by subject mark the old tip", () => {
	const { mine, theirs } = stack();
	git(theirs, "switch", "-q", "base");
	git(theirs, "rebase", "-q", "main");
	git(theirs, "push", "-qf", "origin", "base");
	git(mine, "fetch", "-q");
	git(mine, "reflog", "expire", "--expire=all", "--all");
	git(mine, "branch", "-D", "base");
	const result = restack(mine, "base");
	expect(result.status, result.stderr).toBe(0);
	expect(subjects(mine, "origin/base..HEAD")).toEqual(["pr two", "pr one"]);
});

test("a branch already on its base and a dry run change nothing", () => {
	const { mine, theirs } = stack();
	expect(restack(mine, "base").stdout).toContain("nothing to restack");
	git(theirs, "switch", "-q", "base");
	git(theirs, "rebase", "-q", "main");
	git(theirs, "push", "-qf", "origin", "base");
	const head = git(mine, "rev-parse", "HEAD");
	const result = restack(mine, "base", "--dry-run");
	expect(result.stdout).toContain("2 own commit(s)");
	expect(git(mine, "rev-parse", "HEAD")).toBe(head);
});
