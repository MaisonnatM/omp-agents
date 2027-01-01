import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { fromPartial } from "@total-typescript/shoehorn";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DashboardSession, type DashboardUpdate } from "./dashboard-session";
import type { Frame } from "./omp/collab";
import * as rpc from "./omp/rpc";
import { type AdmittedLaunch, PLAIN_LAUNCH, type RpcChild, type RpcClient, type RpcPromptResult, type RpcState } from "./omp/rpc";
import { errorText } from "./json";
import { PromptRefused } from "./live-session";
import { LiveSessions } from "./server/live-sessions";
import { endSession } from "./server/session-end";
import { RequestLedger } from "./server/request-ledger";
import { createClientHandler, type SocketEnv } from "./server/socket";
import type { Socket } from "./server/views";
import type { ServerMsg } from "./shared/protocol";
import * as ompConfig from "./omp/config";
import type { SessionControlsConfig } from "./omp/config";

const STATE: RpcState = { sessionId: "session-1", fastModeEnabled: false, fastModeActive: false, autoCompactionEnabled: true, goal: null, isStreaming: false, isCompacting: false, queuedMessages: { steering: [], followUp: [] }, continueShortcuts: [".", "c"] };

/** Admits every directory: project trust has its own tests, and a spawn here only needs one. */
const ADMIT_ALL = async (): Promise<void> => {};
const LAUNCH: AdmittedLaunch = { ...PLAIN_LAUNCH, admit: ADMIT_ALL };

/** An omp RPC client whose methods answer at once, records what the session sends omp, and lets a test play omp's events. */
class FakeClient implements RpcClient {
	calls: string[] = [];
	/** Frames the session wrote to omp's stdin past the client. */
	writes: object[] = [];
	#listeners: ((event: Frame) => void)[] = [];
	#resultListeners: ((result: RpcPromptResult) => void)[] = [];
	#loopListeners: ((loop: unknown) => void)[] = [];
	#requests = 0;

	start = async (): Promise<void> => {};
	stop: RpcClient["stop"] = async () => {};
	getState: RpcClient["getState"] = async () => STATE;
	prompt: RpcClient["prompt"] = async text => {
		this.calls.push(`prompt ${text}`);
		return `req_${++this.#requests}`;
	};
	onPromptResult: RpcClient["onPromptResult"] = listener => {
		this.#resultListeners.push(listener);
		return () => {};
	};
	resume: RpcClient["resume"] = async () => {
		this.calls.push("resume");
	};
	removeQueuedMessage: RpcClient["removeQueuedMessage"] = async () => ({ removed: true });
	promoteQueuedMessage = async () => ({ promoted: true });
	abort = async (): Promise<void> => {};
	abortAndRestoreQueue: RpcClient["abortAndRestoreQueue"] = async () => ({ steering: [], followUp: [] });
	getAvailableModels = async () => [];
	setModel: RpcClient["setModel"] = async (provider, id) => ({ provider, id });
	getAvailableThinkingLevels = async () => ["off", "low"];
	setThinkingLevel = async (): Promise<void> => {};
	setFastMode: RpcClient["setFastMode"] = async enabled => {
		this.calls.push(`fast ${enabled}`);
		return { enabled, active: enabled };
	};
	setAutoCompaction: RpcClient["setAutoCompaction"] = async enabled => { this.calls.push(`auto ${enabled}`); };
	goal: RpcClient["goal"] = async op => { this.calls.push(`goal ${op}`); return { goal: null, state: null }; };
	setSubagentSubscription = async () => "progress";
	getSubagents: RpcClient["getSubagents"] = async () => [];
	switchSession = async () => ({ cancelled: false });
	branch: RpcClient["branch"] = async () => ({ text: "", cancelled: false });
	newSession = async () => ({ cancelled: false });
	onSessionEvent = (listener: (event: Frame) => void) => {
		this.#listeners.push(listener);
		return () => {};
	};
	onLoopUpdated: RpcClient["onLoopUpdated"] = listener => {
		this.#loopListeners.push(listener);
		return () => {};
	};
	onSubagentLifecycle: RpcClient["onSubagentLifecycle"] = () => () => {};
	onSubagentProgress = () => () => {};
	steerSubagent = async (): Promise<void> => {};
	cancelSubagent = async () => true;
	setCustomTools: RpcClient["setCustomTools"] = async tools => {
		this.calls.push(`tools ${tools.map(tool => tool.name).join(",")}`);
		return tools.map(tool => tool.name);
	};
	bash: RpcClient["bash"] = async command => {
		this.calls.push(`bash ${command}`);
	};

