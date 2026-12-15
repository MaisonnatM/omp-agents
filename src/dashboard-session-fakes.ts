/** A fake omp for tests of `DashboardSession`: a client that records what the session sends and plays omp's events. */
import { spyOn } from "bun:test";
import type { Frame } from "./omp/collab";
import * as rpc from "./omp/rpc";
import { type AdmittedLaunch, PLAIN_LAUNCH, type RpcChild, type RpcClient, type RpcPromptResult, type RpcState } from "./omp/rpc";

export const STATE: RpcState = { sessionId: "session-1", fastModeEnabled: false, fastModeActive: false, autoCompactionEnabled: true, goal: null, isStreaming: false, isCompacting: false, queuedMessages: { steering: [], followUp: [] }, continueShortcuts: [".", "c"] };

/** Admits every directory: project trust has its own tests, and a spawn here only needs one. */
const ADMIT_ALL = async (): Promise<void> => {};
export const LAUNCH: AdmittedLaunch = { ...PLAIN_LAUNCH, admit: ADMIT_ALL };

/** An omp RPC client whose methods answer at once, records what the session sends omp, and lets a test play omp's events. */
export class FakeClient implements RpcClient {
	calls: string[] = [];
	/** Frames the session wrote to omp's stdin past the client. */
	writes: object[] = [];
	#listeners: ((event: Frame) => void)[] = [];
	#resultListeners: ((result: RpcPromptResult) => void)[] = [];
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
	switchSession: RpcClient["switchSession"] = async () => ({ cancelled: false });
	branch: RpcClient["branch"] = async () => ({ text: "", cancelled: false });
	newSession = async () => ({ cancelled: false });
	onSessionEvent = (listener: (event: Frame) => void) => {
		this.#listeners.push(listener);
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

	settlePrompt(id: string, result: Omit<RpcPromptResult, "id"> = { agentInvoked: true, status: "completed" }): void {
		for (const listener of this.#resultListeners) listener({ id, ...result });
	}
}

/** An omp process that never exits, driven through `client`; `startRpc` hands `onFrame` to the session. */
export function fakeOmp(client: FakeClient) {
	const child: RpcChild = { client, pid: 4242, exited: Promise.withResolvers<"detach" | "exit">().promise, write: frame => client.writes.push(frame), meta: { startedAt: 1, cwd: "/tmp/project" }, detach: () => {} };
	const omp = { onFrame: (_frame: Record<string, unknown>) => {} };
	spyOn(rpc, "startRpc").mockImplementation(async (_instanceId, _cwd, onFrame) => {
		omp.onFrame = onFrame;
		return child;
	});
	return omp;
}

