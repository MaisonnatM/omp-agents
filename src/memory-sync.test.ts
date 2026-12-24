import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RawOp } from "../templates/omp/agent/extensions/project-memory/contract";
import { applyMemoryOps, memoryTip, parseOps, readMemory } from "../templates/omp/agent/extensions/project-memory/memory";
import { applyMemories, planMemories } from "./memory-sync";
import { runChecked } from "./proc";
import { SettingsSync, type SyncStore } from "./settings-sync";
import type { SyncStoreId } from "./shared/settings-sync";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const store: SyncStore = { read: () => ({}), parse: value => ({ ok: value }), write: () => {} };
const stores: Record<SyncStoreId, SyncStore> = { "source-control": store, preferences: store, workspaces: store, routines: store, projects: store };

async function clone(dir: string, origin: string | null): Promise<string> {
	await runChecked(["git", "init", "--quiet", dir]);
	if (origin) await runChecked(["git", "-C", dir, "remote", "add", "origin", origin]);
	return dir;
}

function write(repo: string, day: string, ...raw: RawOp[]): void {
	const parsed = parseOps(raw);
	if (!parsed.ok) throw new Error(parsed.reasons.join(" "));
	const plan = applyMemoryOps(join(repo, ".git"), "s1", parsed.ops, day);
	if (!plan.ok) throw new Error(plan.reasons.join(" "));
}

const add = (slug: string, line = slug): RawOp => ({ op: "add", slug, kind: "fact", line, body: "" });
const update = (slug: string, line: string): RawOp => ({ op: "update", slug, line });
const lines = (repo: string): Record<string, string> => Object.fromEntries(Object.entries(readMemory(join(repo, ".git"), memoryTip(join(repo, ".git"))).memories).map(([slug, { line }]) => [slug, line]));

/** Two machines on one new sync remote, each with no repository yet. */
async function pair() {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "omp-agents-memory-sync-")));
	dirs.push(root);
	const remote = join(root, "remote.git");
	await runChecked(["git", "init", "--bare", "--quiet", remote]);
	const machine = (name: string) => {
		const home = join(root, name);
		mkdirSync(home);
		const repositories: string[] = [];
		const sync = new SettingsSync(join(home, "settings-sync.json"), join(home, "sync.git"), { omp: join(home, "omp"), home, stores }, { repositories: async () => repositories });
		sync.configure({ remote, branch: "main", excluded: [] });
		return { home, repositories, sync, last: async () => (await sync.sync()).last };
	};
	return { remote, a: machine("a"), b: machine("b") };
}

/** {@link pair}, each with its own checkout of one GitHub repository, cloned over SSH and over HTTPS. */
async function cloned() {
	const { remote, a, b } = await pair();
	const mine = await clone(join(a.home, "app"), "git@github.com:Ann/App.git");
	const theirs = await clone(join(b.home, "other-folder"), "https://github.com/ann/app");
	a.repositories.push(mine);
	b.repositories.push(theirs);
	return { remote, a, b, mine, theirs };
}

const PATH = "memory/ann/app.json";

