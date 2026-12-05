import { describe, expect, test } from "bun:test";
import type { ProgramUpdate } from "../shared/program-status";
import { guardsFor } from "./http";
import { MAX_PROGRAM_STATUS_BODY, programStatusRoutes } from "./program-status-routes";
import { ProgramStatuses } from "./program-statuses";

const token = "p".repeat(43);
const guards = guardsFor(4317, "t".repeat(43));
const server = { timeout() {} };
const b64 = (text: string): string => Buffer.from(text, "utf8").toString("base64");

function routes() {
	const statuses = new ProgramStatuses(() => {}, () => 1);
	const reports: ProgramUpdate[] = [];
	const handlers = programStatusRoutes(guards, {
		token,
		report: update => {
			reports.push(update);
			statuses.apply(update);
		},
	});
	const post = (body: string, headers: Record<string, string> = { authorization: `Bearer ${token}` }): Promise<Response> =>
		Promise.resolve(handlers["/api/program-status"]!.POST!(new Request("http://127.0.0.1:4317/api/program-status", { method: "POST", body, headers: { host: "127.0.0.1:4317", ...headers } }), server));
	return { statuses, reports, post };
}

describe("POST /api/program-status", () => {
	test("OSC 7501 pairs or JSON keep the status under its id with 204, and clear removes it", async () => {
		const { statuses, post } = routes();
		expect((await post(`state=blocked:kind=question:id=deploy:app=deployer:msg=${b64("Ship it?")}`)).status).toBe(204);
		expect((await post(JSON.stringify({ id: "ci/web", state: "working", progress: 40, msg: "Building" }))).status).toBe(204);
		expect(statuses.list).toEqual([
			{ id: "deploy", state: "blocked", kind: "question", msg: "Ship it?", app: "deployer", at: 1 },
			{ id: "ci/web", state: "working", progress: 40, msg: "Building", app: null, at: 1 },
		]);
		expect((await post("state=clear:id=deploy")).status).toBe(204);
		expect((await post(JSON.stringify({ id: "ci/web", state: "clear" }))).status).toBe(204);
		expect(statuses.list).toEqual([]);
	});

	test("a wrong or missing token answers 404, another host 403, and a body over the cap 413, keeping nothing", async () => {
		const { reports, post } = routes();
		expect((await post("state=done:id=x", { authorization: `Bearer ${"t".repeat(43)}` })).status).toBe(404);
		expect((await post("state=done:id=x", {})).status).toBe(404);
		expect((await post("state=done:id=x", { authorization: `Bearer ${token}`, host: "evil.example:4317" })).status).toBe(403);
		expect((await post(`state=done:id=x:msg=${"A".repeat(MAX_PROGRAM_STATUS_BODY)}`)).status).toBe(413);
		expect(reports).toEqual([]);
	});

	test("a body without an id, with an invalid report, or bad JSON answers 400", async () => {
		const { reports, post } = routes();
		const response = await post("state=working");
		expect(response.status).toBe(400);
		expect(await response.json()).toMatchObject({ error: expect.stringContaining("id") });
		expect((await post("state=busy:id=x")).status).toBe(400);
		expect((await post("state=done:id=x:msg=not base64!")).status).toBe(400);
		expect((await post("{not json")).status).toBe(400);
		expect((await post(JSON.stringify({ state: "done" }))).status).toBe(400);
		expect(reports).toEqual([]);
	});
});
