import { afterAll, afterEach, beforeAll, describe, expect, mock, setDefaultTimeout, spyOn, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as github from "./github";
import * as proc from "./proc";
import { rebasePullRequest } from "./pull-request-rebase";
import type { OnRebaseStep, RebaseStep } from "./shared/github";

// A git call here took 300 to 450 ms under full-suite load on a busy machine, and the longest test makes about 28 of them.
setDefaultTimeout(30_000);

const realRunChecked = proc.runChecked;
const realRun = proc.run;
const dirs: string[] = [];
afterEach(() => {
	mock.restore();
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const git = async (cwd: string, ...args: string[]): Promise<string> => (await realRunChecked(["git", ...args], { cwd })).trim();

const commit = async (dir: string, file: string, text: string, subject: string) => {
	writeFileSync(join(dir, file), text);
	await git(dir, "add", file);
	await git(dir, "commit", "-q", "-m", subject);
};

/**
 * `acme/app` checked out in `app` on `main`, its `origin` a bare repository beside it. Pull request 7 merges `feature`,
 * one commit on `one` that adds `feature.txt`, into `main`, which has `two` since; `app` has `feature` as `origin` does,
 * checked out nowhere. Pushes run the hooks in `hooks`, which holds none. Built once here, then copied for each test.
 */
let template: { dir: string; before: string };
beforeAll(async () => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "omp-agents-pr-rebase-template-")));
	const origin = join(dir, "origin.git");
	const main = join(dir, "app");
	const hooks = join(dir, "hooks");
	mkdirSync(main);
	mkdirSync(hooks);
	await git(dir, "init", "-q", "--bare", "-b", "main", origin);
	await git(main, "init", "-q", "-b", "main");
	for (const [key, value] of [["user.name", "t"], ["user.email", "t@t"], ["commit.gpgSign", "false"], ["core.hooksPath", hooks]]) await git(main, "config", key!, value!);
	await commit(main, "README.md", "app\n", "one");
	await git(main, "remote", "add", "origin", origin);
	await git(main, "switch", "-q", "-c", "feature");
	await commit(main, "feature.txt", "feature\n", "the change");
	await git(main, "push", "-q", "origin", "main", "feature");
	await git(main, "switch", "-q", "main");
	await commit(main, "main.txt", "main\n", "two");
	await git(main, "push", "-q", "origin", "main");
	template = { dir, before: await git(main, "rev-parse", "feature") };
});
afterAll(() => rmSync(template.dir, { recursive: true, force: true }));

/** `path` as git writes it in a config file, where a backslash is escaped. */
const inConfig = (path: string): string => path.replaceAll("\\", "\\\\");

