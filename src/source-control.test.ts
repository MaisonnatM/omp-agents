import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git } from "./git";
import { applySourceControl, DEFAULT_SOURCE_CONTROL, startingMethod } from "./shared/source-control";
import { UpdateJournal } from "./server/update-journal";
import { pullDefaultBranch, repositoriesOf } from "./source-control";
import { copyRepos } from "./test-repos";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function commit(dir: string, file: string): Promise<void> {
	writeFileSync(join(dir, file), file);
	await git(dir, "add", file);
	await git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "--quiet", "-m", file);
}

/** An origin, and a clone of it one commit behind, which each test copies. */
let template = "";
beforeAll(async () => {
	template = mkdtempSync(join(tmpdir(), "omp-pull-"));
	const origin = join(template, "origin");
	await git(template, "init", "--quiet", "--initial-branch=main", origin);
	await commit(origin, "a");
	await git(template, "clone", "--quiet", origin, join(template, "clone"));
	await commit(origin, "b");
});
afterAll(() => rmSync(template, { recursive: true, force: true }));

function cloneBehind(): { origin: string; clone: string } {
	const root = mkdtempSync(join(tmpdir(), "omp-pull-"));
	dirs.push(root);
	copyRepos(template, root);
	return { origin: join(root, "origin"), clone: join(root, "clone") };
}

const head = async (dir: string, ref = "HEAD"): Promise<string> => (await git(dir, "rev-parse", ref)).trim();

describe("pullDefaultBranch", () => {
	test("fast-forwards a clean checkout of the default branch", async () => {
		const { origin, clone } = cloneBehind();
		expect(await pullDefaultBranch(clone)).toEqual({ kind: "pulled", commits: 1 });
		expect(await head(clone)).toBe(await head(origin));
		expect(await pullDefaultBranch(clone)).toEqual({ kind: "current" });
	});

	test("leaves a checkout with uncommitted changes alone", async () => {
		const { origin, clone } = cloneBehind();
		writeFileSync(join(clone, "a"), "edited");
		expect(await pullDefaultBranch(clone)).toMatchObject({ kind: "skipped", reason: "changes" });
		expect(await head(clone)).not.toBe(await head(origin));
	});

	test("leaves a default branch with local commits alone", async () => {
		const { clone } = cloneBehind();
		await commit(clone, "c");
		const before = await head(clone);
		expect(await pullDefaultBranch(clone)).toMatchObject({ kind: "skipped", reason: "commits" });
		expect(await head(clone)).toBe(before);
	});

	test("moves the default branch when no worktree has it checked out", async () => {
		const { origin, clone } = cloneBehind();
		await git(clone, "switch", "--quiet", "-c", "feature");
		writeFileSync(join(clone, "a"), "edited");
		expect(await pullDefaultBranch(clone)).toEqual({ kind: "pulled", commits: 1 });
		expect(await head(clone, "refs/heads/main")).toBe(await head(origin));
	});

	test("leaves a checkout on the commit an omp-agents server went back to while origin holds the update that did not start", async () => {
		const { origin, clone } = cloneBehind();
		const [from, to] = [await head(clone), await head(origin)];
		const journal = await UpdateJournal.at(clone, 4317, "true");
		journal!.handOver({ branch: "main", from, to, lockChanged: false });
		await journal!.recover({ failure: "exited with code 1", error: null });
		expect(await pullDefaultBranch(clone)).toMatchObject({ kind: "skipped", reason: "held" });
		expect(await head(clone)).toBe(from);
	});

	test("a fetch that fails reports git's cause, not the advice that ends its output", async () => {
		const { origin, clone } = cloneBehind();
		rmSync(origin, { recursive: true, force: true });
		expect(await pullDefaultBranch(clone)).toEqual({ kind: "skipped", reason: "failed", detail: `fatal: '${origin}' does not appear to be a git repository` });
	});
});

describe("repositoriesOf", () => {
	test("leaves out a repository in a temp directory", async () => {
		const { clone } = cloneBehind();
		const here = await repositoriesOf([import.meta.dir]);
		expect(here).toHaveLength(1);
		expect(await repositoriesOf([clone, import.meta.dir])).toEqual(here);
	});
});

describe("applySourceControl", () => {
	test("a repository's own choice wins until it is dropped", () => {
		const own = applySourceControl(DEFAULT_SOURCE_CONTROL, { op: "repo", repo: "/r", on: true });
		expect(own).toEqual({ on: false, repos: { "/r": true }, cleanUp: true });
		expect(applySourceControl(own, { op: "repo", repo: "/r", on: null })).toEqual(DEFAULT_SOURCE_CONTROL);
		expect(applySourceControl(own, { op: "repo", repo: "/r", on: true })).toBe(own);
	});

	test("the cleanup after a merge turns off and on without touching the pulls", () => {
		const off = applySourceControl(DEFAULT_SOURCE_CONTROL, { op: "clean-up", on: false });
		expect(off).toEqual({ on: false, repos: {}, cleanUp: false });
		expect(applySourceControl(off, { op: "clean-up", on: false })).toBe(off);
	});
});

describe("startingMethod", () => {
	test("takes the choice, then the last pick, then what the repository allows first", () => {
		expect(startingMethod("rebase", "merge", ["merge", "squash", "rebase"])).toBe("rebase");
		expect(startingMethod("last", "squash", ["merge", "squash"])).toBe("squash");
		expect(startingMethod("last", null, ["squash", "rebase"])).toBe("squash");
		expect(startingMethod("rebase", null, ["merge"])).toBe("merge");
		expect(startingMethod("merge", null, [])).toBeNull();
	});
});
