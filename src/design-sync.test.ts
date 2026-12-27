import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { applyDesigns, planDesigns } from "./design-sync";
import { runChecked } from "./proc";
import { SettingsSync, type SyncStore } from "./settings-sync";
import type { SyncOutcome, SyncStoreId } from "./shared/settings-sync";
import { SyncRepo } from "./sync-repo";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const store: SyncStore = { read: () => ({}), parse: value => ({ ok: value }), write: () => {} };
const stores: Record<SyncStoreId, SyncStore> = { "source-control": store, preferences: store, workspaces: store, routines: store, projects: store };

async function clone(dir: string): Promise<string> {
	await runChecked(["git", "init", "--quiet", dir]);
	await runChecked(["git", "-C", dir, "remote", "add", "origin", "https://github.com/ann/app.git"]);
	return dir;
}

const at = (repo: string, name: string): string => join(repo, ".omp", "design", name);
function put(repo: string, name: string, content: string | Uint8Array): void {
	mkdirSync(dirname(at(repo, name)), { recursive: true });
	writeFileSync(at(repo, name), content);
}
const get = (repo: string, name: string): string => readFileSync(at(repo, name), "utf8");

/** Bytes that are neither text nor free of NUL and newlines, as a PNG's are. */
const image = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0xff, 0x0a, 0]);
const SOURCES = "# Sources\n\n- One <https://one.com>: calm\n";
const P = "design/ann/app";

/** Two machines on one new sync remote, each with its own clone of one repository; only the first has a guide. */
async function pair() {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "omp-agents-design-sync-")));
	dirs.push(root);
	const remote = join(root, "remote.git");
	await runChecked(["git", "init", "--bare", "--quiet", remote]);
	const machine = async (name: string) => {
		const home = join(root, name);
		mkdirSync(home);
		const repo = await clone(join(home, "app"));
		const repositories = [repo];
		const sync = new SettingsSync(join(home, "settings-sync.json"), join(home, "sync.git"), { omp: join(home, "omp"), home, stores }, { repositories: async () => repositories });
		sync.configure({ remote, branch: "main", excluded: [] });
		return { home, repo, repositories, sync, last: async (choices = {}) => (await sync.sync(choices)).last };
	};
	const [a, b] = [await machine("a"), await machine("b")];
	put(a.repo, "guide.md", "# Guide\n\nCalm.\n\nWide.\n");
	put(a.repo, "sources.md", SOURCES);
	put(a.repo, "examples/ok.png", image);
	return { a, b };
}