/** A copy of the template repositories, with pull request lookups answered from `prs`. */
function setup() {
	const parent = realpathSync(mkdtempSync(join(tmpdir(), "omp-agents-pr-rebase-")));
	dirs.push(parent);
	cpSync(template.dir, parent, { recursive: true });
	const config = join(parent, "app", ".git", "config");
	writeFileSync(config, readFileSync(config, "utf8").replaceAll(inConfig(template.dir), inConfig(parent)));
	const origin = join(parent, "origin.git");
	const main = join(parent, "app");
	const hooks = join(parent, "hooks");

	/** Each pull request's head and base branch, by number. */
	const prs = new Map<number, [head: string, base: string]>([[7, ["feature", "main"]]]);
	/** The bases each pull request had before its current one, by number, as GitHub's timeline lists them. */
	const previousBases = new Map<number, string[]>();
	/** What GitHub knows a branch pointed at, by name: the head of the pull request it heads, then its heads before each force-push. */
	const tips = new Map<string, string[]>();
	spyOn(github, "repoOf").mockResolvedValue({ owner: "acme", repo: "app" });
	spyOn(proc, "runJson").mockImplementation(async argv => {
		if (argv[2] === "graphql") {
			const vars = Object.fromEntries(argv.flatMap((arg, i) => (argv[i - 1] === "-f" || argv[i - 1] === "-F" ? [[arg.slice(0, arg.indexOf("=")), arg.slice(arg.indexOf("=") + 1)]] : [])));
			if (vars.number) {
				const number = Number(vars.number);
				return { data: { repository: { pullRequest: { baseRefName: prs.get(number)![1], timelineItems: { nodes: (previousBases.get(number) ?? []).map(previousRefName => ({ previousRefName })) } } } } };
			}
			const heads = Object.entries(vars).filter(([name]) => /^h\d+$/.test(name));
			return {
				data: {
					repository: Object.fromEntries(
						heads.map(([name, branch]) => {
							const [head, ...pushed] = tips.get(branch) ?? [];
							return [`b${name.slice(1)}`, { nodes: head ? [{ headRefOid: head, timelineItems: { nodes: pushed.map(oid => ({ beforeCommit: { oid } })) } }] : [] }];
						}),
					),
				},
			};
		}
		const [head, base] = prs.get(Number(argv.at(-1)!.split("/").at(-1)))!;
		return { title: "Add the change", head: { ref: head, sha: "unused", repo: { full_name: "acme/app" } }, base: { ref: base, repo: { full_name: "acme/app" } } };
	});
	/** The steps the rebases reported, in order, unless a call takes its own `onStep`. */
	const steps: RebaseStep[] = [];
	const rebase = (number = 7, onStep: OnRebaseStep = step => void steps.push(step)) => rebasePullRequest({ owner: "acme", repo: "app", number, cwd: main }, onStep);
	const subjects = (dir: string, ref: string) => git(dir, "log", "--format=%s", ref);
	/** A linked worktree `review` on `feature`. */
	const review = async () => {
		const path = join(parent, "review");
		await git(main, "worktree", "add", "-q", path, "feature");
		return path;
	};
	return { parent, origin, main, hooks, before: template.before, prs, previousBases, tips, steps, rebase, subjects, review };
}

test("answers current when the branch already has its base, and pushes nothing", async () => {
	const { origin, main, steps, rebase } = setup();
	await git(main, "switch", "-q", "feature");
	await git(main, "merge", "-q", "--no-edit", "main");
	await git(main, "push", "-q", "origin", "feature");
	const merged = await git(main, "rev-parse", "HEAD");
	expect(await rebase()).toEqual({ kind: "current", branch: "feature", onto: "main" });
	expect(await git(origin, "rev-parse", "feature")).toBe(merged);
	expect(steps).toEqual(["fetching"]);
});

