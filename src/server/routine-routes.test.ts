import { describe, expect, test } from "bun:test";
import { hookPath, MAX_TRIGGER_DETAIL, newHookToken, type Routine, type TriggerEvent } from "../routines";
import { guardsFor } from "./http";
import { MAX_HOOK_BODY, routineHooks, routineRoutes } from "./routine-routes";
import { webhookEvent } from "./routine-triggers";

const token = newHookToken();
const guards = guardsFor(4317, "t".repeat(43));
const server = { timeout() {} };

/** The routes over routine `r1` with `token`, and the runs they asked for; `refusal` is what starting one answers. */
function hooks(refusal: string | null = null) {
	const started: [string, TriggerEvent][] = [];
	const routes = routineRoutes(guards, {
		hookToken: id => (id === "r1" ? token : null),
		hook: (id, event) => {
			if (refusal === null) started.push([id, event]);
			return refusal;
		},
		report: () => null,
	});
	const post = (path: string, body: string, headers: Record<string, string> = {}): Promise<Response> =>
		Promise.resolve(routes["/api/routines/:id/hook/:token"]!.POST!(new Request(`http://127.0.0.1:4317${path}`, { method: "POST", body, headers: { host: "127.0.0.1:4317", ...headers } }), server));
	return { started, post };
}

describe("a routine's webhook", () => {
	test("a POST with the routine's token starts a run that carries the body, without the dashboard's token", async () => {
		const { started, post } = hooks();
		const response = await post(hookPath("r1", token), "deploy done\nv1.2 is live");
		expect(response.status).toBe(202);
		expect(started).toEqual([["r1", { kind: "webhook", title: "deploy done", detail: "deploy done\nv1.2 is live", url: null }]]);
	});

	test("a wrong token, another routine's id, or no token answers 404 and starts nothing", async () => {
		const { started, post } = hooks();
		expect((await post(hookPath("r1", newHookToken()), "x")).status).toBe(404);
		expect((await post(hookPath("r1", token.slice(1)), "x")).status).toBe(404);
		expect((await post(hookPath("r2", token), "x")).status).toBe(404);
		expect((await post("/api/routines/r1/hook/", "x")).status).toBe(404);
		expect(started).toEqual([]);
	});

	test("a body over the cap answers 413, a host other than the loopback address 403, and a routine that cannot start 409", async () => {
		const { started, post } = hooks();
		expect((await post(hookPath("r1", token), "x".repeat(MAX_HOOK_BODY + 1))).status).toBe(413);
		expect((await post(hookPath("r1", token), "x", { host: "evil.example:4317" })).status).toBe(403);
		expect(started).toEqual([]);
		const off = hooks("This routine is off");
		const response = await off.post(hookPath("r1", token), "x");
		expect(response.status).toBe(409);
		expect(await response.json()).toEqual({ error: "This routine is off" });
	});
});

describe("a run's report", () => {
	const routes = routineRoutes(guards, { hookToken: () => null, hook: () => null, report: (id, at) => (id === "r1" && at === 5 ? { output: "ok\n", reply: "Done." } : null) });
	const get = (query: string, headers: Record<string, string> = { authorization: `Bearer ${"t".repeat(43)}` }): Promise<Response> =>
		Promise.resolve(routes["/api/routines/output"]!.GET!(new Request(`http://127.0.0.1:4317/api/routines/output?${query}`, { headers: { host: "127.0.0.1:4317", ...headers } }), server));

	test("answers what the run's command printed and its session's last reply, 404 for no such run, and 401 without the dashboard's token", async () => {
		const response = await get("id=r1&at=5");
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ output: "ok\n", reply: "Done." });
		expect((await get("id=r1&at=6")).status).toBe(404);
		expect((await get("id=r1&at=5", {})).status).toBe(401);
	});

	test("a run that started a session reads that session's last reply; one that started none has no reply", () => {
		const runs: Routine["runs"] = [
			{ at: 2, outcome: { kind: "started", sessionId: "s1" }, errors: [], triggeredBy: [] },
			{ at: 1, outcome: { kind: "started" }, errors: [], triggeredBy: [] },
		];
		const routine = { id: "r1", runs } as Routine;
		const env = routineHooks({ value: [routine] }, () => true, { hook: async () => {} }, sessionId => (sessionId === "s1" ? "Shipped the fix." : null));
		expect(env.report("r1", 2)).toEqual({ output: null, reply: "Shipped the fix." });
		expect(env.report("r1", 1)).toEqual({ output: null, reply: null });
		expect(env.report("r1", 3)).toBeNull();
	});
});

describe("webhookEvent", () => {
	test("JSON comes pretty-printed under Webhook, text under its first line, and an empty body is just Webhook", () => {
		expect(webhookEvent('{"ref":"main","ok":true}')).toEqual({ kind: "webhook", title: "Webhook", detail: '{\n  "ref": "main",\n  "ok": true\n}', url: null });
		expect(webhookEvent("\n  Build failed  \nstep 3\n")).toEqual({ kind: "webhook", title: "Build failed", detail: "Build failed  \nstep 3", url: null });
		expect(webhookEvent("{not json")).toMatchObject({ title: "{not json", detail: "{not json" });
		expect(webhookEvent("")).toEqual({ kind: "webhook", title: "Webhook", detail: "", url: null });
	});

	test("a long body is cut to the detail a run keeps", () => {
		expect(webhookEvent("x".repeat(MAX_TRIGGER_DETAIL * 2)).detail.length).toBeLessThanOrEqual(MAX_TRIGGER_DETAIL);
	});
});
