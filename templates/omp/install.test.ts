import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { blobId, INSTALLED_RECORD, type InstalledRecord, overlayFiles, planKitFiles, planMcpServers, planSettings, readInstalledRecord, settingsOf, writeAtomic, writeMcpServers } from "./install";

const known = new Set(["modelRoles", "retry.fallbackChains", "task.isolation.merge"]);

describe("settingsOf", () => {
	test("walks mappings down to omp's setting keys, keeping record settings whole", () => {
		const template = { modelRoles: { default: "a/b" }, retry: { fallbackChains: { "a/b.1": ["c/d"] } }, task: { isolation: { merge: "patch" } } };
		expect(settingsOf(template, known)).toEqual([
			["modelRoles", { default: "a/b" }],
			["retry.fallbackChains", { "a/b.1": ["c/d"] }],
			["task.isolation.merge", "patch"],
		]);
	});

	test("refuses a key omp does not know", () => {
		expect(() => settingsOf({ task: { isolation: { merj: "patch" } } }, known)).toThrow("omp has no setting task.isolation.merj");
	});
});

describe("overlayFiles", () => {
	test("a later layer replaces AGENTS.md and adds the git workflow", () => {
		const files = overlayFiles([
			[
				{ rel: "AGENTS.md", text: "public" },
				{ rel: "docs/model-routing.md", text: "models" },
			],
			[
				{ rel: "AGENTS.md", text: "maintainer" },
				{ rel: "docs/git-workflow.md", text: "workflow" },
			],
		]);
		expect(files).toEqual([
			{ rel: "AGENTS.md", text: "maintainer" },
			{ rel: "docs/git-workflow.md", text: "workflow" },
			{ rel: "docs/model-routing.md", text: "models" },
		]);
	});

	test("one layer keeps only the files it was given", () => {
		expect(overlayFiles([[{ rel: "AGENTS.md", text: "public" }]])).toEqual([{ rel: "AGENTS.md", text: "public" }]);
	});
});

describe("planSettings", () => {
	const settings: [string, unknown][] = [
		["modelRoles", { default: "a/b" }],
		["task.isolation.merge", "patch"],
	];

	test("adds what you have not set, leaves what already matches, and keeps what you chose", () => {
		const user = { modelRoles: { default: "x/y" }, task: { isolation: { merge: "patch" } } };
		expect(planSettings(settings, user, false).map(s => s.action)).toEqual(["keep", "same"]);
		expect(planSettings(settings, {}, false).map(s => s.action)).toEqual(["create", "create"]);
	});

	test("--force overwrites what you chose", () => {
		expect(planSettings(settings, { modelRoles: { default: "x/y" } }, true).map(s => s.action)).toEqual(["update", "create"]);
	});
});

const scratches: string[] = [];
afterAll(() => {
	for (const dir of scratches) rmSync(dir, { recursive: true, force: true });
});

function scratch(): string {
	const dir = mkdtempSync(join(tmpdir(), "omp-kit-"));
	scratches.push(dir);
	return dir;
}

function put(root: string, files: Record<string, string>): void {
	for (const [rel, text] of Object.entries(files)) {
		mkdirSync(dirname(join(root, rel)), { recursive: true });
		writeFileSync(join(root, rel), text);
	}
}