describe("a branch behind its base", () => {
	test("rebases it onto origin's base, pushes it, and moves the local branch, without leaving a worktree", async () => {
		const { origin, main, before, steps, rebase, subjects } = setup();
		expect(await rebase()).toEqual({ kind: "rebased", branch: "feature", onto: "main" });
		expect(steps).toEqual(["fetching", "rebasing", "pushing"]);
		expect(await subjects(origin, "feature")).toBe("the change\ntwo\none");
		const pushed = await git(origin, "rev-parse", "feature");
		expect(pushed).not.toBe(before);
		expect(await git(main, "rev-parse", "feature")).toBe(pushed);
		expect(await git(main, "worktree", "list", "--porcelain")).toBe(`worktree ${main.replaceAll("\\", "/")}\nHEAD ${await git(main, "rev-parse", "HEAD")}\nbranch refs/heads/main`);
	});

	test("runs no checkout hook in its own worktree, and removes a rebase worktree a stop left behind", async () => {
		const { main, hooks, rebase } = setup();
		const marker = join(hooks, "ran");
		// Like a setup hook, it acts only on a new checkout, which comes from no commit.
		writeFileSync(join(hooks, "post-checkout"), `#!/bin/sh\ncase "$1" in 0000000*) touch "${marker}";; esac\n`, { mode: 0o755 });
		const leaked = mkdtempSync(join(tmpdir(), "omp-agents-rebase-"));
		dirs.push(leaked);
		rmSync(leaked, { recursive: true });
		await git(main, "-c", "core.hooksPath=/dev/null", "worktree", "add", "--detach", "-q", leaked, "main");
		expect(await rebase()).toEqual({ kind: "rebased", branch: "feature", onto: "main" });
		expect(existsSync(marker)).toBe(false);
		expect(existsSync(leaked)).toBe(false);
		expect(await git(main, "worktree", "list", "--porcelain")).not.toContain("omp-agents-rebase-");
	});

	test("fast-forwards and rebases the worktree that has the branch checked out", async () => {
		const { origin, rebase, subjects, review } = setup();
		const path = await review();
		await git(path, "reset", "-q", "--hard", "HEAD~1");
		expect(await rebase()).toEqual({ kind: "rebased", branch: "feature", onto: "main" });
		expect(await subjects(origin, "feature")).toBe("the change\ntwo\none");
		expect(await git(path, "rev-parse", "HEAD")).toBe(await git(origin, "rev-parse", "feature"));
		expect(await git(path, "branch", "--show-current")).toBe("feature");
	});

	test("answers the conflicted files, leaving origin, the branch, and its worktree as they were", async () => {
		const { origin, main, before, rebase, review } = setup();
		await commit(main, "feature.txt", "theirs\n", "three");
		await git(main, "push", "-q", "origin", "main");
		const path = await review();
		expect(await rebase()).toEqual({ kind: "conflict", files: ["feature.txt"], branch: "feature", onto: "main" });
		expect(await git(origin, "rev-parse", "feature")).toBe(before);
		expect(await git(path, "rev-parse", "HEAD")).toBe(before);
		expect(await git(path, "status", "--porcelain")).toBe("");
		expect(existsSync(await git(path, "rev-parse", "--path-format=absolute", "--git-path", "rebase-merge"))).toBe(false);
	});

	test("answers a conflict in a worktree of its own, which it removes, leaving the local branch where it was", async () => {
		const { origin, main, before, steps, rebase } = setup();
		await commit(main, "feature.txt", "theirs\n", "three");
		await git(main, "push", "-q", "origin", "main");
		expect(await rebase()).toEqual({ kind: "conflict", files: ["feature.txt"], branch: "feature", onto: "main" });
		expect(steps).toEqual(["fetching", "rebasing"]);
		expect(await git(origin, "rev-parse", "feature")).toBe(before);
		expect(await git(main, "rev-parse", "feature")).toBe(before);
		expect((await git(main, "worktree", "list")).split("\n")).toHaveLength(1);
	});

	test("waits behind a rebase of the same repository, then finds the branch already has its base", async () => {
		const { parent, hooks, steps, rebase } = setup();
		const go = join(parent, "go");
		writeFileSync(join(hooks, "pre-push"), `#!/bin/sh\nwhile [ ! -e "${go}" ]; do sleep 0.05; done\n`, { mode: 0o755 });
		const pushing = Promise.withResolvers<void>();
		const first = rebase(7, step => {
			steps.push(step);
			if (step === "pushing") pushing.resolve();
		});
		await pushing.promise;
		const waiting = Promise.withResolvers<void>();
		const behind: RebaseStep[] = [];
		const second = rebase(7, step => {
			behind.push(step);
			if (step === "waiting") waiting.resolve();
		});
		await waiting.promise;
		writeFileSync(go, "");
		expect(await first).toEqual({ kind: "rebased", branch: "feature", onto: "main" });
		expect(await second).toEqual({ kind: "current", branch: "feature", onto: "main" });
		expect([steps, behind]).toEqual([["fetching", "rebasing", "pushing"], ["waiting", "fetching"]]);
	});
});

describe("a worktree with the branch checked out and work in progress", () => {
	test("rebases and pushes without touching a worktree with uncommitted changes", async () => {
		const { origin, before, rebase, subjects, review } = setup();
		const path = await review();
		writeFileSync(join(path, "README.md"), "edited\n");
		expect(await rebase()).toEqual({ kind: "rebased", branch: "feature", onto: "main" });
		expect(await subjects(origin, "feature")).toBe("the change\ntwo\none");
		expect(await git(path, "rev-parse", "HEAD")).toBe(before);
		expect(readFileSync(join(path, "README.md"), "utf8")).toBe("edited\n");
	});

	test("rebases and pushes without touching a worktree in the middle of a merge", async () => {
		const { origin, main, before, rebase, subjects, review } = setup();
		const path = await review();
		const empty = await git(main, "commit-tree", "feature^{tree}", "-p", "feature", "-m", "side");
		await git(path, "merge", "-q", "--no-ff", "--no-commit", empty);
		expect(await rebase()).toEqual({ kind: "rebased", branch: "feature", onto: "main" });
		expect(await subjects(origin, "feature")).toBe("the change\ntwo\none");
		expect(await git(path, "rev-parse", "HEAD")).toBe(before);
		expect(existsSync(await git(path, "rev-parse", "--path-format=absolute", "--git-path", "MERGE_HEAD"))).toBe(true);
	});

	test("keeps an edit made in the worktree while the push runs, and leaves the worktree where it was", async () => {
		const { origin, hooks, before, rebase, subjects, review } = setup();
		const path = await review();
		writeFileSync(join(hooks, "pre-push"), `#!/bin/sh\necho "edited meanwhile" > "${join(path, "README.md")}"\n`, { mode: 0o755 });
		expect(await rebase()).toEqual({ kind: "rebased", branch: "feature", onto: "main" });
		expect(await subjects(origin, "feature")).toBe("the change\ntwo\none");
		expect(await git(path, "rev-parse", "HEAD")).toBe(before);
		expect(readFileSync(join(path, "README.md"), "utf8")).toBe("edited meanwhile\n");
	});
});

