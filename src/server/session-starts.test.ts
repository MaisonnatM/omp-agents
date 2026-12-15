import { describe, expect, test } from "bun:test";
import type { MachineView } from "../shared/machines";
import type { Project, ProjectChange, ProjectList } from "../shared/projects";
import type { NewSessionRequest, UserAnswer, UserRequest } from "../shared/sessions";
import { REMOTE_STEP_DUTIES, SessionStarts } from "./session-starts";

/** Windows, online; Studio, offline; and Old PC, on another build. */
const MACHINES: Pick<MachineView, "id" | "name" | "state">[] = [
	{ id: "windows", name: "Windows", state: { kind: "online" } },
	{ id: "studio", name: "Studio", state: { kind: "offline", lastSeenAt: null } },
	{ id: "old", name: "Old PC", state: { kind: "needs-update" } },
];

/**
 * A start tool called by session `i1`, whose user answers `reply` to the card; `asked` holds each card, `started` each start
 * here, `startedOn` each start on a machine, `joined` each project change that joins a machine's session here, and a prompt of "fail" does not start.
 */
function setup(reply: (request: UserRequest) => UserAnswer, projects: Project[] = [], running: string[] = []) {
	const asked: UserRequest[] = [];
	const started: NewSessionRequest[] = [];
	const startedOn: [string, NewSessionRequest][] = [];
	const joined: ProjectChange[] = [];
	const list: ProjectList = { projects };
	const starts = new SessionStarts({
		session: instanceId => ({ sessionId: `s-${instanceId}`, ask: async request => (asked.push(request), reply(request)) }),
		start: async request => {
			if (request.prompt === "fail") return { ok: false, error: "The directory does not exist." } as never;
			started.push(request);
			return { ok: true, instanceId: `n${started.length}`, sessionId: `n${started.length}`, workspace: request.cwd, prompt: null };
		},
		projects: () => list,
		running: () => new Set(running),
		machines: () => MACHINES,
		startOn: async (machineId, request) => {
			if (request.prompt === "fail") throw new Error("Windows is offline");
			startedOn.push([machineId, request]);
			return { ok: true, instanceId: `${machineId}~r${startedOn.length}`, sessionId: `r${startedOn.length}`, workspace: request.cwd, prompt: null };
		},
		sessionIdOn: async instanceId => `s-${instanceId}`,
		apply: change => void joined.push(change),
	});
	const call = (sessions: unknown) => starts.join("i1").rpc.tools[0]!.execute({ sessions }, { toolCallId: "c1", signal: new AbortController().signal });
	return { starts, call, asked, started, startedOn, joined };
}

const proposal = (title: string, prompt = `Do ${title}`) => ({ title, cwd: "~/code/app", branch: `feat/${title}`, prompt, projectId: null, stepIds: [], machine: null as string | null });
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

	test("refuses an archived project's sessions before asking or starting any", async () => {
		const archived = { id: "p1", name: "Fork", goal: "", steps: [], decisions: [], log: [], sessionIds: [], createdAt: 1, archivedAt: 2 } as unknown as Project;
		const { call, asked, started } = setup(() => ticks("api"), [archived]);
		await expect(call([{ ...proposal("api"), projectId: "p1" }])).rejects.toThrow("project_update restore");
		expect(asked).toEqual([]);
		expect(started).toEqual([]);
	});

	test("refuses shared titles, too many sessions, and steps without a project before asking", async () => {
		const { call, asked } = setup(() => ticks());
		expect(call([proposal("api"), proposal("API")])).rejects.toThrow("Each session needs its own title.");
		expect(call(Array.from({ length: 7 }, (_, i) => proposal(`s${i}`)))).rejects.toThrow("1 to 6 sessions");
		expect(call([{ ...proposal("api"), stepIds: ["st1"] }])).rejects.toThrow("needs its projectId");
		expect(asked).toEqual([]);
	});
});

describe("the start_sessions tool on another computer", () => {
	test("lists the machines and their states in its description", () => {
		const { starts } = setup(() => ticks());
		expect(starts.join("i1").rpc.tools[0]!.description).toContain("windows (Windows, online), studio (Studio, offline), old (Old PC, needs update)");
	});

	test("starts the session through the machine in the machine's own path, names the machine on the card, and links the session by its id there", async () => {
		const { call, asked, started, startedOn } = setup(() => ticks("api"));
		const answer = await call([{ ...proposal("api"), cwd: "C:\\code\\app", machine: "windows" }]);
		expect(asked[0]).toMatchObject({ questions: [{ options: [{ label: "api", description: "On Windows · C:\\code\\app · feat/api · Do api" }] }] });
		expect(started).toEqual([]);
		expect(startedOn.map(([machine, request]) => [machine, request.cwd, request.branch, request.prompt])).toEqual([["windows", "C:\\code\\app", { kind: "work", name: "feat/api" }, "Do api"]]);
		expect(answer).toBe("- api: started on Windows as [api](#session/s-windows~r1), id s-windows~r1.");
	});

	test("refuses a machine that is not in Settings › Machines, is offline, or runs another build, before asking", async () => {
		const { call, asked, startedOn } = setup(() => ticks());
		await expect(call([{ ...proposal("api"), machine: "mars" }])).rejects.toThrow('api: no computer in Settings › Machines has the id "mars"; pass windows or studio or old, or null for this computer.');
		await expect(call([{ ...proposal("api"), machine: "studio" }])).rejects.toThrow("api: Studio is offline, so no session can start there now.");
		await expect(call([{ ...proposal("api"), machine: "old" }])).rejects.toThrow("api: Old PC runs another build of omp-agents");
		expect(asked).toEqual([]);
		expect(startedOn).toEqual([]);
	});

	test("reports a start the machine refuses on the way, saying why", async () => {
		const { call } = setup(() => ticks("api"));
		expect(await call([{ ...proposal("api", "fail"), machine: "windows" }])).toBe("- api: did not start on Windows: Windows is offline");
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

	test("starts a step session on another computer without asking, which joins the project and claims its step here", async () => {
		const { call, asked, startedOn, joined } = setup(() => ticks(), [piloted(false)], ["s-i1", "busy"]);
		const answer = await call([{ ...step("api"), machine: "windows" }]);
		expect(asked).toEqual([]);
		expect(startedOn.map(([, request]) => [request.projectId, request.stepIds, request.prompt])).toEqual([[null, [], `Do api\n\n${REMOTE_STEP_DUTIES}`]]);
		expect(joined).toEqual([
			{ op: "join", projectId: "p1", sessionId: "s-windows~r1" },
			{ op: "claim-steps", projectId: "p1", stepIds: ["step-api"], sessionId: "s-windows~r1" },
		]);
		expect(answer).toContain("wait on it with wait_for_session, then tick its step yourself.");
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