	/** A session event as omp's RPC client hands it to the session. */
	fire(event: Record<string, unknown>): void {
		for (const listener of this.#listeners) listener({ t: "event", ...event });
	}

	/** A `loop_updated` frame's loop, as omp's RPC client hands it to the session. */
	updateLoop(loop: unknown): void {
		for (const listener of this.#loopListeners) listener(loop);
	}

	settlePrompt(id: string, result: Omit<RpcPromptResult, "id"> = { agentInvoked: true, status: "completed" }): void {
		for (const listener of this.#resultListeners) listener({ id, ...result });
	}
}

/** Lets every promise reaction that is already queued, and the ones it queues in turn, run. */
async function settle(): Promise<void> {
	for (let turn = 0; turn < 20; turn++) await Promise.resolve();
}

/** An omp process that runs until `exit`, driven through `client`; `startRpc` hands `onFrame` to the session. */
function fakeOmp(client: FakeClient) {
	const exited = Promise.withResolvers<"detach" | "exit">();
	const child: RpcChild = { client, pid: 4242, exited: exited.promise, write: frame => client.writes.push(frame), meta: { startedAt: 1, cwd: "/tmp/project" }, detach: () => {} };
	const omp = { onFrame: (_frame: Record<string, unknown>) => {}, exit: () => exited.resolve("exit") };
	spyOn(rpc, "startRpc").mockImplementation(async (_instanceId, _cwd, onFrame) => {
		omp.onFrame = onFrame;
		return child;
	});
	return omp;
}

/** Start a session on a fake omp, and collect what it reports. */
async function startSession(model: { provider: string; id: string } | null = null, config: Partial<SessionControlsConfig> = {}, state: RpcState = STATE) {
	const client = new FakeClient();
	client.getState = async () => state;
	const omp = fakeOmp(client);
	spyOn(ompConfig, "loadSessionControlsConfig").mockResolvedValue({ advisorEnabled: false, advisorModels: [], goalEnabled: true, goalContinues: false, compactionThreshold: () => 180000, ...config });
	const updates: DashboardUpdate[] = [];
	const session = await DashboardSession.start("inst-1", "/tmp/project", model, null, LAUNCH, update => updates.push(update), false);
	return { session, client, omp, updates, rosters: () => updates.filter(update => update.kind === "roster").length };
}

test("a session shows the loop omp already runs, follows each update, and drops it when omp exits", async () => {
	const loop = (remaining: number) => ({ state: "running", limit: { kind: "iterations", initial: 10, remaining } });
	const { session, client, omp, rosters } = await startSession(null, {}, { ...STATE, loop: loop(8) });
	expect(session.row()).toMatchObject({ loop: { state: "running", limit: { done: 2, total: 10 } } });
	const before = rosters();
	client.updateLoop(null);
	expect(session.row()).toMatchObject({ loop: null });
	client.updateLoop(loop(7));
	expect(session.row()).toMatchObject({ loop: { limit: { done: 3 } } });
	expect(rosters()).toBe(before + 2);
	omp.exit();
	await settle();
	expect(session.loop).toBeNull();
});

afterEach(() => {
	mock.restore();
});

describe("DashboardSession state refresh", () => {
	test("a change that arrives while omp's state is being read runs one more read, so the last change lands", async () => {
		const { session, client } = await startSession();
		const reads: PromiseWithResolvers<RpcState>[] = [];
		client.getState = () => {
			const read = Promise.withResolvers<RpcState>();
			reads.push(read);
			return read.promise;
		};

		client.fire({ type: "turn_end" });
		await settle();
		expect(reads).toHaveLength(1);
		client.fire({ type: "model_changed" });
		client.fire({ type: "turn_end" });
		reads[0]?.resolve({ ...STATE, sessionName: "first" });
		await settle();
		expect(reads).toHaveLength(2);
		expect(session.sessionName).toBe("first");

		reads[1]?.resolve({ ...STATE, sessionName: "second" });
		await settle();
		expect(reads).toHaveLength(2);
		expect(session.sessionName).toBe("second");
	});

	test("two quick model switches keep the spinner until the last result and a queued refresh sees that result", async () => {
		const { session, client } = await startSession();
		const first = Promise.withResolvers<void>();
		const second = Promise.withResolvers<void>();
		let model = "initial";
		const calls: string[] = [];
		client.setModel = async (_provider, id) => {
			calls.push(id);
			await (id === "first" ? first.promise : second.promise);
			model = id;
			return { provider: "p", id };
		};
		client.getState = async () => ({ ...STATE, sessionName: model });

		const one = session.setModel({ provider: "p", id: "first" }, null);
		const two = session.setModel({ provider: "p", id: "second" }, null);
		client.fire({ type: "model_changed" });
		await settle();
		expect(session.switching).toBe(true);
		expect(calls).toEqual(["first"]);

		first.resolve();
		await settle();
		expect(session.switching).toBe(true);
		expect(calls).toEqual(["first", "second"]);
		second.resolve();
		await Promise.all([one, two]);
		await settle();
		expect(session.switching).toBe(false);
		expect(session.sessionName).toBe("second");
	});

	test("a model switch omp refuses rejects with its error once the spinner is off, so the page's request settles with it", async () => {
		const { session, client } = await startSession();
		client.setModel = async () => {
			throw new Error("no such model");
		};

		const switched = session.setModel({ provider: "p", id: "missing" }, null);
		expect(session.switching).toBe(true);
		await expect(switched).rejects.toThrow("no such model");
		expect(session.switching).toBe(false);
	});

	test("after a /move the session keeps omp's other state, then follows the new file once omp writes it, into the directory its header records", async () => {
		const dir = mkdtempSync(join(tmpdir(), "omp-agents-move-"));
		try {
			const client = new FakeClient();
			fakeOmp(client);
			const switched = Promise.withResolvers<void>();
			const refreshed = Promise.withResolvers<void>();
			const session = await DashboardSession.start("inst-1", "/tmp/project", null, null, LAUNCH, update => {
				if (update.kind === "switched") switched.resolve();
				if (update.kind === "roster") refreshed.resolve();
			}, false);
			const file = join(dir, "moved.jsonl");
			client.getState = async () => ({ ...STATE, sessionFile: file, sessionName: "moved" });

			client.fire({ type: "turn_end" });
			await refreshed.promise;
			expect(session.sessionName).toBe("moved");
			expect(session.sessionFile).toBeNull();
			expect(session.cwd).toBe("/tmp/project");

			writeFileSync(file, `${JSON.stringify({ type: "session", id: "session-1", cwd: dir })}\n`);
			client.fire({ type: "turn_end" });
			await switched.promise;
			expect(session.sessionFile).toBe(file);
			expect(session.cwd).toBe(dir);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe("DashboardSession turns", () => {
	test("an untitled session asks omp for a title once, through the turn gate, however many prompts follow", async () => {
		const { client } = await startSession();
		client.fire({ type: "message_end", message: { role: "user" } });
		client.fire({ type: "message_end", message: { role: "user" } });
		await settle();
		expect(client.calls).toEqual(["prompt /rename"]);
	});

	test("a prompt the dashboard sent in the user's place does not title the session", async () => {
		const { client } = await startSession();
		client.fire({ type: "message_end", message: { role: "user", content: "[omp-agents] Project update.\n- w1 stopped." } });
		await settle();
		expect(client.calls).toEqual([]);
		client.fire({ type: "message_end", message: { role: "user", content: "Migrate billing." } });
		await settle();
		expect(client.calls).toEqual(["prompt /rename"]);
	});

	test("a title the user gives reaches omp as theirs, and a prompt that lands before omp's state is read asks omp for no title", async () => {
		const { session, client } = await startSession();
		client.getState = async () => ({ ...STATE, sessionName: "Billing migration" });
		const opened = client.writes.length;
		await session.rename("Billing migration");
		client.fire({ type: "message_end", message: { role: "user", content: "Migrate billing." } });
		await settle();
		expect(client.writes.slice(opened)).toEqual([{ type: "set_session_name", name: "Billing migration" }]);
		expect(client.calls).toEqual([]);
		expect(session.sessionName).toBe("Billing migration");
	});

	test("an agent_end that is not terminal hands over to a queued follow-up, so the session keeps working", async () => {
		const { session, client } = await startSession();
		client.fire({ type: "agent_start" });
		expect(session.status).toBe("working");

		client.fire({ type: "agent_end", isTerminal: false, yielded: true });
		expect(session.status).toBe("working");

		client.fire({ type: "agent_end", isTerminal: true });
		expect(session.status).toBe("idle");
	});

	test("an agent_end that only waits on a background job gives the turn back, and the job's result starts the next turn", async () => {
		const { session, client, updates } = await startSession();
		const ended = () => updates.filter(update => update.kind === "turn-ended");
		const assistant = (text: string) => ({ role: "assistant", content: [{ type: "text", text }] });
		client.fire({ type: "agent_start" });
		client.fire({ type: "agent_end", isTerminal: false, yielded: true, awaitingAsyncWork: true, messages: [assistant("started")] });
		expect(session.status).toBe("idle");
		expect(ended()).toEqual([{ kind: "turn-ended", reply: "started", failure: null }]);

		client.fire({ type: "agent_start" });
		expect(session.status).toBe("working");
		client.fire({ type: "agent_end", isTerminal: true, yielded: true, messages: [assistant("finished")] });
		expect(session.status).toBe("idle");
		expect(ended().at(-1)).toEqual({ kind: "turn-ended", reply: "finished", failure: null });
	});

	test("a terminal agent_end reports the turn's last reply once, without its suggested prompts", async () => {
		const { client, updates } = await startSession();
		const ended = () => updates.filter(update => update.kind === "turn-ended");
		const assistant = (text: string) => ({ role: "assistant", content: [{ type: "text", text }] });
		client.fire({ type: "agent_start" });
		client.fire({ type: "agent_end", isTerminal: false, messages: [assistant("first")] });
		expect(ended()).toEqual([]);
		client.fire({
			type: "agent_end",
			messages: [assistant("Done: ok\n\nSuggestions:\n1. Ship it"), { role: "assistant", content: [{ type: "toolCall", id: "t1" }] }, { role: "toolResult", content: [] }],
		});
		expect(ended()).toEqual([{ kind: "turn-ended", reply: "Done: ok", failure: null }]);
		client.fire({ type: "agent_end", messages: [] });
		expect(ended().at(-1)).toEqual({ kind: "turn-ended", reply: null, failure: null });
	});

	test("a terminal agent_end whose last message failed on a usage limit or a dropped connection reports how; a handover does not", async () => {
		const { client, updates } = await startSession();
		const limited = {
			role: "assistant",
			content: [],
			stopReason: "error",
			provider: "opencode-go",
			errorStatus: 429,
			errorMessage: "429 Go usage limit exceeded retry-after-ms=200813000\nGo usage limit exceeded (type=GoUsageLimitError)",
		};
		client.fire({ type: "agent_start" });
		client.fire({ type: "agent_end", isTerminal: false, messages: [limited] });
		client.fire({ type: "agent_end", messages: [limited] });
		client.fire({ type: "agent_start" });
		client.fire({ type: "agent_end", messages: [{ role: "assistant", content: [], stopReason: "error", provider: "openai-codex", errorMessage: "Couldn't reach chatgpt.com (getaddrinfo ENOTFOUND). Check the URL, your network, or proxy." }] });
		expect(updates.filter(update => update.kind === "turn-ended")).toEqual([
			{ kind: "turn-ended", reply: null, failure: { kind: "usage-limit", provider: "opencode-go", retryAfterMs: 200_813_000 } },
			{ kind: "turn-ended", reply: null, failure: { kind: "transient", provider: "openai-codex", unreachable: "chatgpt.com" } },
		]);
	});

	test("a turn's start is reported after the roster update that shows it working, and its end before the one that shows it idle", async () => {
		const { session, client, updates } = await startSession();
		const order = () => updates.map(update => update.kind).filter(kind => kind === "turn-started" || kind === "turn-ended" || kind === "roster");
		const from = order().length;
		client.fire({ type: "agent_start" });
		expect([order().slice(from), session.status]).toEqual([["roster", "turn-started"], "working"]);
		client.fire({ type: "agent_end", messages: [] });
		expect([order().slice(from + 2, from + 4), session.status]).toEqual([["turn-ended", "roster"], "idle"]);
	});

	test("a queue_update replaces both queues, and one with a malformed queue changes nothing", async () => {
		const { session, client, rosters } = await startSession();
		const before = rosters();

		client.fire({ type: "queue_update", steering: ["a"], followUp: ["b", "c"] });
		expect(session.queue).toEqual({ steering: ["a"], followUp: ["b", "c"] });
		expect(rosters()).toBe(before + 1);

		client.fire({ type: "queue_update", steering: [], followUp: ["d"] });
		expect(session.queue).toEqual({ steering: [], followUp: ["d"] });

		client.fire({ type: "queue_update", steering: "x", followUp: [] });
		expect(session.queue).toEqual({ steering: [], followUp: ["d"] });
	});
});

describe("DashboardSession move after turn", () => {
	test("sends /move once, when the turn ends idle, to the last directory asked", async () => {
		const { session, client } = await startSession();
		client.fire({ type: "agent_start" });
		session.moveAfterTurn("/tmp/first");
		session.moveAfterTurn("/tmp/second");
		await settle();
		expect(client.calls).toEqual([]);

		client.fire({ type: "agent_end", messages: [] });
		await settle();
		client.fire({ type: "agent_start" });
		client.fire({ type: "agent_end", messages: [] });
		await settle();
		expect(client.calls).toEqual(["prompt /move /tmp/second"]);
	});

	test("a session busy again at its turn's end moves at the next one", async () => {
		const { session, client } = await startSession();
		session.moveAfterTurn("/tmp/elsewhere");
		await session.prompt(null, "next", [], "steer");
		client.fire({ type: "agent_end", messages: [] });
		await settle();
		expect([client.calls, session.status]).toEqual([["prompt next"], "working"]);

		client.fire({ type: "agent_start" });
		client.fire({ type: "message_start", message: { role: "user", timestamp: 1, content: "next" } });
		client.fire({ type: "agent_end", messages: [] });
		await settle();
		expect(client.calls).toEqual(["prompt next", "prompt /move /tmp/elsewhere"]);
	});

	test("a move omp refuses shows in the conversation", async () => {
		const { session, client, updates } = await startSession();
		client.prompt = async () => {
			throw new Error("busy");
		};
		session.moveAfterTurn("/tmp/elsewhere");
		client.fire({ type: "agent_end", messages: [] });
		await settle();
		expect(updates).toContainEqual({ kind: "note", agentId: null, level: "error", text: "Could not move to /tmp/elsewhere: busy" });
	});
});

describe("DashboardSession starting prompt", () => {
	const image = { data: "aGk=", mimeType: "image/png" };

	test("a prompt omp admits while idle is working and starting from its ack, until its turn shows the user message", async () => {
		const { session, client, updates, rosters } = await startSession();
		const before = rosters();
		await session.prompt(null, "say pong", [image], "steer");
		expect(session.status).toBe("working");
		expect(session.starting).toEqual({ id: "req_1", text: "say pong", images: [image] });
		expect(updates.filter(update => update.kind === "starting")).toHaveLength(1);
		expect(rosters()).toBe(before + 1);

		client.fire({ type: "agent_start" });
		expect(session.starting).not.toBeNull();
		client.fire({ type: "message_start", message: { role: "user", timestamp: 1, content: "say pong" } });
		expect(session.starting).toBeNull();
		expect(session.status).toBe("working");
		expect(updates.filter(update => update.kind === "starting")).toHaveLength(2);

		client.fire({ type: "agent_end", messages: [] });
		expect(session.status).toBe("idle");
	});

	test("a prompt that ends without a turn goes back to idle on its prompt_result, even one that comes before its ack", async () => {
		const { session, client } = await startSession();
		await session.prompt(null, "denied", [], "steer");
		expect(session.status).toBe("working");
		client.settlePrompt("req_1");
		expect(session.status).toBe("idle");
		expect(session.starting).toBeNull();

		client.prompt = async () => {
			client.settlePrompt("req_2");
			return "req_2";
		};
		await session.prompt(null, "denied again", [], "steer");
		expect(session.status).toBe("idle");
		expect(session.starting).toBeNull();
	});

	test("a prompt omp refuses shows a note and rejects with PromptRefused", async () => {
		const { session, client, updates } = await startSession();
		client.prompt = async () => {
			throw new Error("busy");
		};
		await expect(session.prompt(null, "hi", [], "followUp")).rejects.toBeInstanceOf(PromptRefused);
		expect(updates).toContainEqual({ kind: "note", agentId: null, level: "error", text: "Prompt failed: busy" });
	});

	test("a builtin slash command omp completes itself never starts, a /skill: prompt does", async () => {
		const { session } = await startSession();
		await session.prompt(null, "/model", [], "steer");
		expect(session.starting).toBeNull();
		expect(session.status).toBe("idle");

		await session.prompt(null, "/skill:review the diff", [], "steer");
		expect(session.starting?.text).toBe("/skill:review the diff");
	});

	test("a prompt queued into a running turn, or one whose turn started before its ack, is not held as starting", async () => {
		const { session, client } = await startSession();
		client.fire({ type: "agent_start" });
		await session.prompt(null, "steer this", [], "steer");
		expect(session.starting).toBeNull();
		client.fire({ type: "agent_end", messages: [] });

		client.prompt = async () => {
			client.fire({ type: "agent_start" });
			return "req_9";
		};
		await session.prompt(null, "quick", [], "steer");
		expect(session.starting).toBeNull();
		expect(session.status).toBe("working");
	});

	test("a stop lets go of the starting prompt and hands it back first, even after its aborted prompt_result, unless its turn showed it", async () => {
		const { session, client } = await startSession();
		await session.prompt(null, "never mind", [image], "steer");
		client.abortAndRestoreQueue = async () => {
			client.settlePrompt("req_1");
			return { steering: [{ text: "and this" }], followUp: [] };
		};
		expect(await session.interrupt()).toEqual([{ text: "never mind", images: [image] }, { text: "and this", images: [] }]);
		expect(session.starting).toBeNull();
		expect(session.status).toBe("idle");

		await session.prompt(null, "shown", [], "steer");
		client.abortAndRestoreQueue = async () => {
			client.fire({ type: "message_start", message: { role: "user", timestamp: 2, content: "shown" } });
			return { steering: [], followUp: [] };
		};
		expect(await session.interrupt()).toEqual([]);
	});
});

describe("DashboardSession prompts", () => {
	test("a !! command is refused before anything reaches omp", async () => {
		const { session, client } = await startSession();
		await expect(session.prompt(null, "!!ls", [], "steer")).rejects.toBeInstanceOf(Error);
		expect(client.calls).toEqual([]);
	});

	test("an interrupt waits until a steer omp has not admitted yet is admitted, then takes it back", async () => {
		const { session, client } = await startSession();
		const admitted = Promise.withResolvers<string>();
		const order: string[] = [];
		client.prompt = async text => {
			order.push(`prompt ${text}`);
			return admitted.promise;
		};
		client.abortAndRestoreQueue = async () => {
			order.push("abort");
			return { steering: [{ text: "now" }], followUp: [] };
		};

		const sent = session.prompt(null, "now", [], "steer");
		const interrupted = session.interrupt();
		await settle();
		expect(order).toEqual(["prompt now"]);

		admitted.resolve("");
		await sent;
		expect(await interrupted).toEqual([{ text: "now", images: [] }]);
		expect(order).toEqual(["prompt now", "abort"]);
	});

	test("an interrupt does not wait for a message to a subagent, which omp does not queue on the turn", async () => {
		const { session, client } = await startSession();
		let aborted = false;
		client.steerSubagent = () => Promise.withResolvers<void>().promise;
		client.abortAndRestoreQueue = async () => {
			aborted = true;
			return { steering: [], followUp: [] };
		};

		void session.prompt("s1", "look at b", [], "steer");
		void session.interrupt();
		await settle();
		expect(aborted).toBe(true);
	});

	test("messages taken back from omp's queue keep their images, steers first", async () => {
		const { session, client } = await startSession();
		const png = { type: "image" as const, data: "aGVsbG8=", mimeType: "image/png" };
		client.removeQueuedMessage = async text => ({ removed: text === "look", images: [png] });
		client.abortAndRestoreQueue = async () => ({ steering: [{ text: "stop" }], followUp: [{ text: "then", images: [png] }] });

		expect(await session.dequeue(null, "followUp", "look")).toEqual({ text: "look", images: [{ data: "aGVsbG8=", mimeType: "image/png" }] });
		expect(await session.dequeue(null, "followUp", "gone")).toBeNull();
		expect(await session.interrupt()).toEqual([
			{ text: "stop", images: [] },
			{ text: "then", images: [{ data: "aGVsbG8=", mimeType: "image/png" }] },
		]);
	});

	test("an empty Enter stops the turn only while omp still holds a steer, read after the steer it follows is admitted", async () => {
		const { session, client } = await startSession();
		const order: string[] = [];
		let steering: string[] = [];
		const admitted = Promise.withResolvers<string>();
		client.prompt = async text => {
			order.push(`prompt ${text}`);
			await admitted.promise;
			steering = [text];
			return "";
		};
		client.getState = async () => ({ ...STATE, queuedMessages: { steering, followUp: [] } });
		client.abort = async () => {
			order.push("abort");
		};

		void session.prompt(null, "now", [], "steer");
		session.flush();
		await settle();
		expect(order).toEqual(["prompt now"]);
		admitted.resolve("");
		await settle();
		expect(order).toEqual(["prompt now", "abort"]);

		// The turn took the steer: omp's queue is empty again, so Enter leaves the turn that answers it alone.
		steering = [];
		session.flush();
		await settle();
		expect(order).toEqual(["prompt now", "abort"]);
	});

	test("an edit mid-turn stops the turn, branches, moves to omp's new file, then resends", async () => {
		const client = new FakeClient();
		fakeOmp(client);
		const order: string[] = [];
		const session = await DashboardSession.start("inst-1", "/tmp/project", null, null, LAUNCH, update => {
			if (update.kind === "switched") order.push(`switched ${session.sessionId}`);
		}, false);
		client.abort = async () => {
			order.push("abort");
		};
		client.branch = async entryId => {
			order.push(`branch ${entryId}`);
			return { text: "old", cancelled: false };
		};
		client.getState = async () => ({ ...STATE, sessionId: "session-2", sessionFile: "/tmp/session-2.jsonl" });
		client.prompt = async text => {
			order.push(`prompt ${text}`);
			return "";
		};

		client.fire({ type: "agent_start" });
		await session.editPrompt("e1", "new");
		expect(order).toEqual(["abort", "branch e1", "switched session-2", "prompt new"]);
		expect(session.sessionFile).toBe("/tmp/session-2.jsonl");
	});

	test("an edit an omp extension cancels keeps the session and sends nothing", async () => {
		const { session, client } = await startSession();
		client.branch = async () => ({ text: "old", cancelled: true });
		await expect(session.editPrompt("e1", "new")).rejects.toThrow("an omp extension cancelled the branch");
		expect(session.sessionId).toBe("session-1");
		expect(client.calls).toEqual([]);
	});
});

describe("DashboardSession action failures", () => {
	test("prompt refusals and preparation failures return failed acknowledgments without duplicate notices", async () => {
		const { session, client, updates } = await startSession();
		const sessions = new LiveSessions(() => {});
		sessions.add(session, null);
		const sent: ServerMsg[] = [];
		const view = { kind: "live", instanceId: "inst-1", agentId: null } as const;
		const ws = fromPartial<Socket>({
			data: { views: new Map([["live:inst-1:", view]]), media: new Map(), trajectories: new Map(), pageId: "prompt-page" },
			send: (raw: string) => { sent.push(JSON.parse(raw)); return 1; },
		});
		const failures: string[] = [];
		const ledger = new RequestLedger(createClientHandler(fromPartial<SocketEnv>({ sessions })), (_t, error) => failures.push(errorText(error)));
		ledger.open(ws);
		await ledger.handle(ws, { t: "resume", frames: [] });
		const images = [{ mimeType: "image/png", data: "aGk=" }];
		client.prompt = async () => { throw new Error("provider refused"); };
		await ledger.handle(ws, { t: "prompt", view, text: "keep my draft", images, delivery: "steer", ack: 1, floor: 1 });
		expect(sent).toEqual([{ t: "done", ack: 1, error: "provider refused" }]);
		expect(updates.filter(update => update.kind === "note").map(update => update.text)).toEqual(["Prompt failed: provider refused"]);
		await ledger.handle(ws, { t: "prompt", view, text: "!echo hello", images, delivery: "steer", ack: 2, floor: 1 });
		expect(sent.filter(msg => msg.t === "done")).toEqual([
			{ t: "done", ack: 1, error: "provider refused" },
			{ t: "done", ack: 2, error: "A ! command takes no images." },
		]);
		const notes = sent.flatMap(msg => msg.t === "items" ? msg.items : []);
		expect(notes).toMatchObject([{ kind: "notice", level: "error", text: "Could not prepare prompt: A ! command takes no images." }]);
		expect(failures).toEqual(["provider refused", "A ! command takes no images."]);
	});

	test("socket acknowledgments report failed interruption and termination through the real session paths", async () => {
		const client = new FakeClient();
		fakeOmp(client);
		const updates: DashboardUpdate[] = [];
		const session = await DashboardSession.start("inst-1", "/tmp/project", null, null, LAUNCH, update => updates.push(update), false);
		client.abortAndRestoreQueue = async () => { throw new Error("abort unavailable"); };
		client.stop = async () => { throw new Error("stop unavailable"); };
		const sessions = new LiveSessions(() => {});
		sessions.add(session, null);
		const sent: ServerMsg[] = [];
		const ws = { data: { views: new Map(), pageId: "p" }, send: (raw: string) => void sent.push(JSON.parse(raw)) } as unknown as Socket;
		let removed = false;
		const failures: string[] = [];
		const ledger = new RequestLedger(createClientHandler({
			sessions,
			end: async (instanceId: string) => {
				const target = sessions.get(instanceId);
				if (target) await endSession({ sessionId: target.sessionId, workDir: target.cwd, end: () => target.end() }, async () => {
					removed = true;
					return null;
				}, () => {});
			},
		} as SocketEnv), (_t, error) => failures.push(errorText(error)));
		ledger.open(ws);
		await ledger.handle(ws, { t: "resume", frames: [] });
		await ledger.handle(ws, { t: "interrupt", reqId: 1, ack: 1, floor: 1, view: { kind: "live", instanceId: "inst-1", agentId: null } });
		await ledger.handle(ws, { t: "end", instanceId: "inst-1", ack: 2, floor: 1 });
		expect(failures).toEqual(["abort unavailable", "stop unavailable"]);
		expect(sent).toEqual([
			{ t: "done", ack: 1, error: "abort unavailable" },
			{ t: "done", ack: 2, error: "stop unavailable" },
		]);
		expect(updates.filter(update => update.kind === "note").map(update => update.text)).toEqual(["Stop failed: abort unavailable"]);
		expect(removed).toBe(false);
	});

	test("thinking and fast failures reject for the caller and still emit their transcript notes", async () => {
		const client = new FakeClient();
		fakeOmp(client);
		const updates: DashboardUpdate[] = [];
		const session = await DashboardSession.start("inst-1", "/tmp/project", null, null, LAUNCH, update => updates.push(update), false);
		client.setThinkingLevel = async () => { throw new Error("thinking unavailable"); };
		client.setFastMode = async () => { throw new Error("fast unavailable"); };
		await expect(session.setThinking("low")).rejects.toThrow("thinking unavailable");
		await expect(session.setFast(true)).rejects.toThrow("fast unavailable");
		expect(updates.filter(update => update.kind === "note").map(update => update.text)).toEqual([
			"Thinking level switch failed: thinking unavailable",
			"Fast mode switch failed: fast unavailable",
		]);
	});

	test("cancellation waits for omp and propagates its error with the transcript note", async () => {
		const client = new FakeClient();
		let lifecycle: (payload: unknown) => void = () => {};
		client.onSubagentLifecycle = listener => {
			lifecycle = listener;
			return () => {};
		};
		fakeOmp(client);
		const updates: DashboardUpdate[] = [];
		const session = await DashboardSession.start("inst-1", "/tmp/project", null, null, LAUNCH, update => updates.push(update), false);
		lifecycle({ id: "a1", status: "started" });
		const response = Promise.withResolvers<boolean>();
		client.cancelSubagent = () => response.promise;
		let settled = false;
		const cancelling = session.cancelAgent("a1");
		void cancelling.then(() => { settled = true; }, () => { settled = true; });
		await settle();
		expect(settled).toBe(false);
		response.reject(new Error("cancel unavailable"));
		await expect(cancelling).rejects.toThrow("cancel unavailable");
		expect(updates.filter(update => update.kind === "note").map(update => update.text)).toEqual(["Cancel failed: cancel unavailable"]);
	});

	test("a subagent's row keeps its model, its earliest start, and the time it first stopped, until it runs again", async () => {
		const client = new FakeClient();
		let lifecycle: (payload: unknown) => void = () => {};
		client.onSubagentLifecycle = listener => {
			lifecycle = listener;
			return () => {};
		};
		fakeOmp(client);
		const session = await DashboardSession.start("inst-1", "/tmp/project", null, null, LAUNCH, () => {}, false);
		// RPC snapshots, as an attach reads them, each dated by its last update.
		const snapshot = (status: string, lastUpdate: number, durationMs: number) => lifecycle({ id: "a1", agent: "task", status, lastUpdate, progress: { id: "a1", resolvedModel: "anthropic/claude-haiku-5-5", durationMs } });
		const row = () => {
			const [{ model, startedAt, endedAt }] = session.agents();
			return { model, startedAt, endedAt };
		};
		snapshot("running", 10_000, 4000);
		snapshot("running", 12_000, 5000);
		expect(row()).toEqual({ model: "anthropic/claude-haiku-5-5", startedAt: 6000, endedAt: null });
		snapshot("completed", 20_000, 14_000);
		snapshot("completed", 25_000, 14_000);
		expect(row()).toEqual({ model: "anthropic/claude-haiku-5-5", startedAt: 6000, endedAt: 20_000 });
		snapshot("running", 30_000, 24_000);
		expect(row().endedAt).toBeNull();
	});

	test("a message a subagent refuses shows a note on that agent and rejects with PromptRefused", async () => {
		const { session, client, updates } = await startSession();
		client.steerSubagent = async () => { throw new Error("not running"); };
		await expect(session.prompt("a1", "hi", [], "steer")).rejects.toBeInstanceOf(PromptRefused);
		expect(updates).toContainEqual({ kind: "note", agentId: "a1", level: "error", text: "Message failed: not running" });
	});

	test("a failed edit rejects with omp's error and shows it as a note", async () => {
		const { session, client, updates } = await startSession();
		client.branch = async () => ({ text: "old", cancelled: true });
		await expect(session.editPrompt("e1", "new")).rejects.toThrow("an omp extension cancelled the branch");
		expect(updates.filter(update => update.kind === "note").map(update => update.text)).toEqual(["Edit failed: an omp extension cancelled the branch"]);
	});
});

describe("DashboardSession fast mode", () => {
	const on = (provider: string, api: string, org: string, serviceTiers?: string[]): RpcState => ({
		...STATE,
		model: { provider, id: "m", name: "M", contextWindow: 200_000, api, identity: { class: org }, serviceTiers },
		fastModeEnabled: true,
		fastModeActive: true,
	});

	test("the session offers /fast only while its model has a priority tier, with omp's state after each switch", async () => {
		const { session, client } = await startSession();
		const after = async (state: RpcState) => {
			client.getState = async () => state;
			await session.setFast(true);
			await settle();
			return session.fast;
		};
		expect(await after(on("anthropic", "anthropic-messages", "anthropic"))).toEqual({ enabled: true, active: true });
		expect(await after(on("cursor", "cursor-agent", "anthropic"))).toBeNull();
		expect(await after(on("openai-codex", "openai-codex-responses", "openai", ["flex"]))).toBeNull();
		expect(await after(on("openai-codex", "openai-codex-responses", "openai", ["priority"]))).toEqual({ enabled: true, active: true });
		expect(client.calls.filter(call => call.startsWith("fast"))).toEqual(["fast true", "fast true", "fast true", "fast true"]);
	});
});

describe("DashboardSession start", () => {
	test("a start that fails after omp spawned stops the process, then drops the questions it was asked", async () => {
		const client = new FakeClient();
		const omp = fakeOmp(client);
		const order: string[] = [];
		client.stop = async () => {
			order.push("stop");
		};
		client.setModel = async () => {
			omp.onFrame({ type: "extension_ui_request", id: "r1", method: "confirm", title: "Deploy?", message: "" });
			throw new Error("no such model");
		};

		await expect(
			DashboardSession.start("inst-1", "/tmp/project", { provider: "p", id: "m" }, null, LAUNCH, update => order.push(update.kind), false),
		).rejects.toThrow("no such model");

		// The question arrived (a roster change), the process stopped, and only then was the question dropped (another).
		expect(order).toEqual(["roster", "stop", "roster"]);
	});
});

describe("DashboardSession reattach", () => {
	/** A session a previous server started, whose omp a test plays through `client` and ends through `exit`. */
	function keptOmp(client: FakeClient, question: Record<string, unknown> = { method: "confirm", title: "Deploy?", message: "" }) {
		const exit = Promise.withResolvers<"detach" | "exit">();
		const hungUp: string[] = [];
		const child: RpcChild = { client, pid: 4343, exited: exit.promise, write: frame => client.writes.push(frame), meta: { startedAt: 1_700_000_000_000, cwd: "/tmp/kept" }, detach: () => { hungUp.push("detach"); exit.resolve("detach"); } };
		spyOn(rpc, "attachRpc").mockImplementation(async (_instanceId, onFrame) => {
			// The keeper hands the new server the question omp still waits on.
			onFrame({ type: "extension_ui_request", id: "q1", ...question });
			return child;
		});
		return { exit, hungUp };
	}

	test("a session attached mid-turn keeps its approval's call ids, subagents, start time, and its project's tools", async () => {
		const client = new FakeClient();
		keptOmp(client, {
			method: "select",
			title: "Allow tool: gh",
			options: ["Allow once", "Deny"],
			approval: true,
			toolCallId: "call-gh",
			parentToolCallId: "call-eval",
		});
		client.getState = async () => ({ ...STATE, sessionId: "kept-1", isStreaming: true });
		client.getSubagents = async () => [{ id: "a1", agent: "explore", status: "running", description: "Read the docs" }];
		const tool = { name: "project_status", label: "Status", description: "", parameters: {}, loadMode: "essential" as const, execute: async () => "" };
		const asked: string[] = [];
		const session = await DashboardSession.reattach("inst-kept", sessionId => (asked.push(sessionId), [tool]), () => {}, false);

		expect(asked).toEqual(["kept-1"]);
		expect(client.calls).toContain("tools project_status");
		const row = session.row();
		expect([row.instanceId, row.pid, row.startedAt, row.cwd, row.status]).toEqual(["inst-kept", 4343, 1_700_000_000_000, "/tmp/kept", "needs-input"]);
		expect(row.requests).toMatchObject([{ id: "q1", title: "Allow tool: gh", toolCallId: "call-gh", parentToolCallId: "call-eval" }]);
		expect(row.agents).toMatchObject([{ id: "a1", kind: "explore", status: "running", activity: "Read the docs" }]);

		session.answer(row.requests[0]!.id, { kind: "value", value: "Deny" });
		expect(client.writes.at(-1)).toEqual({ type: "extension_ui_response", id: "q1", value: "Deny" });
		expect(session.status).toBe("working");
		client.fire({ type: "agent_end", messages: [] });
		await settle();
		expect(session.status).toBe("idle");
	});

	test("the server shutting down hangs up on omp without ending it, reporting an exit, or counting it finished", async () => {
		const client = new FakeClient();
		const { hungUp } = keptOmp(client);
		const updates: DashboardUpdate[] = [];
		const session = await DashboardSession.reattach("inst-kept", () => [], update => updates.push(update), false);
		const stops: string[] = [];
		client.stop = async () => {
			stops.push("stop");
		};
		await session.dispose();
		await settle();
		expect([hungUp, stops, updates.filter(update => update.kind === "exited"), session.finished()]).toEqual([["detach"], [], [], false]);
	});

	test("End session on an attached session stops omp and reports the exit as ended", async () => {
		const client = new FakeClient();
		const { exit } = keptOmp(client);
		const updates: DashboardUpdate[] = [];
		const session = await DashboardSession.reattach("inst-kept", () => [], update => updates.push(update), false);
		client.stop = async () => exit.resolve("exit");
		await session.end();
		await settle();
		expect(updates.filter(update => update.kind === "exited")).toEqual([{ kind: "exited", ended: true }]);
	});

	test("a prompt after omp exited, or after the server hung up on it, is refused plainly and never reaches the client", async () => {
		const exited = new FakeClient();
		const { exit } = keptOmp(exited);
		const gone = await DashboardSession.reattach("inst-kept", () => [], () => {}, false);
		exit.resolve("exit");
		await settle();
		await expect(gone.prompt(null, "hello", [], "steer")).rejects.toThrow("This session's omp exited; resume it to send more.");
		expect(exited.calls).not.toContain("prompt hello");

		const detached = new FakeClient();
		keptOmp(detached);
		const left = await DashboardSession.reattach("inst-left", () => [], () => {}, false);
		await left.dispose();
		await expect(left.prompt(null, "hello", [], "steer")).rejects.toThrow("The server is restarting; send it again once the session is back.");
		expect(detached.calls).not.toContain("prompt hello");
	});

	test("an End session whose stop fails leaves the session running, so omp's later exit is no End", async () => {
		const client = new FakeClient();
		const { exit } = keptOmp(client);
		const updates: DashboardUpdate[] = [];
		const session = await DashboardSession.reattach("inst-kept", () => [], update => updates.push(update), false);
		client.stop = async () => {
			throw new Error("stop timed out");
		};
		await expect(session.end()).rejects.toThrow("stop timed out");
		exit.resolve("exit");
		await settle();
		expect(updates.filter(update => update.kind === "exited")).toEqual([{ kind: "exited", ended: false }]);
	});

	test("a move waiting for the turn's end goes when the turn ends with a question still open", async () => {
		const client = new FakeClient();
		keptOmp(client);
		client.getState = async () => ({ ...STATE, sessionId: "kept-1", isStreaming: true });
		const session = await DashboardSession.reattach("inst-kept", () => [], () => {}, false);
		session.moveAfterTurn("/tmp/elsewhere");
		client.fire({ type: "agent_end", messages: [] });
		await settle();
		expect([session.status, client.calls.filter(call => call.startsWith("prompt"))]).toEqual(["needs-input", ["prompt /move /tmp/elsewhere"]]);
	});

	test("a session attached while it only waits on a background job reads idle until the job's result starts its next turn", async () => {
		const client = new FakeClient();
		keptOmp(client);
		// omp's `get_state` still reports the job, which the dashboard ignores.
		const waiting: RpcState & { hasPendingAsyncWork: boolean } = { ...STATE, hasPendingAsyncWork: true };
		client.getState = async () => waiting;
		const session = await DashboardSession.reattach("inst-kept", () => [], () => {}, false);
		session.answer("q1", { kind: "confirm", confirmed: true });
		expect(session.status).toBe("idle");
		client.fire({ type: "agent_start" });
		expect(session.status).toBe("working");
		client.fire({ type: "agent_end", messages: [] });
		await settle();
		expect(session.status).toBe("idle");
	});

	test("a session attached mid-turn whose turn ends on a usage limit reports the limit before it reads idle", async () => {
		const client = new FakeClient();
		keptOmp(client);
		client.getState = async () => ({ ...STATE, isStreaming: true });
		const updates: DashboardUpdate[] = [];
		const session = await DashboardSession.reattach("inst-kept", () => [], update => updates.push(update), false);
		session.answer("q1", { kind: "confirm", confirmed: true });
		const from = updates.length;
		const limited = {
			role: "assistant",
			content: [],
			stopReason: "error",
			provider: "opencode-go",
			errorStatus: 429,
			errorMessage: "429 Go usage limit exceeded retry-after-ms=200813000\nGo usage limit exceeded (type=GoUsageLimitError)",
		};
		client.fire({ type: "agent_end", messages: [limited] });
		const ended = updates.slice(from).filter(update => update.kind === "turn-ended" || update.kind === "roster");
		expect([ended.slice(0, 2), session.status]).toEqual([[{ kind: "turn-ended", reply: null, failure: { kind: "usage-limit", provider: "opencode-go", retryAfterMs: 200_813_000 } }, { kind: "roster" }], "idle"]);
	});

	test("a session file with no directory in its header attaches where omp started", async () => {
		const dir = mkdtempSync(join(tmpdir(), "omp-reattach-"));
		try {
			const file = join(dir, "session.jsonl");
			const at = new Date(0).toISOString();
			writeFileSync(file, `${JSON.stringify({ type: "session", version: 3, id: "kept-1", timestamp: at })}\n`);
			const client = new FakeClient();
			keptOmp(client);
			client.getState = async () => ({ ...STATE, sessionFile: file });
			const session = await DashboardSession.reattach("inst-kept", () => [], () => {}, false);
			expect(session.row().cwd).toBe("/tmp/kept");
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("an attach that fails hangs up and leaves omp running for the next server", async () => {
		const client = new FakeClient();
		const { hungUp } = keptOmp(client);
		const stops: string[] = [];
		client.stop = async () => {
			stops.push("stop");
		};
		client.getSubagents = async () => {
			throw new Error("omp did not answer");
		};
		await expect(DashboardSession.reattach("inst-kept", () => [], () => {}, false)).rejects.toThrow("omp did not answer");
		expect([hungUp, stops]).toEqual([["detach"], []]);
	});
});

describe("DashboardSession context and goal controls", () => {
	test("context actions use slash prompts and auto-compact uses RPC", async () => {
		const { session, client } = await startSession();
		await session.contextAction({ kind: "compact", mode: "soft" });
		await session.contextAction({ kind: "shake", mode: "images" });
		await session.contextAction({ kind: "handoff" });
		await session.setAutoCompaction(false);
		expect(client.calls).toEqual(["prompt /compact soft", "prompt /shake images", "prompt /handoff", "auto false"]);
	});

	test("context changes refuse a running turn but the auto-compact switch stays live", async () => {
		const { session, client } = await startSession();
		client.fire({ type: "agent_start" });
		await expect(session.contextAction({ kind: "handoff" })).rejects.toThrow("Wait for the turn to end");
		await session.setAutoCompaction(false);
		expect(client.calls).toEqual(["auto false"]);
	});

	test("manual compaction events update the ring and re-read its final tokens", async () => {
		const { session, client } = await startSession();
		client.fire({ type: "manual_compaction_start" });
		expect(session.compaction.running).toBe("manual");
		client.getState = async () => ({ ...STATE, contextUsage: { tokens: 40000, contextWindow: 200000 } });
		client.fire({ type: "manual_compaction_end" });
		await settle();
		expect(session.compaction.running).toBeNull();
		expect(session.context).toEqual({ tokens: 40000, window: 200000 });
	});

	test("typed goals are local RPC operations rather than model prompts", async () => {
		const { session, client } = await startSession();
		await session.prompt(null, "/goal ship the editor", [], "steer");
		await session.prompt(null, "/goal pause", [], "steer");
		await session.prompt(null, "/goal resume", [], "steer");
		await session.prompt(null, "/goal drop", [], "steer");
		expect(client.calls).toEqual(["goal get", "goal create", "goal pause", "goal resume", "goal drop"]);
	});

	test("replacement drops an existing goal before creating one with fresh accounting", async () => {
		const { session, client } = await startSession();
		const goal = { objective: "old", status: "paused" as const, tokensUsed: 10, timeUsedSeconds: 2 };
		client.goal = async (op, options) => {
			client.calls.push(`${op} ${options?.objective ?? ""}`.trim());
			return { goal, state: { enabled: false, mode: "active", goal } };
		};
		await session.changeGoal({ op: "set", objective: "new", tokenBudget: 100000 });
		expect(client.calls).toEqual(["get", "drop", "create new"]);
	});

	test("advisor slash toggles update the dashboard's tracked state", async () => {
		const { session } = await startSession(null, { advisorModels: ["provider/model"] });
		await session.setAdvisor(true);
		expect(session.advisor?.enabled).toBe(true);
		await session.prompt(null, "/advisor toggle", [], "steer");
		expect(session.advisor?.enabled).toBe(false);
	});

	test("a completed goal remains visible after omp clears its mode, and Clear removes it", async () => {
		const { session, client } = await startSession();
		client.fire({ type: "goal_updated", goal: { objective: "ship", status: "complete", tokensUsed: 42, timeUsedSeconds: 3 } });
		await settle();
		expect(session.goal).toMatchObject({ kind: "set", goal: { status: "complete", objective: "ship" } });
		await session.changeGoal({ op: "clear" });
		expect(session.goal.kind).toBe("none");
	});

	test("auto compaction events and the state fallback show ongoing compaction", async () => {
		const { session, client } = await startSession();
		client.fire({ type: "auto_compaction_start" });
		expect(session.compaction.running).toBe("auto");
		client.fire({ type: "auto_compaction_end" });
		await settle();
		expect(session.compaction.running).toBeNull();
		client.getState = async () => ({ ...STATE, isCompacting: true });
		client.fire({ type: "turn_end" });
		await settle();
		expect(session.compaction.running).toBe("auto");
	});

	test("an unconfigured advisor refuses before sending a prompt", async () => {
		const { session, client } = await startSession();
		await expect(session.setAdvisor(true)).rejects.toThrow("Assign a model to the advisor role");
		expect(client.calls).toEqual([]);
	});

	test("refused advisor commands do not change its tracked state", async () => {
		const { session, client } = await startSession(null, { advisorModels: ["p/model"] });
		client.prompt = async () => { throw new Error("refused"); };
		await expect(session.setAdvisor(true)).rejects.toBeInstanceOf(PromptRefused);
		expect(session.advisor?.enabled).toBe(false);
	});

	test("maintenance prompt admission does not hold the short-RPC model lane or read state", async () => {
		const { session, client } = await startSession(null, { advisorModels: ["p/model"] });
		for (const run of [() => session.contextAction({ kind: "handoff" }), () => session.setAdvisor(true)]) {
			const admitted = Promise.withResolvers<string>();
			client.prompt = () => admitted.promise;
			const stateRead = spyOn(client, "getState");
			const prompt = run();
			await settle();
			await session.setAutoCompaction(false);
			expect(client.calls.at(-1)).toBe("auto false");
			expect(stateRead).toHaveBeenCalledTimes(1);
			admitted.resolve("local-command");
			await prompt;
			expect(stateRead).toHaveBeenCalledTimes(1);
			stateRead.mockRestore();
		}
	});

	test("a completed goal is invalidated by a new live goal or a different session", async () => {
		const { session, client } = await startSession();
		const complete = { objective: "done", status: "complete", tokensUsed: 42, timeUsedSeconds: 3 };
		client.fire({ type: "goal_updated", goal: complete });
		await settle();
		const active = { ...complete, objective: "next", status: "active" as const };
		client.getState = async () => ({ ...STATE, goal: { enabled: true, mode: "active", goal: active } });
		client.fire({ type: "goal_updated", goal: active });
		await settle();
		expect(session.goal).toMatchObject({ kind: "set", goal: { objective: "next" } });
		client.getState = async () => STATE;
		client.fire({ type: "goal_updated", goal: null });
		await settle();
		expect(session.goal.kind).toBe("none");
		client.fire({ type: "goal_updated", goal: complete });
		await settle();
		client.getState = async () => ({ ...STATE, sessionId: "session-2" });
		client.fire({ type: "turn_end" });
		await settle();
		expect(session.goal.kind).toBe("none");
	});

	test("a failed typed goal command reports once and refuses the prompt", async () => {
		const { session, client, updates } = await startSession();
		client.goal = async () => { throw new Error("goal refused"); };
		await expect(session.prompt(null, "/goal pause", [], "steer")).rejects.toBeInstanceOf(PromptRefused);
		expect(updates.filter(update => update.kind === "note").map(update => update.text)).toEqual(["Goal change failed: goal refused"]);
		expect(client.calls).toEqual([]);
	});
});

describe("DashboardSession streaming", () => {
	test("asks omp for deltas and hands every reader the whole reply rebuilt", async () => {
		const { client, updates } = await startSession();
		expect(client.writes).toContainEqual({ type: "set_event_filter", events: null, messageUpdates: "delta" });
		client.fire({ type: "message_start", messageId: "msg-1", message: { role: "assistant", content: [] } });
		client.fire({ type: "message_update", messageId: "msg-1", message: { role: "assistant" }, assistantMessageEvent: { type: "text_start", contentIndex: 0 } });
		client.fire({ type: "message_update", messageId: "msg-1", message: { role: "assistant" }, assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "Hi" } });
		const events = updates.flatMap(update => (update.kind === "event" ? [update.event as Record<string, unknown>] : []));
		expect(events.at(-1)?.message).toEqual({ role: "assistant", content: [{ type: "text", text: "Hi" }] });
	});

	test("a reply joined mid-stream asks for one whole frame, then deltas again", async () => {
		const { client, updates } = await startSession();
		const opened = client.writes.length;
		const delta = (text: string) => ({ type: "message_update", messageId: "msg-7", message: { role: "assistant" }, assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: text } });
		client.fire(delta("lost"));
		client.fire(delta("lost too"));
		expect(updates.some(update => update.kind === "event")).toBe(false);
		expect(client.writes.slice(opened)).toEqual([{ type: "set_event_filter", events: null, messageUpdates: "full" }]);
		client.fire({ ...delta("b"), assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "b", partial: { role: "assistant", content: [{ type: "text", text: "ab" }] } } });
		client.fire(delta("c"));
		expect(client.writes.slice(opened)).toEqual([
			{ type: "set_event_filter", events: null, messageUpdates: "full" },
			{ type: "set_event_filter", events: null, messageUpdates: "delta" },
		]);
		const events = updates.flatMap(update => (update.kind === "event" ? [update.event as Record<string, unknown>] : []));
		expect(events.at(-1)?.message).toEqual({ role: "assistant", content: [{ type: "text", text: "abc" }] });
	});
});

describe("DashboardSession prompt results and the continue shortcut", () => {
	test("a prompt that fails after its ack shows why, and one the cost cap refused leaves the reason to omp's own notice", async () => {
		const { session, client, updates } = await startSession();
		await session.prompt(null, "hello", [], "steer");
		client.settlePrompt("req_1", { agentInvoked: false, status: "error", error: { message: "skill not found" } });
		await session.prompt(null, "again", [], "steer");
		client.settlePrompt("req_2", { agentInvoked: true, status: "error", error: { message: "Cost cap reached", code: "cost_cap" } });
		expect(updates.filter(update => update.kind === "note").map(update => update.text)).toEqual(["Prompt failed: skill not found"]);
		expect(session.starting).toBeNull();
		expect(session.status).toBe("idle");
	});

	test("a message that is exactly a continue shortcut resumes the agent instead of prompting it", async () => {
		const { session, client } = await startSession();
		await session.prompt(null, ".", [], "steer");
		await session.prompt(null, "c", [], "followUp");
		await session.prompt(null, ". go on", [], "steer");
		expect(client.calls.filter(call => call === "resume" || call.startsWith("prompt"))).toEqual(["resume", "resume", "prompt . go on"]);
	});
});
