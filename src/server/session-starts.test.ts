import { describe, expect, test } from "bun:test";
import type { Project, ProjectList } from "../shared/projects";
import type { NewSessionRequest, UserAnswer, UserRequest } from "../shared/sessions";
import { SessionStarts } from "./session-starts";

/** A start tool called by session `i1`, whose user answers `reply` to the card; `asked` holds each card, `started` each start, and a prompt of "fail" does not start. */
function setup(reply: (request: UserRequest) => UserAnswer, projects: Project[] = [], running: string[] = []) {
	const asked: UserRequest[] = [];
	const remote: { machineId: string; request: NewSessionRequest }[] = [];
	const workspaces = [{ cwd: "C:\\code\\app", cwdDisplay: "~\\code\\app" }];
	const started: NewSessionRequest[] = [];
	const list: ProjectList = { projects };
	const starts = new SessionStarts({
		session: instanceId => ({ sessionId: `s-${instanceId}`, ask: async request => (asked.push(request), reply(request)) }),
		start: async request => {
			if (request.prompt === "fail") return { ok: false, error: "The directory does not exist." } as never;
			started.push(request);
			return { ok: true, instanceId: `n${started.length}`, workspace: request.cwd, prompt: null };
		},
		projects: () => list,
		running: () => new Set(running),
		machines: {
			list: () => [
				{ id: "pc", name: "Gaming PC", state: { kind: "online" }, workspaces },
				{ id: "studio", name: "Studio", state: { kind: "offline", lastSeenAt: null }, workspaces },
			],
			start: async (request, machineId) => {
				if (request.prompt === "drop") throw new Error("Gaming PC is offline");
				remote.push({ machineId, request });
				return { ok: true, sessionId: request.prompt === "unlisted" ? null : "s-pc" };
			},
		},
	});
	const call = (sessions: unknown) => starts.join("i1").rpc.tools[0]!.execute({ sessions }, { toolCallId: "c1", signal: new AbortController().signal });
	return { call, asked, started, remote };
}

const proposal = (title: string, prompt = `Do ${title}`) => ({ title, cwd: "~/code/app", branch: `feat/${title}`, prompt, projectId: null, stepIds: [] });
const ticks = (...selected: string[]): UserAnswer => ({ kind: "ask", answers: [{ id: "sessions", selected, custom: null }] });

describe("the start_sessions tool", () => {
	test("starts only the sessions the user ticks, on their branches, and links them", async () => {
		const { call, asked, started } = setup(() => ticks("api", "web"));
		const answer = await call([proposal("api"), proposal("web"), proposal("docs")]);
		expect(asked[0]).toMatchObject({ title: "Start 3 sessions?", kind: "ask" });
		expect(started.map(request => [request.cwd, request.branch, request.prompt])).toEqual([
			["~/code/app", { kind: "work", name: "feat/api" }, "Do api"],
			["~/code/app", { kind: "work", name: "feat/web" }, "Do web"],
		]);
		expect(answer).toContain("[api](#session/s-n1)");
		expect(answer).toContain("The user left out: docs");
	});

	test("starts nothing when the user cancels or ticks none", async () => {
		for (const reply of [{ kind: "cancel" } as const, ticks()]) {
			const { call, started } = setup(() => reply);
			expect(await call([proposal("api")])).toStartWith("The user started none of the sessions.");
			expect(started).toEqual([]);
		}
	});

	test("reports a start that fails and still starts the others", async () => {
		const { call, started } = setup(() => ticks("api", "web"));
		const answer = await call([proposal("api", "fail"), proposal("web")]);
		expect(answer).toContain("api: did not start: The directory does not exist.");
		expect(started).toHaveLength(1);
	});

	test("refuses shared titles, too many sessions, and steps without a project before asking", async () => {
		const { call, asked } = setup(() => ticks());
		expect(call([proposal("api"), proposal("API")])).rejects.toThrow("Each session needs its own title.");
		expect(call(Array.from({ length: 7 }, (_, i) => proposal(`s${i}`)))).rejects.toThrow("1 to 6 sessions");
		expect(call([{ ...proposal("api"), stepIds: ["st1"] }])).rejects.toThrow("needs its projectId");
		expect(asked).toEqual([]);
	});
});

