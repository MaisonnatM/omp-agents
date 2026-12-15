import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { $ } from "bun";
import { AppFreshness, bundleSources, changesApp, headOf } from "./app-build";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function scratch(): string {
	const dir = mkdtempSync(join(tmpdir(), "omp-app-build-"));
	dirs.push(dir);
	return dir;
}

/** A checkout with the app's sources and a server file, committed once. */
async function checkout(): Promise<string> {
	const repo = scratch();
	await $`git init -q -b main ${repo}`.quiet();
	await commit(repo, { "desktop/main.ts": "1", "src/shared/startup.ts": "1", "src/server/routes.ts": "1" });
	return repo;
}

async function commit(repo: string, files: Record<string, string>): Promise<string> {
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(repo, path)), { recursive: true });
		writeFileSync(join(repo, path), text);
	}
	await $`git -C ${repo} add -A`.quiet();
	await $`git -C ${repo} -c user.name=t -c user.email=t@t commit -q -m change`.quiet();
	return (await headOf(repo)) ?? "";
}

const SOURCES: ReadonlySet<string> = new Set(["desktop/main.ts", "src/shared/startup.ts"]);

describe("changesApp", () => {
	test("counts the app's directory but its tests, and the files its bundle was built from", () => {
		expect(changesApp("desktop/launch.ts", SOURCES)).toBe(true);
		expect(changesApp("desktop/app-build.test.ts", SOURCES)).toBe(false);
		expect(changesApp("src/shared/startup.ts", SOURCES)).toBe(true);
		expect(changesApp("src/server/routes.ts", SOURCES)).toBe(false);
	});

	test("counts every file when the bundle's sources are unknown", () => {
		expect(changesApp("src/server/routes.ts", null)).toBe(true);
	});
});

describe("bundleSources", () => {
	test("reads the checkout's inputs of the build's metafile, relative to the checkout, without packages", async () => {
		const repo = scratch();
		const desktop = join(repo, "desktop");
		mkdirSync(desktop);
		const metafile = join(desktop, "meta.json");
		writeFileSync(metafile, JSON.stringify({ inputs: { "main.ts": {}, "../src/shared/startup.ts": {}, "node_modules/electron-updater/out/main.js": {}, "../../elsewhere.ts": {} } }));
		expect(await bundleSources(metafile, desktop, repo)).toEqual(new Set(["desktop/main.ts", "src/shared/startup.ts"]));
	});

	test("answers null without a metafile", async () => {
		const repo = scratch();
		expect(await bundleSources(join(repo, "meta.json"), repo, repo)).toBeNull();
	});
});

describe("AppFreshness", () => {
	test("stays current while the checkout holds the commit the app launched on", async () => {
		const repo = await checkout();
		const freshness = new AppFreshness(repo, (await headOf(repo)) ?? "", SOURCES);
		expect(await freshness.check()).toBeNull();
		expect(freshness.outdated).toBeNull();
	});

	test("stays current after commits that change only the server", async () => {
		const repo = await checkout();
		const freshness = new AppFreshness(repo, (await headOf(repo)) ?? "", SOURCES);
		await commit(repo, { "src/server/routes.ts": "2" });
		expect(await freshness.check()).toBeNull();
		expect(freshness.outdated).toBeNull();
	});

	test("tells a commit that changed the app once, and keeps it outdated", async () => {
		const repo = await checkout();
		const freshness = new AppFreshness(repo, (await headOf(repo)) ?? "", SOURCES);
		const head = await commit(repo, { "src/shared/startup.ts": "2" });
		expect(await freshness.check()).toBe(head);
		expect(await freshness.check()).toBeNull();
		expect(freshness.outdated).toBe(head);
		const next = await commit(repo, { "src/server/routes.ts": "2" });
		expect(await freshness.check()).toBe(next);
	});

	test("is current again once the checkout goes back to the commit the app launched on", async () => {
		const repo = await checkout();
		const built = (await headOf(repo)) ?? "";
		const freshness = new AppFreshness(repo, built, SOURCES);
		await commit(repo, { "desktop/main.ts": "2" });
		expect(await freshness.check()).not.toBeNull();
		await $`git -C ${repo} reset -q --hard ${built}`.quiet();
		expect(await freshness.check()).toBeNull();
		expect(freshness.outdated).toBeNull();
	});

	test("counts a launch commit git no longer knows as a change", async () => {
		const repo = await checkout();
		const freshness = new AppFreshness(repo, "0".repeat(40), SOURCES);
		expect(await freshness.check()).toBe((await headOf(repo)) ?? "");
	});
});