/** Whether this computer lets a test make a symlink: Windows refuses one without Developer Mode. */
const canSymlink = (() => {
	const dir = mkdtempSync(join(tmpdir(), "omp-kit-symlink-"));
	try {
		symlinkSync(join(dir, "target"), join(dir, "link"));
		return true;
	} catch (err) {
		if ((err as NodeJS.ErrnoException).code === "EPERM") return false;
		throw err;
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
})();

function record(agentDir: string, value: InstalledRecord): void {
	writeFileSync(join(agentDir, INSTALLED_RECORD), JSON.stringify(value));
}

function git(dir: string, ...args: string[]): void {
	const proc = Bun.spawnSync(["git", "-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { stderr: "pipe" });
	if (proc.exitCode !== 0) throw new Error(proc.stderr.toString());
}

const actions = (plan: { files: { rel: string; action: string }[] }) => Object.fromEntries(plan.files.map(file => [file.rel, file.action]));

describe("planKitFiles", () => {
	test("updates an outdated file the last install wrote, and keeps one you edited since", () => {
		const kit = scratch();
		const agentDir = scratch();
		put(kit, { "agent/extensions/ship.ts": "v2", "agent/docs/routing.md": "v2", "agent/new.md": "new" });
		put(agentDir, { "extensions/ship.ts": "v1", "docs/routing.md": "v1, with my edit" });
		record(agentDir, { maintainer: false, files: { "extensions/ship.ts": blobId("v1"), "docs/routing.md": blobId("v1") } });
		expect(actions(planKitFiles(kit, agentDir))).toEqual({ "docs/routing.md": "keep", "extensions/ship.ts": "update", "new.md": "create" });
		expect(actions(planKitFiles(kit, agentDir, { force: true }))["docs/routing.md"]).toBe("update");
	});

	test("never ships the bytecode caches Python leaves beside the kit's scripts", () => {
		const kit = scratch();
		put(kit, { "agent/scripts/a.py": "x", "agent/scripts/__pycache__/a.cpython-315.pyc": "b" });
		expect(actions(planKitFiles(kit, scratch()))).toEqual({ "scripts/a.py": "create" });
	});

	test("without a record, keeps a file that matches no version of the kit", () => {
		const kit = scratch();
		const agentDir = scratch();
		put(kit, { "agent/a.md": "v2" });
		put(agentDir, { "a.md": "v1" });
		expect(actions(planKitFiles(kit, agentDir))).toEqual({ "a.md": "keep" });
	});

	test("updates a file that matches a version the kit's git history holds, and keeps one that matches none", () => {
		const repo = scratch();
		const kit = join(repo, "templates", "omp");
		git(repo, "init", "--quiet");
		put(kit, { "agent/a.md": "v1", "agent/b.md": "v1", "maintainer/c.md": "v1" });
		git(repo, "add", ".");
		git(repo, "commit", "--quiet", "-m", "v1");
		put(kit, { "agent/a.md": "v2", "agent/b.md": "v2", "maintainer/c.md": "v2" });
		git(repo, "commit", "--quiet", "-am", "v2");
		const agentDir = scratch();
		put(agentDir, { "a.md": "v1", "b.md": "v1 edited", "c.md": "v1" });
		expect(actions(planKitFiles(kit, agentDir, { maintainer: true }))).toEqual({ "a.md": "update", "b.md": "keep", "c.md": "update" });
	});

	test("copies maintainer/ when the last install did", () => {
		const kit = scratch();
		const agentDir = scratch();
		put(kit, { "agent/AGENTS.md": "public", "maintainer/AGENTS.md": "maintainer" });
		put(agentDir, { "AGENTS.md": "maintainer" });
		record(agentDir, { maintainer: true, files: { "AGENTS.md": blobId("maintainer") } });
		expect(planKitFiles(kit, agentDir)).toMatchObject({ maintainer: true, files: [{ rel: "AGENTS.md", action: "same" }] });
	});

	test("removes a file the kit's history held and no longer ships, keeps one you edited even with --force, and leaves one maintainer/ still ships", () => {
		const repo = scratch();
		const kit = join(repo, "templates", "omp");
		git(repo, "init", "--quiet");
		put(kit, { "agent/a.md": "v1", "agent/old.md": "v1", "agent/edited.md": "v1", "maintainer/m.md": "v1" });
		git(repo, "add", ".");
		git(repo, "commit", "--quiet", "-m", "v1");
		git(repo, "rm", "--quiet", "templates/omp/agent/old.md", "templates/omp/agent/edited.md");
		git(repo, "commit", "--quiet", "-m", "v2");
		const agentDir = scratch();
		put(agentDir, { "a.md": "v1", "old.md": "v1", "edited.md": "v1 edited", "m.md": "v1", "mine.md": "mine" });
		const obsolete = (force: boolean) => planKitFiles(kit, agentDir, { force }).obsolete.map(file => [file.rel, file.action]);
		expect(obsolete(false)).toEqual([
			["edited.md", "keep"],
			["old.md", "remove"],
		]);
		expect(obsolete(true)).toEqual(obsolete(false));
	});

	test("never plans a path outside the agent directory, one through a file, or one a shipped file matches but for case", () => {
		const kit = scratch();
		const parent = scratch();
		const agentDir = join(parent, "agent");
		put(kit, { "agent/foo.md": "v1" });
		put(parent, { "outside.md": "x", "agent/foo.md": "v1", "agent/x": "a file" });
		record(agentDir, { maintainer: false, files: { "Foo.md": blobId("v1"), "../outside.md": blobId("x"), "x/y.md": blobId("y") } });
		expect(planKitFiles(kit, agentDir).obsolete).toEqual([]);
	});
});

describe("omp-template --files", () => {
	const installer = join(import.meta.dir, "install.ts");
	const files = (agentDir: string) => Bun.spawnSync([process.execPath, installer, "--files"], { env: { ...process.env, PI_CODING_AGENT_DIR: agentDir }, stdout: "pipe", stderr: "pipe" });

	test("changes nothing before an install recorded what it wrote", () => {
		const agentDir = scratch();
		put(agentDir, { "extensions/ship.ts": "old" });
		const proc = files(agentDir);
		expect(proc.exitCode).toBe(0);
		expect(proc.stdout.toString()).toContain("No starter kit install is recorded");
		expect(readFileSync(join(agentDir, "extensions/ship.ts"), "utf8")).toBe("old");
	});

	test("updates the files you never edited, keeps the one you edited, and adds back none you deleted", () => {
		const agentDir = scratch();
		const kitShip = readFileSync(join(import.meta.dir, "agent/extensions/ship.ts"), "utf8");
		put(agentDir, { "extensions/ship.ts": "installed before", "extensions/land.ts": "installed before, then edited" });
		record(agentDir, { maintainer: false, files: { "extensions/ship.ts": blobId("installed before"), "extensions/land.ts": blobId("installed before"), "extensions/arena.ts": blobId("installed before") } });
		const proc = files(agentDir);
		expect(proc.exitCode).toBe(0);
		expect(readFileSync(join(agentDir, "extensions/ship.ts"), "utf8")).toBe(kitShip);
		expect(readFileSync(join(agentDir, "extensions/land.ts"), "utf8")).toBe("installed before, then edited");
		expect(existsSync(join(agentDir, "extensions/arena.ts"))).toBe(false);
		expect(readFileSync(join(agentDir, "extensions/end-session.ts"), "utf8")).toBe(readFileSync(join(import.meta.dir, "agent/extensions/end-session.ts"), "utf8"));
		const after = readInstalledRecord(agentDir);
		expect(after?.files["extensions/ship.ts"]).toBe(blobId(kitShip));
		expect(after?.files["extensions/land.ts"]).toBe(blobId("installed before"));
	});

	test("removes a recorded file the kit no longer ships, the directory it leaves empty, and its record entry, and stops at a directory of yours or a symlink", () => {
		const agentDir = scratch();
		const linked = scratch();
		put(agentDir, { "extensions/gone/old.ts": "installed before", "extensions/kept/old.ts": "installed before", "extensions/kept/mine.ts": "mine" });
		put(linked, { "old.ts": "installed before" });
		// A junction, which Windows lets anyone make where it refuses a symlink without Developer Mode; elsewhere the type is ignored.
		symlinkSync(linked, join(agentDir, "extensions/linked"), "junction");
		const old = blobId("installed before");
		record(agentDir, { maintainer: false, files: { "extensions/gone/old.ts": old, "extensions/kept/old.ts": old, "extensions/linked/old.ts": old } });
		const proc = files(agentDir);
		expect(proc.exitCode).toBe(0);
		expect(proc.stdout.toString()).toContain("remove     file extensions/gone/old.ts, which the kit no longer ships");
		expect(existsSync(join(agentDir, "extensions/gone"))).toBe(false);
		expect(readdirSync(join(agentDir, "extensions/kept"))).toEqual(["mine.ts"]);
		expect(lstatSync(join(agentDir, "extensions/linked")).isSymbolicLink()).toBe(true);
		expect(readdirSync(linked)).toEqual([]);
		expect(Object.keys(readInstalledRecord(agentDir)?.files ?? {}).filter(rel => rel.endsWith("old.ts"))).toEqual([]);
	});

	test("treats a corrupt record as none, with a warning, instead of failing", () => {
		const agentDir = scratch();
		put(agentDir, { [INSTALLED_RECORD]: '{"maintainer": false, "fil', "extensions/ship.ts": "old" });
		expect(readInstalledRecord(agentDir)).toBeNull();
		const proc = files(agentDir);
		expect(proc.exitCode).toBe(0);
		expect(proc.stderr.toString()).toContain(`Warning: ${join(agentDir, INSTALLED_RECORD)} is not a starter kit install record`);
		expect(proc.stdout.toString()).toContain("No starter kit install is recorded");
	});

	test("leaves no temporary file behind", () => {
		const agentDir = scratch();
		put(agentDir, { "extensions/ship.ts": "installed before" });
		record(agentDir, { maintainer: false, files: { "extensions/ship.ts": blobId("installed before") } });
		expect(files(agentDir).exitCode).toBe(0);
		const listing = readdirSync(agentDir, { recursive: true }).map(String);
		expect(listing).toContain(join("extensions", "end-session.ts"));
		expect(listing.filter(rel => rel.endsWith(".tmp"))).toEqual([]);
	});
});

describe("writeAtomic", () => {
	test("replaces the file whole and leaves no temporary file", () => {
		const dir = scratch();
		const path = join(dir, "nested/mcp.json");
		writeAtomic(path, "first");
		writeAtomic(path, "second");
		expect(readFileSync(path, "utf8")).toBe("second");
		expect(readdirSync(dirname(path))).toEqual(["mcp.json"]);
	});

	// Windows keeps no permission bits, only a read-only flag.
	test.skipIf(process.platform === "win32")("keeps the file's mode", () => {
		const path = join(scratch(), "mcp.json");
		writeAtomic(path, "first");
		chmodSync(path, 0o600);
		writeAtomic(path, "second");
		expect(statSync(path).mode & 0o777).toBe(0o600);
	});

	test.skipIf(!canSymlink)("writes through a symlink and keeps the link", () => {
		const dir = scratch();
		const dotfiles = scratch();
		writeFileSync(join(dotfiles, "mcp.json"), "{}");
		symlinkSync(join(dotfiles, "mcp.json"), join(dir, "mcp.json"));
		writeAtomic(join(dir, "mcp.json"), "new");
		expect(lstatSync(join(dir, "mcp.json")).isSymbolicLink()).toBe(true);
		expect(readFileSync(join(dotfiles, "mcp.json"), "utf8")).toBe("new");
		expect(readdirSync(dotfiles)).toEqual(["mcp.json"]);
	});
});

describe("MCP servers", () => {
	const none = () => null;
	const installed = (bin: string) => `/opt/homebrew/bin/${bin}`;

	test("adds chrome-devtools beside your servers and other keys, and never rewrites one you list", () => {
		const agentDir = scratch();
		const path = join(agentDir, "mcp.json");
		writeFileSync(path, JSON.stringify({ note: "mine", mcpServers: { sentry: { type: "http", url: "https://mcp.sentry.dev/mcp" } } }));
		const first = planMcpServers(agentDir, none);
		expect(first.map(step => [step.name, step.action])).toEqual([["chrome-devtools", "create"]]);
		writeMcpServers(path, first);
		const written = JSON.parse(readFileSync(path, "utf8"));
		expect(written.note).toBe("mine");
		expect(Object.keys(written.mcpServers)).toEqual(["sentry", "chrome-devtools"]);

		writeFileSync(path, JSON.stringify({ mcpServers: { "chrome-devtools": { type: "stdio", command: "my-chrome" } } }));
		const again = planMcpServers(agentDir, none);
		expect(again.map(step => step.action)).toEqual(["keep"]);
		writeMcpServers(path, again);
		expect(JSON.parse(readFileSync(path, "utf8")).mcpServers["chrome-devtools"].command).toBe("my-chrome");
	});

	test("lets chrome-devtools reach worktrees under ~/code and /tmp, and updates the entry an earlier kit wrote", () => {
		const agentDir = scratch();
		const path = join(agentDir, "mcp.json");
		const earlier = { type: "stdio", command: "npx", args: ["-y", "chrome-devtools-mcp@latest", "--headless", "--isolated"] };
		writeFileSync(path, JSON.stringify({ mcpServers: { "chrome-devtools": earlier } }));
		const steps = planMcpServers(agentDir, none);
		expect(steps.map(step => step.action)).toEqual(["update"]);
		writeMcpServers(path, steps);
		expect(JSON.parse(readFileSync(path, "utf8")).mcpServers["chrome-devtools"].args).toEqual([...earlier.args, `--workspace=${join(homedir(), "code")}`, "--workspace=/tmp"]);
		expect(planMcpServers(agentDir, none).map(step => step.action)).toEqual(["same"]);
	});

	test("adds obscura only once its binary is on PATH", () => {
		const agentDir = scratch();
		expect(planMcpServers(agentDir, none).map(step => step.name)).toEqual(["chrome-devtools"]);
		writeMcpServers(join(agentDir, "mcp.json"), planMcpServers(agentDir, installed));
		expect(JSON.parse(readFileSync(join(agentDir, "mcp.json"), "utf8")).mcpServers.obscura).toEqual({ type: "stdio", command: "obscura", args: ["mcp"] });
	});

	test("creates mcp.json when you have none", () => {
		const agentDir = scratch();
		writeMcpServers(join(agentDir, "mcp.json"), planMcpServers(agentDir, none));
		expect(Object.keys(JSON.parse(readFileSync(join(agentDir, "mcp.json"), "utf8")).mcpServers)).toEqual(["chrome-devtools"]);
	});
});

describe("the kit", () => {
	const layers = ["agent", "maintainer"].map(layer => join(import.meta.dir, layer));
	/** The first capture group of `pattern` in every file of both layers. */
	function namedInKit(pattern: RegExp): Set<string> {
		const named = new Set<string>();
		for (const root of layers) {
			for (const rel of new Bun.Glob("**/*").scanSync({ cwd: root, dot: true })) {
				for (const [, name] of readFileSync(join(root, rel), "utf8").matchAll(pattern)) named.add(name);
			}
		}
		return named;
	}

	test("ships every script a kit file tells agents to run from ~/.omp/agent/scripts/", () => {
		const shipped = new Set(layers.flatMap(root => readdirSync(join(root, "scripts"))));
		const named = namedInKit(/\.omp\/agent\/scripts\/([\w-]+(?:\.[\w-]+)*)/g);
		expect([...named].filter(name => !shipped.has(name))).toEqual([]);
	});

	test("ships every agent a kit file tells agents to spawn, beside omp's bundled ones", () => {
		// The agents omp 19.8.12 bundles that kit files name.
		const bundled = ["task", "scout", "reviewer", "sonic"];
		const shipped = new Set([...bundled, ...readdirSync(join(layers[0], "agents")).map(file => file.replace(/\.md$/, ""))]);
		const named = namedInKit(/(?<!\w)agent: \\?"([\w-]+)\\?"/g);
		expect([...named].filter(name => !shipped.has(name))).toEqual([]);
	});

	test("pins the kit scripts' playwright-core to the version omp-agents installs, so they share its Chromium", () => {
		const pinned = JSON.parse(readFileSync(join(import.meta.dir, "..", "..", "package.json"), "utf8")).devDependencies["playwright-core"];
		const scripts = join(import.meta.dir, "agent", "scripts");
		const versions = readdirSync(scripts).flatMap(name => [...readFileSync(join(scripts, name), "utf8").matchAll(/"playwright-core@([^"]+)"/g)].map(match => `${name} ${match[1]}`));
		expect(versions.length).toBeGreaterThan(0);
		expect(versions.filter(entry => !entry.endsWith(` ${pinned}`))).toEqual([]);
	});
});