describe("start_sessions on a paired computer", () => {
	const there = (title: string, prompt?: string) => ({ ...proposal(title, prompt), cwd: "C:\\code\\app", machine: "gaming pc" });

	test("starts there, not here, only once the user ticks the card that names the computer", async () => {
		const { call, asked, started, remote } = setup(() => ticks("port"));
		const answer = await call([there("port"), there("skip")]);
		expect(asked[0]).toMatchObject({ questions: [{ options: [{ label: "port", description: expect.stringContaining("On Gaming PC · C:\\code\\app") }, {}] }] });
		expect(remote.map(({ machineId, request }) => [machineId, request.cwd, request.prompt])).toEqual([["pc", "C:\\code\\app", "Do port"]]);
		expect(started).toEqual([]);
		expect(answer).toContain("started on Gaming PC as [port](#session/s-pc), id s-pc");
	});

	test("says so when the computer is offline, unknown, or lacks the directory, without asking the user", async () => {
		const { call, asked, remote } = setup(() => ticks("port"));
		await expect(call([{ ...there("port"), machine: "Studio" }])).rejects.toThrow("Studio is offline");
		await expect(call([{ ...there("port"), machine: "Laptop" }])).rejects.toThrow("Paired: Gaming PC, Studio.");
		await expect(call([{ ...there("port"), cwd: "~/code/app" }])).rejects.toThrow("It lists: C:\\code\\app.");
		await expect(call([{ ...there("port"), projectId: "p1" }])).rejects.toThrow("names a project of this computer");
		expect([asked, remote]).toEqual([[], []]);
	});

	test("reports a computer that went offline after the card, and one that has not listed the session yet", async () => {
		const { call } = setup(() => ticks("a", "b"));
		const answer = await call([there("a", "drop"), there("b", "unlisted")]);
		expect(answer).toContain("- a: did not start on Gaming PC: Gaming PC is offline");
		expect(answer).toContain("- b: started on Gaming PC; the sidebar lists it under Gaming PC.");
	});
});

describe("the start_sessions tool of a Pilot session", () => {
	const piloted = (paused: boolean): Project => ({
		id: "p1",
		name: "Migration",
		goal: "",
		steps: [{ id: "s0", text: "Schema", done: false, sessionId: "busy" }],
		decisions: [],
		log: [],
		sessionIds: ["s-i1", "busy"],
		createdAt: "2026-12-05T10:00:00.000Z",
		pilot: { sessionId: "s-i1", paused, maxSessions: 3 },
	});
	const step = (title: string) => ({ ...proposal(title), projectId: "p1", stepIds: [`step-${title}`] });

	test("starts its project's sessions without asking, up to the cap counting the step sessions already running, and names the rest", async () => {
		const { call, asked, started } = setup(() => ticks(), [piloted(false)], ["s-i1", "busy"]);
		const answer = await call([step("api"), step("web"), step("docs")]);
		expect(asked).toEqual([]);
		expect(started.map(request => [request.projectId, request.stepIds])).toEqual([
			["p1", ["step-api"]],
			["p1", ["step-web"]],
		]);
		expect(answer).toContain("[api](#session/s-n1)");
		expect(answer).toContain("- docs: not started: at the cap of 3 step sessions; start it when one finishes.");
	});

	test("asks the user as any session does while the Pilot is paused, or for a session outside its project", async () => {
		for (const [project, sessions] of [
			[piloted(true), [step("api")]],
			[piloted(false), [step("api"), proposal("web")]],
		] as const) {
			const { call, asked } = setup(() => ticks(), [project], ["s-i1"]);
			await call(sessions);
			expect(asked).toHaveLength(1);
		}
	});
});
