import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { StudioFrame, StudioList } from "../shared/studio";
import { guardsFor } from "./http";
import { routeKit } from "./route-kit";
import { studioDir, studioRoutes } from "./studio-routes";

const token = "t".repeat(43);
const guards = guardsFor(4317, token);
const root = mkdtempSync(join(tmpdir(), "omp-studio-routes-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const sessionFile = join(root, "main.jsonl");
const routes = studioRoutes(routeKit(guards), { sessionFileOf: id => (id === "main" ? sessionFile : null) });
const server = { timeout() {} };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const headers = { host: "127.0.0.1:4317", origin: "http://127.0.0.1:4317", authorization: `Bearer ${token}` };

async function call(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<Response> {
	const init: RequestInit = body === undefined ? { method, headers } : { method, headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) };
	const req = new Request(`http://127.0.0.1:4317${path}`, init);
	return routes[new URL(req.url).pathname]![method]!(req, server);
}

const list = async (): Promise<StudioList> => (await call("GET", "/api/studio?session=main")).json();

async function capture(title: string): Promise<StudioFrame> {
	const response = await call("POST", "/api/studio/capture?session=main", { png: PNG.toString("base64"), url: "http://localhost:5173/users", title, size: { width: 1440, height: 900 } });
	expect(response.status).toBe(200);
	return response.json();
}

function writeTake(frame: StudioFrame, file: string, html: string): void {
	writeFileSync(join(studioDir(sessionFile), frame.id, "takes", file), html);
}

describe("studio routes", () => {
	test("a capture becomes a frame whose takes list in number order, named by their first title", async () => {
		const frame = await capture("Users");
		expect(readFileSync(join(studioDir(sessionFile), frame.id, "capture.png"))).toEqual(PNG);
		writeTake(frame, "10-split-view.html", "<html><head><title>Split &amp; view</title></head></html>");
		writeTake(frame, "2-cards.html", "<title>Cards</title><title>Not this</title>");
		writeTake(frame, "1-clean-table.html", "<p>no title</p>");
		writeTake(frame, "notes.txt", "not a take");
		const { dir, frames } = await list();
		expect(dir).toBe(studioDir(sessionFile));
		const listed = frames.find(each => each.id === frame.id)!;
		expect(listed.takes.map(take => [take.file, take.name])).toEqual([
			["1-clean-table.html", "Clean table"],
			["2-cards.html", "Cards"],
			["10-split-view.html", "Split & view"],
		]);
		expect(listed.state).toEqual({ kept: null, dropped: [] });
	});

	test("a take titled like the captured page is named by its slug", async () => {
		const frame = await capture("Orders · Acme Shop");
		writeTake(frame, "1-calm-table.html", "<title>Orders  ·  Acme Shop</title>");
		writeTake(frame, "2-order-cards.html", "<title>orders · acme shop</title>");
		writeTake(frame, "3-dense-ops.html", "<title>Dense ops</title>");
		const listed = (await list()).frames.find(each => each.id === frame.id)!;
		expect(listed.takes.map(take => take.name)).toEqual(["Calm table", "Order cards", "Dense ops"]);
	});

	test("frames list newest first, and a folder without its frame.json is none", async () => {
		const newer = await capture("Newer");
		const older = await capture("Older");
		const facts = join(studioDir(sessionFile), older.id, "frame.json");
		writeFileSync(facts, JSON.stringify({ ...JSON.parse(readFileSync(facts, "utf8")), capturedAt: newer.capturedAt - 60_000 }));
		mkdirSync(join(studioDir(sessionFile), "stray"), { recursive: true });
		const ids = (await list()).frames.map(frame => frame.id);
		expect(ids.indexOf(newer.id)).toBeLessThan(ids.indexOf(older.id));
		expect(ids).not.toContain("stray");
	});

	test("a capture that is no PNG, or with no size, is refused and writes nothing", async () => {
		const before = (await list()).frames.length;
		expect((await call("POST", "/api/studio/capture?session=main", { png: Buffer.from("<svg/>").toString("base64"), url: "x", title: "x", size: { width: 10, height: 10 } })).status).toBe(400);
		expect((await call("POST", "/api/studio/capture?session=main", { png: PNG.toString("base64"), url: "x", title: "x", size: { width: 0, height: 10 } })).status).toBe(400);
		expect((await list()).frames.length).toBe(before);
	});

	test("the state saved is what the next list reads, without repeated drops", async () => {
		const frame = await capture("State");
		const saved = await call("PUT", `/api/studio/state?session=main&frame=${frame.id}`, { kept: "2-cards.html", dropped: ["1-a.html", "1-a.html"] });
		expect(await saved.json()).toEqual({ kept: "2-cards.html", dropped: ["1-a.html"] });
		expect((await list()).frames.find(each => each.id === frame.id)!.state).toEqual({ kept: "2-cards.html", dropped: ["1-a.html"] });
		expect((await call("PUT", `/api/studio/state?session=main&frame=${frame.id}`, { kept: "../x.html", dropped: [] })).status).toBe(400);
		expect((await call("PUT", "/api/studio/state?session=main&frame=no-such-frame", { kept: null, dropped: [] })).status).toBe(404);
		expect(existsSync(join(studioDir(sessionFile), "no-such-frame"))).toBe(false);
	});

	test("a take serves in the artifact sandbox, never cached, and only with the media key", async () => {
		const frame = await capture("Serve");
		writeTake(frame, "1-cards.html", "<title>Cards</title>");
		const path = `/api/studio/take?session=main&frame=${frame.id}&take=1-cards.html`;
		const plain = new Request(`http://127.0.0.1:4317${path}`, { headers: { host: "127.0.0.1:4317" } });
		expect((await routes["/api/studio/take"]!.GET!(plain, server)).status).toBe(401);
		const response = await call("GET", path);
		expect(response.status).toBe(200);
		const html = await response.text();
		// The take guest follows the take's own page, so Point can pick in it.
		expect(html).toStartWith("<title>Cards</title>\n<script>");
		expect(html).toContain("omp-agents:studio-point");
		expect(html.match(/<\/script>/g)).toHaveLength(1);
		expect(response.headers.get("content-security-policy")).toStartWith("sandbox allow-scripts");
		expect(response.headers.get("cache-control")).toBe("no-store");
		expect((await call("GET", `/api/studio/take?session=main&frame=${frame.id}&take=9-missing.html`)).status).toBe(404);
	});

	test("no path leaves the Studio's folder", async () => {
		const frame = await capture("Escape");
		writeFileSync(join(root, "secret.html"), "secret");
		for (const take of ["../../../secret.html", "..%2F..%2Fsecret.html", "/etc/passwd", "1-a/../../x.html"]) {
			expect((await call("GET", `/api/studio/take?session=main&frame=${frame.id}&take=${take}`)).status).toBe(400);
		}
		for (const id of ["..", "../main", ".", "a/b"]) {
			expect((await call("GET", `/api/studio/capture?session=main&frame=${encodeURIComponent(id)}`)).status).toBe(400);
			expect((await call("PUT", `/api/studio/state?session=main&frame=${encodeURIComponent(id)}`, { kept: null, dropped: [] })).status).toBe(400);
		}
		expect((await call("GET", "/api/studio?session=other")).status).toBe(404);
	});

	test("a rename shows the frame's new name, keeps its page title for the prompts and take names, and refuses a blank one", async () => {
		const frame = await capture("Orders · Acme Shop");
		writeTake(frame, "1-calm-table.html", "<title>Orders · Acme Shop</title>");
		const path = `/api/studio/frame?session=main&frame=${frame.id}`;
		expect((await call("PUT", path, { name: "  Orders, wide  " })).status).toBe(200);
		const listed = (await list()).frames.find(each => each.id === frame.id)!;
		expect([listed.name, listed.title, listed.takes[0]!.name]).toEqual(["Orders, wide", "Orders · Acme Shop", "Calm table"]);
		for (const body of [{ name: "  " }, { name: "x".repeat(201) }, { title: "x" }]) expect((await call("PUT", path, body)).status).toBe(400);
		expect((await list()).frames.find(each => each.id === frame.id)!.name).toBe("Orders, wide");
		expect((await call("PUT", "/api/studio/frame?session=main&frame=no-such-frame", { name: "x" })).status).toBe(404);
		expect(existsSync(join(studioDir(sessionFile), "no-such-frame"))).toBe(false);
	});

	test("a delete removes the frame's folder and nothing outside it", async () => {
		const frame = await capture("Doomed");
		writeTake(frame, "1-a.html", "<title>A</title>");
		const path = `/api/studio/frame?session=main&frame=${frame.id}`;
		expect(await (await call("DELETE", path, {})).json()).toEqual({ deleted: true });
		expect(existsSync(join(studioDir(sessionFile), frame.id))).toBe(false);
		expect((await list()).frames.map(each => each.id)).not.toContain(frame.id);
		expect((await call("DELETE", path, {})).status).toBe(404);
	});

	test("a delete refuses what is no frame: a path out, a folder without frame.json, a link to a frame elsewhere", async () => {
		const outside = join(root, "outside-frame");
		mkdirSync(outside, { recursive: true });
		writeFileSync(join(outside, "frame.json"), JSON.stringify({ title: "x", url: "x", capturedAt: 1, size: { width: 10, height: 10 } }));
		// A junction, which Windows lets anyone make where it refuses a symlink without Developer Mode; elsewhere the type is ignored.
		symlinkSync(outside, join(studioDir(sessionFile), "linked"), "junction");
		mkdirSync(join(studioDir(sessionFile), "bare"), { recursive: true });
		for (const id of ["linked", "bare"]) expect((await call("DELETE", `/api/studio/frame?session=main&frame=${id}`, {})).status).toBe(404);
		for (const id of ["..", "../main", "."]) expect((await call("DELETE", `/api/studio/frame?session=main&frame=${encodeURIComponent(id)}`, {})).status).toBe(400);
		expect(existsSync(join(outside, "frame.json"))).toBe(true);
		expect(existsSync(join(studioDir(sessionFile), "bare"))).toBe(true);
		expect(existsSync(studioDir(sessionFile))).toBe(true);
	});
});
