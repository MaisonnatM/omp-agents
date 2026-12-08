import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { StudioFrame } from "../shared/studio";
import { emptySample, type StudioStyleView } from "../shared/studio-style";
import { guardsFor } from "./http";
import { routeKit } from "./route-kit";
import { studioDir, studioRoutes } from "./studio-routes";
import { studioStyleRoutes } from "./studio-style-routes";

const token = "t".repeat(43);
const root = mkdtempSync(join(tmpdir(), "omp-studio-style-routes-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const sessionFile = join(root, "main.jsonl");
const env = { sessionFileOf: (id: string) => (id === "main" ? sessionFile : null) };
const kit = routeKit(guardsFor(4317, token));
const routes = { ...studioRoutes(kit, env), ...studioStyleRoutes(kit, env) };
const headers = { host: "127.0.0.1:4317", origin: "http://127.0.0.1:4317", authorization: `Bearer ${token}` };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);

async function call(method: "GET" | "POST" | "PUT", path: string, body?: unknown): Promise<Response> {
	const init: RequestInit = body === undefined ? { method, headers } : { method, headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) };
	const req = new Request(`http://127.0.0.1:4317${path}`, init);
	return routes[new URL(req.url).pathname]![method]!(req, { timeout() {} });
}

const guide = async (): Promise<string | null> => ((await (await call("GET", "/api/studio/style?session=main")).json()) as StudioStyleView).markdown;

test("the style guide learns a page, keeps the user's edit, and learns each take as it is kept", async () => {
	expect(await guide()).toBeNull();

	const learned = await call("POST", "/api/studio/style/learn?session=main", { ...emptySample(), colors: [{ value: "#111827", note: "text" }, { value: "#ffffff", note: "background" }] });
	expect(learned.status).toBe(200);
	const first = (await guide())!;
	expect(first).toContain("## Colors\n- #111827 (text)\n- #ffffff (background)\n");

	// The user deletes the white and adds a rule; the next capture brings white again, which stays deleted.
	const edited = `${first.replace("- #ffffff (background)\n", "")}\nNo gradients.\n`;
	expect((await call("PUT", "/api/studio/style?session=main", { markdown: edited })).status).toBe(200);
	await call("POST", "/api/studio/style/learn?session=main", { ...emptySample(), colors: [{ value: "#ffffff" }], radii: [{ value: "8px" }] });
	expect(await guide()).toBe(`${edited.replace(/\n+$/, "")}\n\n## Corner radius\n- 8px\n`);

	// Keeping a take learns its CSS; keeping it again learns nothing new.
	const frame = (await (await call("POST", "/api/studio/capture?session=main", { png: PNG.toString("base64"), url: "http://localhost:5173/", title: "Home", size: { width: 1280, height: 800 } })).json()) as StudioFrame;
	writeFileSync(join(studioDir(sessionFile), frame.id, "takes", "1-cards.html"), "<title>Cards</title><style>.card { border-radius: 12px; color: #2563eb; }</style>");
	const keep = (kept: string | null) => call("PUT", `/api/studio/state?session=main&frame=${frame.id}`, { kept, dropped: [] });
	expect((await keep("1-cards.html")).status).toBe(200);
	const afterKeep = (await guide())!;
	expect(afterKeep).toContain('- #2563eb (kept take "Cards")');
	expect(afterKeep).toContain('- 12px (kept take "Cards")');
	expect(afterKeep).toContain("No gradients.");
	await keep(null);
	await keep("1-cards.html");
	expect(await guide()).toBe(afterKeep);

	// Keeping a take whose file is not there yet still saves the state.
	expect((await keep("2-missing.html")).status).toBe(200);
});

test("the style routes refuse a session they do not know and a body that is no sample or guide", async () => {
	expect((await call("GET", "/api/studio/style?session=other")).status).toBe(404);
	expect((await call("POST", "/api/studio/style/learn?session=main", { colors: "red" })).status).toBe(400);
	expect((await call("POST", "/api/studio/style/learn?session=main", { ...emptySample(), colors: [{ value: "a\nb" }] })).status).toBe(400);
	expect((await call("PUT", "/api/studio/style?session=main", { markdown: 3 })).status).toBe(400);
	expect((await call("PUT", "/api/studio/style?session=main", { markdown: "x".repeat(100_001) })).status).toBe(400);
});