describe("project memory sync", () => {
	test("brings both machines' memories together, carries an edit and a delete, and then changes nothing", async () => {
		const { a, b, mine, theirs } = await cloned();
		write(mine, "2026-12-01", add("from-a"), add("both"));
		write(theirs, "2026-12-01", add("from-b"));
		expect(await a.last()).toMatchObject({ kind: "synced", received: [] });
		expect(await b.last()).toMatchObject({ kind: "synced", received: [PATH], sent: [PATH] });
		expect(await a.last()).toMatchObject({ received: [PATH], sent: [] });
		expect(lines(mine)).toEqual({ "from-a": "from-a", both: "both", "from-b": "from-b" });
		expect(lines(theirs)).toEqual(lines(mine));

		write(mine, "2026-12-02", update("both", "edited on A"), { op: "delete", slug: "from-b" });
		await a.last();
		await b.last();
		expect(lines(theirs)).toEqual({ "from-a": "from-a", both: "edited on A" });
		const tip = memoryTip(join(theirs, ".git"));
		expect(await b.last()).toMatchObject({ received: [], sent: [] });
		expect(memoryTip(join(theirs, ".git"))).toBe(tip);
	});

	test("a memory both machines changed keeps the latest change, and a change wins over a delete, without a conflict", async () => {
		const { a, b, mine, theirs } = await cloned();
		write(mine, "2026-12-01", add("newer-here"), add("newer-there"), add("same-day"), add("deleted"));
		await a.last();
		await b.last();
		write(mine, "2026-12-03", update("newer-there", "A"), update("same-day", "A"), { op: "delete", slug: "deleted" });
		write(mine, "2026-12-05", update("newer-here", "A"));
		write(theirs, "2026-12-04", update("newer-there", "B"), update("newer-here", "B"), update("deleted", "B"));
		write(theirs, "2026-12-03", update("same-day", "B"));
		await a.last();
		expect(await b.last()).toMatchObject({ kind: "synced" });
		await a.last();
		// On the same day, the one already on the remote stays.
		expect(lines(mine)).toEqual({ "newer-here": "A", "newer-there": "B", "same-day": "A", deleted: "B" });
		expect(lines(theirs)).toEqual(lines(mine));
	});

	test("a machine without the repository leaves its memory on the remote, and gets it once it clones it, or clones it again", async () => {
		const { a, b, mine, theirs } = await cloned();
		b.repositories.length = 0;
		write(mine, "2026-12-01", add("kept"));
		await a.last();
		expect(await b.last()).toMatchObject({ kind: "synced", sent: [] });
		b.repositories.push(theirs);
		expect(await b.last()).toMatchObject({ received: [PATH], sent: [] });
		b.repositories.splice(0, 1, await clone(join(b.home, "again"), "https://github.com/ann/app.git"));
		expect(await b.last()).toMatchObject({ received: [PATH], sent: [] });
		expect(lines(join(b.home, "again"))).toEqual({ kept: "kept" });
	});

	test("starts a remote whose branch is gone again from this machine's memory", async () => {
		const { a, mine, remote } = await cloned();
		write(mine, "2026-12-01", add("kept"));
		await a.last();
		await runChecked(["git", "--git-dir", remote, "update-ref", "-d", "refs/heads/main"]);
		expect(await a.last()).toMatchObject({ kind: "synced", received: [] });
		expect(lines(mine)).toEqual({ kept: "kept" });
	});

	test("keeps on this machine the memory of a repository without a GitHub origin, one holding a token, and all of it once turned off", async () => {
		const { a, mine, remote } = await cloned();
		const local = await clone(join(a.home, "local"), null);
		a.repositories.push(local);
		write(local, "2026-12-01", add("local-only"));
		write(mine, "2026-12-01", add("token", `ghp_${"a".repeat(36)}`));
		const last = await a.last();
		expect(last).toMatchObject({ kind: "synced", skipped: [{ path: PATH, reason: "credential" }] });
		expect(await runChecked(["git", "--git-dir", remote, "ls-tree", "-r", "--name-only", "main"])).not.toContain("memory/");

		write(mine, "2026-12-01", { op: "delete", slug: "token" }, add("plain"));
		a.sync.configure({ remote, branch: "main", excluded: ["project-memory"] });
		expect(await a.last()).toMatchObject({ kind: "synced", sent: [], skipped: [] });
	});

	test("keeps what a session wrote while the sync ran", async () => {
		const { mine } = await cloned();
		write(mine, "2026-12-01", add("old"));
		const theirs = JSON.stringify({ memories: { remote: { kind: "fact", line: "remote", body: "", source: "#s", updated: "2026-12-01" } } });
		const { repos } = await planMemories([mine], new Map([[PATH, { text: theirs, executable: false }]]), "refs/omp-agents/base/x", () => false);
		write(mine, "2026-12-02", add("meanwhile"), { op: "delete", slug: "old" });
		applyMemories(repos);
		expect(lines(mine)).toEqual({ remote: "remote", meanwhile: "meanwhile" });
	});
});