describe("design guide sync", () => {
	test("brings a guide and its images to the other clone, out of git there, then changes nothing", async () => {
		const { a, b } = await pair();
		await a.last();
		expect(await b.last()).toMatchObject({ kind: "synced", received: [`${P}/examples/ok.png`, `${P}/guide.md`, `${P}/sources.md`], sent: [] });
		expect(new Uint8Array(readFileSync(at(b.repo, "examples/ok.png")))).toEqual(image);
		expect(await runChecked(["git", "-C", b.repo, "status", "--short"])).toBe("");
		for (const side of [a, b]) expect(await side.last()).toMatchObject({ received: [], sent: [] });
	});

	test("keeps what both machines added, and carries a delete", async () => {
		const { a, b } = await pair();
		await a.last();
		await b.last();
		put(a.repo, "sources.md", `${SOURCES}- Two <https://two.com>: dense\n`);
		put(b.repo, "sources.md", `${SOURCES}- Three <https://three.com>: warm\n`);
		rmSync(at(b.repo, "examples/ok.png"));
		await a.last();
		expect(await b.last()).toMatchObject({ kind: "synced" });
		await a.last();
		expect(get(a.repo, "sources.md").split("\n").filter(line => line.startsWith("- ")).length).toBe(3);
		expect(get(b.repo, "sources.md")).toBe(get(a.repo, "sources.md"));
		expect(existsSync(at(a.repo, "examples/ok.png"))).toBe(false);
	});

	test("reports which files a sync deleted, on the machine that deleted them and on the other", async () => {
		const { a, b } = await pair();
		const agents = (home: string): string => join(home, "omp", "AGENTS.md");
		mkdirSync(dirname(agents(a.home)), { recursive: true });
		writeFileSync(agents(a.home), "# Rules\n");
		expect(await a.last()).toMatchObject({ kind: "synced", deleted: [] });
		expect(await b.last()).toMatchObject({ kind: "synced", deleted: [] });
		rmSync(at(b.repo, "sources.md"));
		rmSync(agents(b.home));
		put(b.repo, "guide.md", "# Guide\n\nCalmer.\n\nWide.\n");
		const changed = [`${P}/guide.md`, `${P}/sources.md`, "omp/AGENTS.md"];
		const deleted = [`${P}/sources.md`, "omp/AGENTS.md"];
		expect(await b.last()).toMatchObject({ kind: "synced", received: [], sent: changed, deleted });
		expect(await a.last()).toMatchObject({ kind: "synced", received: changed, sent: [], deleted });
		expect(existsSync(at(a.repo, "sources.md"))).toBe(false);
		expect(existsSync(agents(a.home))).toBe(false);
	});

	test("keeps a last sync saved before deletions were reported, so automatic syncs go on", async () => {
		const { a } = await pair();
		const file = join(a.home, "old-sync.json");
		const last = { kind: "synced", at: 1, received: [`${P}/guide.md`], sent: [], skipped: [] };
		writeFileSync(file, JSON.stringify({ settings: a.sync.answer().settings, last, failures: 0 }));
		const sync = new SettingsSync(file, join(a.home, "old.git"), { omp: join(a.home, "omp"), home: a.home, stores });
		expect(sync.answer().last).toEqual(last as SyncOutcome);
	});

	test("merges changes to different parts of guide.md, and asks about the same lines", async () => {
		const { a, b } = await pair();
		await a.last();
		await b.last();
		put(a.repo, "guide.md", "# Guide\n\nCalmer.\n\nWide.\n");
		put(b.repo, "guide.md", "# Guide\n\nCalm.\n\nWider.\n");
		await a.last();
		await b.last();
		expect(get(b.repo, "guide.md")).toBe("# Guide\n\nCalmer.\n\nWider.\n");
		await a.last();
		put(a.repo, "guide.md", "# A\n");
		put(b.repo, "guide.md", "# B\n");
		await a.last();
		expect(await b.last()).toMatchObject({ kind: "conflict", conflicts: [{ path: `${P}/guide.md`, item: "design-guides", local: "# B\n", remote: "# A\n" }] });
		expect(get(b.repo, "guide.md")).toBe("# B\n");
		expect(await b.last({ [`${P}/guide.md`]: "local" })).toMatchObject({ kind: "synced", sent: [`${P}/guide.md`] });
	});

	test("a clone that joins late with a guide of its own deletes nothing", async () => {
		const { a, b } = await pair();
		b.repositories.length = 0;
		await a.last();
		await b.last();
		put(b.repo, "sources.md", "# Sources\n\n- Four <https://four.com>: bold\n");
		b.repositories.push(b.repo);
		expect(await b.last()).toMatchObject({ kind: "synced", sent: [`${P}/sources.md`] });
		expect(get(b.repo, "sources.md")).toContain("one.com");
		expect(get(b.repo, "sources.md")).toContain("four.com");
		expect(existsSync(at(b.repo, "examples/ok.png"))).toBe(true);
		// A guide folder that is gone comes back rather than emptying the others.
		rmSync(join(b.repo, ".omp"), { recursive: true });
		expect(await b.last()).toMatchObject({ kind: "synced", sent: [] });
		expect(existsSync(at(b.repo, "guide.md"))).toBe(true);
	});

	test("leaves a committed guide, a file holding a token, and all guides once turned off", async () => {
		const { a, b } = await pair();
		put(a.repo, "examples.md", `ghp_${"a".repeat(36)}`);
		expect(await a.last()).toMatchObject({ kind: "synced", skipped: [{ path: `${P}/examples.md`, reason: "credential" }] });
		put(b.repo, "guide.md", "# Committed\n");
		await runChecked(["git", "-C", b.repo, "add", "-f", ".omp/design"]);
		expect(await b.last()).toMatchObject({ kind: "synced", received: [], sent: [] });
		a.sync.configure({ ...a.sync.answer().settings, excluded: ["design-guides"] });
		put(a.repo, "guide.md", "# Changed\n");
		expect(await a.last()).toMatchObject({ sent: [], skipped: [] });
	});

	test("keeps a file changed while the sync ran, and merges it at the next one", async () => {
		const { a, b } = await pair();
		await a.last();
		await b.last();
		put(a.repo, "sources.md", `${SOURCES}- Two <https://two.com>: dense\n`);
		await a.last();
		const repo = new SyncRepo(join(b.home, "sync.git"));
		const head = (await repo.fetch("main")) as string;
		const baseRef = SyncRepo.baseRef(b.sync.answer().settings.remote, "main");
		const text = { portable: (value: string) => value, holdsCredential: () => false };
		const { repos } = await planDesigns([b.repo], repo, head, baseRef, {}, text);
		put(b.repo, "sources.md", `${SOURCES}- Three <https://three.com>: warm\n`);
		await applyDesigns(repos, repo, head, text);
		expect(get(b.repo, "sources.md")).not.toContain("two.com");
		await b.last();
		expect(get(b.repo, "sources.md")).toContain("two.com");
		expect(get(b.repo, "sources.md")).toContain("three.com");
	});
});
