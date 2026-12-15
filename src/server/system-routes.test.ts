/** What a server says of its own computer: its facts, and the folders of a directory, which a paired laptop reads. */
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { parseMachineFacts, SYSTEM_FACTS_PATH } from "../shared/machines";
import { DIRECTORIES_PATH } from "../shared/workspaces";
import { guardsFor } from "./http";
import { routeKit } from "./route-kit";
import { versionIn } from "./system-facts";
import { systemRoutes } from "./system-routes";

const TOKEN = "main-token";
const LOCAL = "127.0.0.1:4317";
/** The server a handler is passed, which these routes never use. */
const server = { timeout: () => {} };
const routes = systemRoutes(routeKit(guardsFor(4317, TOKEN)));

const read = (route: string, query = "") => routes[route]!.GET!(new Request(`http://${LOCAL}${route}${query}`, { headers: { host: LOCAL, authorization: `Bearer ${TOKEN}` } }), server);
const listing = (path: string) => read(DIRECTORIES_PATH, `?${new URLSearchParams({ path })}`);

test("a directory lists only the folders directly inside it, a link to a folder included, sorted whatever their case", async () => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "directories-")));
	for (const name of ["beta", "Alpha", "gamma"]) mkdirSync(join(dir, name));
	mkdirSync(join(dir, "beta", "inner"));
	writeFileSync(join(dir, "notes.txt"), "");
	symlinkSync(join(dir, "gamma"), join(dir, "delta"));
	symlinkSync(join(dir, "notes.txt"), join(dir, "file-link"));
	const answer = await listing(`${dir}/./beta/..`);
	expect(answer.status).toBe(200);
	expect(await answer.json()).toEqual({ path: dir, entries: ["Alpha", "beta", "delta", "gamma"].map(name => ({ name, path: join(dir, name) })) });
});

test("no path and ~ list the home directory, and ~/ names a folder under it", async () => {
	expect((await (await read(DIRECTORIES_PATH)).json()).path).toBe(homedir());
	expect((await (await listing("~")).json()).path).toBe(homedir());
	expect((await (await listing("~/")).json()).path).toBe(homedir());
});

test("a relative path, a file, and a missing directory are refused", async () => {
	const dir = mkdtempSync(join(tmpdir(), "directories-"));
	writeFileSync(join(dir, "notes.txt"), "");
	expect((await listing("code")).status).toBe(400);
	const file = await listing(join(dir, "notes.txt"));
	expect(file.status).toBe(400);
	expect((await file.json()).error).toBe(`${join(dir, "notes.txt")} is not a directory.`);
	expect((await listing(join(dir, "missing"))).status).toBe(400);
});

test("a request without the token reads nothing", async () => {
	const answer = await routes[DIRECTORIES_PATH]!.GET!(new Request(`http://${LOCAL}${DIRECTORIES_PATH}`, { headers: { host: LOCAL } }), server);
	expect(answer.status).toBe(401);
});

test("the facts name this computer's system and every tool", async () => {
	const facts = parseMachineFacts(await (await read(SYSTEM_FACTS_PATH)).json());
	expect(facts?.os).toBe(process.platform === "darwin" ? "mac" : process.platform === "win32" ? "windows" : "linux");
	expect(facts?.tools.find(fact => fact.tool === "bun")?.version).toBe(Bun.version);
});

test("a tool's version is the first dotted number its --version prints", () => {
	expect(versionIn("git version 2.47.1")).toBe("2.47.1");
	expect(versionIn("git version 2.39.5 (Apple Git-154)")).toBe("2.39.5");
	expect(versionIn("gh version 2.63.0 (2024-11-27)\nhttps://github.com/cli/cli/releases/tag/v2.63.0")).toBe("2.63.0");
	expect(versionIn("1.3.4")).toBe("1.3.4");
	expect(versionIn("v22.1.0")).toBe("22.1.0");
	expect(versionIn("Python 3.13.0")).toBe("3.13.0");
	expect(versionIn("1.76.6\n  tailscale commit: 1a2b3c\n  go version: go1.23.2")).toBe("1.76.6");
	expect(versionIn("some-tool, no version")).toBe("");
});
