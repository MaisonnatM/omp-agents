import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { StudioNitpick, StudioReview } from "../shared/studio-nitpicks";
import { guardsFor } from "./http";
import { routeKit } from "./route-kit";
import { studioNitpickRoutes } from "./studio-nitpick-routes";
import { studioDir } from "./studio-routes";

const token = "t".repeat(43);
const root = mkdtempSync(join(tmpdir(), "omp-studio-nitpicks-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const sessionFile = join(root, "main.jsonl");
const routes = studioNitpickRoutes(routeKit(guardsFor(4317, token)), { sessionFileOf: id => (id === "main" ? sessionFile : null) });
const server = { timeout() {} };
const headers = { host: "127.0.0.1:4317", origin: "http://127.0.0.1:4317", authorization: `Bearer ${token}` };

async function call(method: "GET" | "POST", path: string, body?: unknown): Promise<Response> {
	const init: RequestInit = body === undefined ? { method, headers } : { method, headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) };
	const req = new Request(`http://127.0.0.1:4317${path}`, init);
	return routes[new URL(req.url).pathname]![method]!(req, server);
}

const TAKE = '<title>Cards</title><div class="gap-2"><h1>Users</h1><button>Add</button></div>';
const NITPICKS: StudioNitpick[] = [
	{ title: "More room", why: "Cramped", before: 'class="gap-2"', after: 'class="gap-4"' },
	{ title: "Name the action", why: "Vague", before: "<button>Add</button>", after: "<button>Add user</button>" },
	{ title: "Gone", why: "Text not in the take", before: "<table>", after: "<ul>" },
];

let frames = 0;
/** A frame folder holding take `1-cards.html` and, unless `nitpicks` is null, its review; answers the take's query and path. */
function frameWithTake(nitpicks: unknown = { nitpicks: NITPICKS }): { query: string; take: string; review: string } {
	const id = `frame-${++frames}`;
	const takes = join(studioDir(sessionFile), id, "takes");
	mkdirSync(takes, { recursive: true });
	writeFileSync(join(takes, "1-cards.html"), TAKE);
	if (nitpicks !== null) writeFileSync(join(takes, "1-cards.nitpicks.json"), typeof nitpicks === "string" ? nitpicks : JSON.stringify(nitpicks));
	return { query: `session=main&frame=${id}&take=1-cards.html`, take: join(takes, "1-cards.html"), review: join(takes, "1-cards.nitpicks.json") };
}

const read = async (query: string): Promise<StudioReview | null> => (await call("GET", `/api/studio/nitpicks?${query}`)).json();
const decide = async (query: string, action: string, ids: number[]): Promise<StudioReview> => {
	const response = await call("POST", `/api/studio/nitpicks?${query}`, { action, ids });
	expect(response.status).toBe(200);
	return response.json();
};
const statuses = (review: StudioReview): [string | undefined, boolean][] => review.nitpicks.map(nitpick => [nitpick.decision, nitpick.applies]);

describe("studio nitpick routes", () => {
	test("a take with no review reads null; a review lists each nitpick against the take as it is now", async () => {
		expect(await read(frameWithTake(null).query)).toBeNull();
		const review = (await read(frameWithTake().query))!;
		expect(review.nitpicks.map(nitpick => [nitpick.id, nitpick.title, nitpick.applies])).toEqual([
			[0, "More room", true],
			[1, "Name the action", true],
			[2, "Gone", false],
		]);
		expect(review.reviewedAt).toBeGreaterThan(0);
	});

	test("Accept applies the patch to the take and records it; Undo puts the take back", async () => {
		const { query, take, review } = frameWithTake();
		const accepted = await decide(query, "accept", [0]);
		expect(readFileSync(take, "utf8")).toBe(TAKE.replace('class="gap-2"', 'class="gap-4"'));
		expect(statuses(accepted)[0]).toEqual(["accepted", true]);
		expect(JSON.parse(readFileSync(review, "utf8")).nitpicks[0].decision).toBe("accepted");
		const undone = await decide(query, "undo", [0]);
		expect(readFileSync(take, "utf8")).toBe(TAKE);
		expect(statuses(undone)[0]).toEqual([undefined, true]);
	});

	test("Accept all applies every patch that still applies, skips an outdated one, and Undo all restores the take exactly", async () => {
		const { query, take } = frameWithTake();
		const all = await decide(query, "accept", [0, 1, 2]);
		expect(readFileSync(take, "utf8")).toBe('<title>Cards</title><div class="gap-4"><h1>Users</h1><button>Add user</button></div>');
		expect(statuses(all)).toEqual([["accepted", true], ["accepted", true], [undefined, false]]);
		await decide(query, "undo", [1, 0]);
		expect(readFileSync(take, "utf8")).toBe(TAKE);
		expect(readdirSync(join(take, "..")).sort()).toEqual(["1-cards.html", "1-cards.nitpicks.json"]);
	});

	test("once the take changes under a nitpick, it is outdated and Accept leaves the take as it is", async () => {
		const { query, take } = frameWithTake();
		writeFileSync(take, TAKE.replace("<button>Add</button>", "<button>Create</button>"));
		const review = await decide(query, "accept", [1]);
		expect(statuses(review)[1]).toEqual([undefined, false]);
		expect(readFileSync(take, "utf8")).toContain("<button>Create</button>");
		expect((await call("GET", `/api/studio/nitpick?${query}&nitpick=1&side=after`)).status).toBe(409);
	});

	test("Dismiss and Restore change no take", async () => {
		const { query, take } = frameWithTake();
		expect(statuses(await decide(query, "dismiss", [0]))[0]).toEqual(["dismissed", true]);
		expect(statuses(await decide(query, "accept", [0]))[0]).toEqual(["accepted", true]);
		await decide(query, "undo", [0]);
		await decide(query, "dismiss", [0]);
		expect(statuses(await decide(query, "restore", [0]))[0]).toEqual([undefined, true]);
		expect(readFileSync(take, "utf8")).toBe(TAKE);
	});

	test("two Accepts at once both land on the take", async () => {
		const { query, take } = frameWithTake();
		await Promise.all([decide(query, "accept", [0]), decide(query, "accept", [1])]);
		expect(readFileSync(take, "utf8")).toBe('<title>Cards</title><div class="gap-4"><h1>Users</h1><button>Add user</button></div>');
	});

	test("the preview serves the take without and with a nitpick, in the artifact sandbox", async () => {
		const { query } = frameWithTake();
		const after = await call("GET", `/api/studio/nitpick?${query}&nitpick=0&side=after`);
		expect(await after.text()).toBe(TAKE.replace("gap-2", "gap-4"));
		expect(after.headers.get("content-security-policy")).toStartWith("sandbox allow-scripts");
		await decide(query, "accept", [0]);
		expect(await (await call("GET", `/api/studio/nitpick?${query}&nitpick=0&side=before`)).text()).toBe(TAKE);
		expect((await call("GET", `/api/studio/nitpick?${query}&nitpick=9&side=after`)).status).toBe(404);
		expect((await call("GET", `/api/studio/nitpick?${query}&nitpick=0&side=sideways`)).status).toBe(400);
	});

	test("a review file that is no review is refused, and no path leaves the frame's takes folder", async () => {
		expect((await call("GET", `/api/studio/nitpicks?${frameWithTake("{not json").query}`)).status).toBe(422);
		expect((await call("GET", `/api/studio/nitpicks?${frameWithTake({ nitpicks: [{ title: "x", why: "", before: "", after: "y" }] }).query}`)).status).toBe(422);
		const { query } = frameWithTake();
		const frame = new URLSearchParams(query).get("frame");
		for (const take of ["../../main.jsonl", "..%2Fsecret.html", "1-cards.nitpicks.json", "/etc/passwd"]) {
			expect((await call("GET", `/api/studio/nitpicks?session=main&frame=${frame}&take=${take}`)).status).toBe(400);
			expect((await call("POST", `/api/studio/nitpicks?session=main&frame=${frame}&take=${take}`, { action: "accept", ids: [0] })).status).toBe(400);
		}
		expect((await call("GET", "/api/studio/nitpicks?session=main&frame=..&take=1-cards.html")).status).toBe(400);
		expect((await call("POST", `/api/studio/nitpicks?${query}`, { action: "rewrite", ids: [0] })).status).toBe(400);
		expect((await call("POST", `/api/studio/nitpicks?${query}`, { action: "accept", ids: [-1] })).status).toBe(400);
		expect(existsSync(join(root, "secret.html"))).toBe(false);
	});
});