describe("refusals", () => {
	test("refuses a local branch with commits the pull request lacks, and moves nothing", async () => {
		const { origin, main, before, rebase } = setup();
		await git(main, "switch", "-q", "feature");
		await git(main, "commit", "-q", "--allow-empty", "-m", "mine");
		const mine = await git(main, "rev-parse", "HEAD");
		await git(main, "switch", "-q", "main");
		await expect(rebase()).rejects.toThrow("Local branch `feature` has commits pull request #7 does not. Push or drop them before rebasing it.");
		expect(await git(main, "rev-parse", "feature")).toBe(mine);
		expect(await git(origin, "rev-parse", "feature")).toBe(before);
	});

	test("refuses a pull request whose branch is in a fork", async () => {
		const { rebase } = setup();
		spyOn(proc, "runJson").mockResolvedValue({ title: "Add the change", head: { ref: "feature", sha: "unused", repo: { full_name: "someone/app" } }, base: { ref: "main", repo: { full_name: "acme/app" } } });
		await expect(rebase()).rejects.toThrow("Pull request #7's branch is in a fork, which this dashboard does not push to.");
	});
});

describe("a refused push", () => {
	test("throws the pre-push hook's output and puts the worktree back where it was", async () => {
		const { origin, hooks, before, rebase, review } = setup();
		writeFileSync(join(hooks, "pre-push"), '#!/bin/sh\necho "2 tests failed" >&2\nexit 1\n', { mode: 0o755 });
		const path = await review();
		await git(path, "reset", "-q", "--hard", "HEAD~1");
		const behind = await git(path, "rev-parse", "HEAD");
		await expect(rebase()).rejects.toThrow("2 tests failed");
		expect(await git(path, "rev-parse", "HEAD")).toBe(behind);
		expect(await git(path, "status", "--porcelain")).toBe("");
		expect(await git(origin, "rev-parse", "feature")).toBe(before);
	});

	test("keeps an edit made in the worktree while the refused push ran", async () => {
		const { origin, hooks, before, rebase, review } = setup();
		const path = await review();
		writeFileSync(join(hooks, "pre-push"), `#!/bin/sh\necho "edited meanwhile" > "${join(path, "README.md")}"\necho "2 tests failed" >&2\nexit 1\n`, { mode: 0o755 });
		await expect(rebase()).rejects.toThrow("2 tests failed");
		expect(readFileSync(join(path, "README.md"), "utf8")).toBe("edited meanwhile\n");
		expect(await git(path, "rev-parse", "HEAD")).toBe(before);
		expect(await git(origin, "rev-parse", "feature")).toBe(before);
		expect((await git(path, "worktree", "list")).split("\n")).toHaveLength(2);
	});

	test("runs the pre-push hook without the server's own PORT", async () => {
		const { hooks, rebase } = setup();
		writeFileSync(join(hooks, "pre-push"), '#!/bin/sh\necho "PORT=${PORT-unset}" >&2\nexit 1\n', { mode: 0o755 });
		const port = process.env.PORT;
		process.env.PORT = "4317";
		try {
			await expect(rebase()).rejects.toThrow("PORT=unset");
		} finally {
			if (port === undefined) delete process.env.PORT;
			else process.env.PORT = port;
		}
	});

	test("refuses a push once origin's branch moved after the fetch, and moves nothing", async () => {
		const { origin, main, before, rebase } = setup();
		spyOn(proc, "run").mockImplementation(async (argv, opts) => {
			if (argv.some(arg => arg.startsWith("--force-with-lease"))) await git(main, "push", "-q", "-f", "origin", "main:feature");
			return realRun(argv, opts);
		});
		await expect(rebase()).rejects.toThrow("(stale info)");
		expect(await git(origin, "rev-parse", "feature")).toBe(await git(main, "rev-parse", "main"));
		expect(await git(main, "rev-parse", "feature")).toBe(before);
	});
});

