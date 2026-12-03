/**
 * Applies `patches/omp-<version>-*.patch` to an omp source checkout at the installed release, runs the tests the patches
 * add or change, builds the bundle and the compiled binary, and installs them over the installed omp, so sessions and
 * the dashboard's module imports both run the patched code:
 *
 *   bun scripts/omp-patch.ts <omp checkout>
 *
 * The checkout must sit clean at tag `v<version>`, the installed package's version. The patched compiled binary goes to
 * `<package>/dist/omp`, which `src/omp/resolve.ts` launches while the stamp this script writes beside it still matches;
 * a compiled `omp` on PATH at the same version is replaced too, so the terminal runs the same patched omp.
 * Every file replaced is copied first under `<data dir>/omp-rollback/<version>-<time>/`, with `rollback.json` listing it
 * and each file added.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { $ } from "bun";
import { dataDir } from "../src/paths";
import { locateOmp, PATCH_STAMP, PATCHED_BINARY, type PatchStamp, readManifest } from "../src/omp/resolve";

const ROOT = join(import.meta.dir, "..");
const PATCHES_DIR = join(ROOT, "patches");

/** Each package's test files a patch adds or changes, keyed by the checkout's package directory, such as `packages/ai`. */
export function patchedTests(patches: string[]): Map<string, string[]> {
	const tests = new Map<string, string[]>();
	for (const patch of patches) {
		for (const [, pkg, file] of patch.matchAll(/^diff --git a\/(packages\/[^/]+)\/(test\/\S+\.test\.ts) /gm)) {
			const files = tests.get(pkg) ?? [];
			if (!files.includes(file)) files.push(file);
			tests.set(pkg, files);
		}
	}
	return tests;
}

/** Writes beside `to` then renames over it, so a running omp keeps its old file rather than seeing it change under it. */
function replace(from: string, to: string): void {
	mkdirSync(dirname(to), { recursive: true });
	const next = `${to}.omp-patch-${process.pid}`;
	copyFileSync(from, next);
	renameSync(next, to);
}

class Rollback {
	readonly #dir: string;
	readonly #replaced: string[] = [];
	readonly #added: string[] = [];

	constructor(dir: string) {
		this.#dir = dir;
	}

	install(from: string, to: string): void {
		if (existsSync(to)) {
			const backup = join(this.#dir, "files", to);
			mkdirSync(dirname(backup), { recursive: true });
			copyFileSync(to, backup);
			this.#replaced.push(to);
		} else {
			this.#added.push(to);
		}
		replace(from, to);
	}

	save(): void {
		mkdirSync(this.#dir, { recursive: true });
		writeFileSync(join(this.#dir, "rollback.json"), `${JSON.stringify({ replaced: this.#replaced, added: this.#added }, null, "\t")}\n`);
	}
}

async function run(command: string[], cwd: string): Promise<void> {
	const proc = Bun.spawn(command, { cwd, stdout: "inherit", stderr: "inherit" });
	if ((await proc.exited) !== 0) throw new Error(`${command.join(" ")} failed in ${cwd}`);
}

/** Puts the release's native addon where a source checkout loads it, from npm, when the checkout has none. */
async function ensureNatives(checkout: string, version: string): Promise<void> {
	const name = `pi_natives.${process.platform}-${process.arch}.node`;
	const target = join(checkout, "packages", "natives", "native", name);
	if (existsSync(target)) return;
	const temp = await mkdtemp(join(tmpdir(), "omp-patch-natives-"));
	await $`npm pack ${`@oh-my-pi/pi-natives-${process.platform}-${process.arch}@${version}`} --silent`.cwd(temp).quiet();
	const tarball = readdirSync(temp).find(file => file.endsWith(".tgz"));
	if (!tarball) throw new Error(`npm pack left no tarball for the ${version} native addon`);
	await $`tar xzf ${tarball}`.cwd(temp).quiet();
	copyFileSync(join(temp, "package", name), target);
}

async function main(): Promise<void> {
	const checkout = process.argv[2];
	if (!checkout) throw new Error("usage: bun scripts/omp-patch.ts <omp checkout>");
	const install = locateOmp();
	const { packageDir, version } = install;
	const names = readdirSync(PATCHES_DIR)
		.filter(file => file.startsWith(`omp-${version}-`) && file.endsWith(".patch"))
		.sort();
	if (names.length === 0) throw new Error(`patches/ has no patch for the installed omp ${version}; port them or install the omp they target`);

	const tag = (await $`git -C ${checkout} describe --exact-match --tags HEAD`.nothrow().quiet().text()).trim();
	if (tag !== `v${version}`) throw new Error(`${checkout} is at ${tag || "no tag"}, not v${version}; check out v${version}`);
	if ((await $`git -C ${checkout} status --porcelain --untracked-files=no`.text()).trim()) throw new Error(`${checkout} has changes; start from a clean v${version}`);

	const patches = names.map(name => readFileSync(join(PATCHES_DIR, name), "utf8"));
	for (const name of names) await run(["git", "apply", join(PATCHES_DIR, name)], checkout);
	await ensureNatives(checkout, version);
	await run(["bun", "install", "--frozen-lockfile"], checkout);
	for (const [pkg, files] of patchedTests(patches)) await run(["bun", "test", ...files], join(checkout, pkg));
	const agentDir = join(checkout, "packages", "coding-agent");
	await run(["bun", "run", "gen:bundle"], agentDir);
	await run(["bun", "run", "build"], agentDir);

	const rollback = new Rollback(join(dataDir, "omp-rollback", `${version}-${Date.now()}`));
	// Old hashed data files stay beside the new ones: a running session loads them by its own names.
	const dist = join(agentDir, "dist");
	for (const file of readdirSync(dist)) {
		// The compiled binary installs as PATCHED_BINARY below, stamped.
		if (file !== "omp" && statSync(join(dist, file)).isFile()) rollback.install(join(dist, file), join(packageDir, "dist", file));
	}
	const nodeModules = dirname(dirname(packageDir));
	// Interpolated, so Bun's shell passes the pathspec to git rather than globbing it against its own cwd.
	const sources = "packages/*/src";
	const changed = await $`git -C ${checkout} diff --name-only v${version} -- ${sources}`.text();
	const added = await $`git -C ${checkout} ls-files --others --exclude-standard -- ${sources}`.text();
	for (const file of `${changed}\n${added}`.split("\n").filter(Boolean)) {
		const [, dir, rest] = file.match(/^(packages\/[^/]+)\/(src\/.+)$/) ?? [];
		if (!dir || !rest) continue;
		const name = readManifest(join(checkout, dir, "package.json")).name;
		if (typeof name !== "string" || !existsSync(join(nodeModules, name))) throw new Error(`${file} belongs to ${String(name)}, which is not installed beside ${packageDir}`);
		rollback.install(join(checkout, file), join(nodeModules, name, rest));
	}
	const binary = join(packageDir, PATCHED_BINARY);
	rollback.install(join(dist, "omp"), binary);
	if (install.compiled?.version === version) rollback.install(join(dist, "omp"), install.compiled.path);
	rollback.save();

	const built = statSync(binary);
	const stamp: PatchStamp = { version, patches: names, binary: { size: built.size, mtimeMs: built.mtimeMs } };
	writeFileSync(join(packageDir, PATCH_STAMP), `${JSON.stringify(stamp, null, "\t")}\n`);
	console.log(`omp ${version} patched with ${names.length} patches; restart omp's daemon and the dashboard, then each running session, to load them`);
}

if (import.meta.main) await main();
