import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type OmpInstall, PACKAGE_NAME } from "../omp/resolve";
import { installPackage, OmpPackage } from "./omp-package";

let dir: string;
let logs: { mockRestore(): void }[];
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "omp-package-"));
	logs = [spyOn(console, "log").mockImplementation(() => {}), spyOn(console, "error").mockImplementation(() => {})];
});
afterEach(() => {
	for (const log of logs) log.mockRestore();
	rmSync(dir, { recursive: true, force: true });
});

/** An omp package at 1.0.0 beside a compiled 1.1.0, with patches for 1.1.0, whose steps land in `ran`. */
function fake() {
	const state = { version: "1.0.0", compiled: "1.1.0" as string | null, patched: ["1.1.0"], held: null as string | null, fails: null as "install" | "patch" | null, ran: [] as string[] };
	const step = (name: "install" | "patch") => async (version: string) => {
		state.ran.push(`${name} ${version}`);
		if (state.fails === name) throw new Error("offline");
		if (name === "install") state.version = version;
	};
	const server = () =>
		new OmpPackage({
			locate: (): OmpInstall => ({ packageDir: dir, version: state.version, script: "dist/cli.js", compiled: state.compiled === null ? null : { path: "/bin/omp", version: state.compiled } }),
			patchesFor: version => (state.patched.includes(version) ? [`omp-${version}-a.patch`] : []),
			install: step("install"),
			patch: step("patch"),
			holdsUnattended: () => state.held,
			pendingFile: join(dir, "work", "pending"),
		});
	return { state, server };
}

test("a newer compiled omp with patches installs its package, then patches it, once", async () => {
	const { state, server } = fake();
	const omp = server();
	await Promise.all([omp.tick(), omp.tick()]);
	await omp.tick();
	expect(state.ran).toEqual(["install 1.1.0", "patch 1.1.0"]);
	expect(existsSync(join(dir, "work", "pending"))).toBe(false);
});

test("no patches for the version, equal versions, or no compiled omp runs nothing", async () => {
	for (const change of [{ patched: ["1.0.0"] }, { compiled: "1.0.0" }, { compiled: null }]) {
		const { state, server } = fake();
		Object.assign(state, change);
		await server().tick();
		expect(state.ran).toEqual([]);
	}
});

test("held work runs nothing until it may start", async () => {
	const { state, server } = fake();
	const omp = server();
	state.held = "Memory is short.";
	await omp.tick();
	expect(state.ran).toEqual([]);
	state.held = null;
	await omp.tick();
	expect(state.ran).toEqual(["install 1.1.0", "patch 1.1.0"]);
});

test("a failed install is not tried again until the server restarts or omp moves on", async () => {
	const { state, server } = fake();
	state.fails = "install";
	const omp = server();
	await omp.tick();
	await omp.tick();
	expect(state.ran).toEqual(["install 1.1.0"]);
	state.compiled = "1.2.0";
	state.patched.push("1.2.0");
	await omp.tick();
	expect(state.ran).toEqual(["install 1.1.0", "install 1.2.0"]);
	await server().tick();
	expect(state.ran).toEqual(["install 1.1.0", "install 1.2.0", "install 1.2.0"]);
});

test("a package left installed but unpatched is patched by the next server, without another install", async () => {
	const { state, server } = fake();
	state.fails = "patch";
	const omp = server();
	await omp.tick();
	await omp.tick();
	expect(state.ran).toEqual(["install 1.1.0", "patch 1.1.0"]);
	state.fails = null;
	const next = server();
	await next.tick();
	await next.tick();
	expect(state.ran).toEqual(["install 1.1.0", "patch 1.1.0", "patch 1.1.0"]);
});

test("the install succeeds beside a compiled omp and leaves that file as it was", async () => {
	const manifest = { name: PACKAGE_NAME, version: "1.1.0", bin: { omp: "cli.js" } };
	const source = join(dir, "package");
	mkdirSync(source);
	writeFileSync(join(source, "package.json"), JSON.stringify(manifest));
	writeFileSync(join(source, "cli.js"), "#!/usr/bin/env bun\n");
	const tarball = join(dir, "omp.tgz");
	expect(Bun.spawnSync(["tar", "czf", tarball, "-C", dir, "package"]).exitCode).toBe(0);
	const integrity = `sha512-${new Bun.CryptoHasher("sha512").update(readFileSync(tarball)).digest("base64")}`;
	using registry = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch: request =>
			request.url.endsWith(".tgz")
				? new Response(Bun.file(tarball))
				: Response.json({ name: PACKAGE_NAME, "dist-tags": { latest: "1.1.0" }, versions: { "1.1.0": { ...manifest, dist: { tarball: new URL("/omp.tgz", request.url).href, integrity } } } }),
	});
	const bin = join(dir, "bun", "bin", "omp");
	mkdirSync(join(dir, "bun", "bin"), { recursive: true });
	writeFileSync(bin, "compiled omp");
	const set = { BUN_CONFIG_REGISTRY: registry.url.href, BUN_INSTALL_CACHE_DIR: join(dir, "cache") };
	const before = Object.keys(set).map(name => [name, process.env[name]] as const);
	Object.assign(process.env, set);
	try {
		await installPackage("1.1.0", bin);
	} finally {
		for (const [name, value] of before) {
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		}
	}
	expect(readFileSync(bin, "utf8")).toBe("compiled omp");
	expect(existsSync(join(dir, "bun", "install", "global", "node_modules", PACKAGE_NAME, "cli.js"))).toBe(true);
});

test("a package someone patched by hand after a cut-short run is left alone", async () => {
	const { state, server } = fake();
	state.fails = "patch";
	await server().tick();
	writeFileSync(join(dir, "omp-agents-patches.json"), JSON.stringify({ version: "1.1.0", patches: [], binary: { size: 1, mtimeMs: 1 } }));
	await server().tick();
	expect(state.ran).toEqual(["install 1.1.0", "patch 1.1.0"]);
});