test("replays only a stacked branch's own commits onto a parent rewritten since it branched", async () => {
	const { origin, main, prs, rebase, subjects } = setup();
	await git(main, "switch", "-q", "-c", "parent", "main~1");
	await commit(main, "parent.txt", "p1\n", "p1");
	await git(main, "switch", "-q", "-c", "child");
	await commit(main, "child.txt", "c1\n", "c1");
	await git(main, "push", "-q", "origin", "parent", "child");
	await git(main, "switch", "-q", "parent");
	writeFileSync(join(main, "parent.txt"), "p1 v2\n");
	await git(main, "commit", "-q", "-a", "--amend", "-m", "p1 v2");
	await git(main, "push", "-q", "-f", "origin", "parent");
	await git(main, "switch", "-q", "main");
	prs.set(8, ["child", "parent"]);
	expect(await rebase(8)).toEqual({ kind: "rebased", branch: "child", onto: "parent" });
	expect(await subjects(origin, "child")).toBe("c1\np1 v2\none");
});

test("moves only a stacked branch's own commits onto main once its parent was squash-merged and deleted", async () => {
	const { origin, main, prs, previousBases, tips, rebase, subjects } = setup();
	await git(main, "switch", "-q", "-c", "parent");
	await commit(main, "parent.txt", "p1\n", "p1");
	await commit(main, "parent.txt", "p2\n", "p2");
	const parentHead = await git(main, "rev-parse", "HEAD");
	await git(main, "switch", "-q", "-c", "child");
	await commit(main, "child.txt", "c1\n", "c1");
	await git(main, "push", "-q", "origin", "parent", "child");
	await git(main, "switch", "-q", "main");
	await git(main, "merge", "-q", "--squash", "parent");
	await git(main, "commit", "-q", "-m", "parent (#9)");
	await git(main, "push", "-q", "origin", "main", ":parent");
	await git(main, "branch", "-q", "-D", "parent");
	// GitHub moved the child onto main when the parent's branch was deleted.
	prs.set(8, ["child", "main"]);
	previousBases.set(8, ["parent"]);
	tips.set("parent", [parentHead]);
	expect(await rebase(8)).toEqual({ kind: "rebased", branch: "child", onto: "main" });
	expect(await subjects(origin, "child")).toBe("c1\nparent (#9)\ntwo\none");
});

test("replays only a stacked branch's own commits when only GitHub remembers its parent's head before a force-push", async () => {
	const { origin, main, prs, tips, rebase, subjects } = setup();
	await git(main, "switch", "-q", "-c", "parent", "main~1");
	await commit(main, "parent.txt", "p1\n", "p1");
	const pushedBefore = await git(main, "rev-parse", "HEAD");
	await git(main, "switch", "-q", "-c", "child");
	await commit(main, "child.txt", "c1\n", "c1");
	await git(main, "push", "-q", "origin", "parent", "child");
	await git(main, "switch", "-q", "parent");
	writeFileSync(join(main, "parent.txt"), "p1 v2\n");
	await git(main, "commit", "-q", "-a", "--amend", "-m", "p1 v2");
	await git(main, "push", "-q", "-f", "origin", "parent");
	await git(main, "switch", "-q", "main");
	// As in a checkout that never fetched the parent's old head: no reflog leads `--fork-point` to it.
	await git(main, "reflog", "expire", "--expire=now", "--all");
	prs.set(8, ["child", "parent"]);
	tips.set("parent", [await git(main, "rev-parse", "parent"), pushedBefore]);
	expect(await rebase(8)).toEqual({ kind: "rebased", branch: "child", onto: "parent" });
	expect(await subjects(origin, "child")).toBe("c1\np1 v2\none");
});
