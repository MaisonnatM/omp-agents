import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OmpInstall } from "../omp/resolve";
import { OmpPackage } from "./omp-package";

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

test("a package someone patched by hand after a cut-short run is left alone", async () => {
	const { state, server } = fake();
	state.fails = "patch";
	await server().tick();
	writeFileSync(join(dir, "omp-agents-patches.json"), JSON.stringify({ version: "1.1.0", patches: [], binary: { size: 1, mtimeMs: 1 } }));
	await server().tick();
	expect(state.ran).toEqual(["install 1.1.0", "patch 1.1.0"]);
});
