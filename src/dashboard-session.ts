/**
 * A session this dashboard started: omp in RPC mode, a child process driven over
 * its stdio. Prompts, Stop, live events, and subagent progress all stay on this
 * machine. Like any session, its transcript is read from its session file.
 */
import { stat } from "node:fs/promises";
import { errorText, isObject, isTexts } from "./json";
import { type LiveRow, type LiveSession, type LiveUpdate, PromptRefused, turnUpdate } from "./live-session";
import { loadOmpConfig, loadSessionControlsConfig, type SessionControlsConfig } from "./omp/config";
import { connectedProviders, fastAvailable, modelEntries } from "./omp/models";
import { type AdmittedLaunch, parseRpcGoal, parseRpcLoop, type RpcChild, type RpcClient, type RpcGoal, type RpcLaunch, type RpcState, withdrawn } from "./omp/rpc";
import { endsMidTurn } from "./omp/sessions";
import { DELTA_FILTER, FULL_FILTER, StreamAssembler } from "./omp/stream-assembler";
import { type ModelEntry, type ModelOption, selectorOf } from "./shared/models";
import { type AgentRow, type ContextUsage, type Delivery, type FastMode, type HostStatus, type MessageQueue, type PromptImage, type UserAnswer, type UserRequest, type WithdrawnMessage } from "./shared/sessions";
import { advisorCommand, contextCommand, goalCommand, type AdvisorState, type CompactionState, type ContextAction, type GoalChange, type GoalSlot, type SessionGoal, type SessionLoop } from "./shared/session-controls";
import { promptAuthor } from "./shared/transcript";
import { failedUnseen, PromptTurn } from "./prompt-turn";
import { textOf } from "./session-entries";
import { contextOf, mergedAgent, parseSubagentFrame, type RpcAgent, rpcAgentRow, SUBAGENT_LIFECYCLE, SUBAGENT_PROGRESS } from "./subagents";
import { isUserPrompt, SKILL_PROMPT, skillArgs, type StartingPrompt } from "./transcript";
import { SerialLane } from "./serial-lane";
import { ASK_DIALOG_OPT_IN, PendingRequests, parseRpcRequest, rpcResponse } from "./user-requests";
import { goneText, type Opening, type ProcessPhase, reach, recordedCwd, withSessionVisuals } from "./dashboard-process";

export type DashboardUpdate =
	| LiveUpdate
	/** `ended`: {@link DashboardSession.end} stopped it. Otherwise it went down with the dashboard or on its own. */
	| { kind: "exited"; ended: boolean }
	/** omp appended to `path` without the lock churn that the file watcher reports on macOS, as a `!` command's record. */
	| { kind: "written"; path: string }
	/** The session moved to a new file and session id, so its views read that file from now on. */
	| { kind: "switched" }
	/** The main agent's {@link DashboardSession.starting} prompt changed. */
	| { kind: "starting" };

export interface ForkedSession {
	session: DashboardSession;
	/** Text of the prompt forked at. */
	prompt: string;
}

/** Session events after which the model, thinking level, or context size can have changed. */
const STATE_EVENTS = new Set(["turn_end", "model_changed", "thinking_level_changed", "auto_compaction_end", "manual_compaction_end", "goal_updated"]);

export class DashboardSession implements LiveSession {
	readonly instanceId: string;
	readonly startedAt: number;
	/** Where omp works; a `/move` changes it. */
	cwd: string;
	readonly pid: number;
	/** Ending the session deletes it with everything it wrote, as a private session's end does. */
	readonly private: boolean;
	sessionId: string;
	sessionFile: string | null;
	sessionName: string | null = null;
	#firstPrompt: string | null = null;
	model: string | null = null;
	thinkingLevel: string | null = null;
	/** Levels the current model accepts, `off` first. */
	thinkingLevels: string[] = [];
	/** The model switches asked for and not yet read back. */
	#switches = 0;
	/** `null` while the model has no priority tier for `/fast` to turn on. */
	fast: FastMode | null = null;
	context: ContextUsage | null = null;
	compaction: CompactionState = { auto: false, running: null, thresholdTokens: null };
	advisor: AdvisorState | null = null;
	goal: GoalSlot = { kind: "none", continues: false };
	/** From the `get_state` the session opened with, then each `loop_updated`, which omp sends on every change; a later state read could be older than the last update. */
	loop: SessionLoop | null;
	#config: SessionControlsConfig;
	#finishedGoal: { sessionId: string; goal: SessionGoal } | null = null;
	/** omp's own queues, from `get_state` and then each `queue_update`. */
	queue: MessageQueue;
	readonly #prompt = new PromptTurn();
	readonly #child: RpcChild;
	readonly #requests: PendingRequests;
	#agents = new Map<string, RpcAgent>();
	readonly #emit: (update: DashboardUpdate) => void;
	/** Whether the last prompt the user sent was a `/` command, whose `command_output` frames the conversation shows. */
	#userCommand = false;
	/** omp's process, as far as this session knows it. */
	#process: ProcessPhase = "running";
	/** Prompt, dequeue, promote, interrupt, flush, and edit, so an abort cannot land before the steer it should deliver. */
	readonly #turn = new SerialLane();
	/** Model setters and state reads share a lane, separate from ordered turn commands. */
	readonly #modelLane = new SerialLane();
	#refreshQueued = false;
	/** Whether the automatic `/rename` was sent for this session; one try, so a title omp never makes does not repeat the note. */
	#titled = false;
	/** Where the session moves once a turn ends with it idle, as its `move_session` tool asked; a later call replaces it. */
	#moveTo: string | null = null;
	/** Rebuilds the replies omp streams token by token into whole messages, as every reader of an event expects them. */
	readonly #stream = new StreamAssembler();
	/** Whether omp was asked for whole replies until a message this server joined mid-stream shows whole once. */
	#rejoining = false;

	private constructor(
		instanceId: string,
		cwd: string,
		child: RpcChild,
		requests: PendingRequests,
		state: RpcState,
		emit: (update: DashboardUpdate) => void,
		config: SessionControlsConfig,
		isPrivate: boolean,
	) {
		this.instanceId = instanceId;
		this.cwd = cwd;
		this.#child = child;
		this.#requests = requests;
		this.pid = child.pid;
		this.private = isPrivate;
		this.startedAt = child.meta.startedAt;
		this.#emit = emit;
		this.#config = config;
		this.advisor = config.advisorModels.length ? { enabled: config.advisorEnabled, models: config.advisorModels } : null;
		this.sessionId = state.sessionId;
		this.sessionFile = state.sessionFile ?? null;
		this.#applyState(state);
		this.queue = state.queuedMessages;
		this.loop = parseRpcLoop(state.loop);
		// A session this server attached to may be in a turn an earlier server started, streaming or compacting.
		// One that only waits on a background job gave its turn back; the job's result starts the next with its `agent_start`.
		if (state.isStreaming || state.isCompacting) this.#prompt.turnStarted();

		const { client } = child;
		client.onSessionEvent(event => this.#onEvent(event));
		client.onLoopUpdated(loop => {
			this.loop = parseRpcLoop(loop);
			emit({ kind: "roster" });
		});
		// omp keeps the filter across servers, so a reattached omp may stream deltas already; one it cannot rebuild asks for a whole frame once.
		child.write(DELTA_FILTER);
		client.onPromptResult(({ id, ...outcome }) => {
			if (failedUnseen(outcome)) this.#emit({ kind: "note", agentId: null, level: "error", text: `Prompt failed: ${outcome.error.message}` });
			if (id !== undefined) this.#change(() => this.#prompt.result(id));
		});
		client.onSubagentLifecycle(payload => this.#onSubagent(SUBAGENT_LIFECYCLE, payload));
		client.onSubagentProgress(payload => this.#onSubagent(SUBAGENT_PROGRESS, payload));
		void child.exited.then(how => {
			if (how === "detach") return;
			const ended = this.#process === "ending";
			this.#process = "exited";
			this.loop = null;
			this.#change(() => this.#prompt.release());
			requests.clear();
			emit({ kind: "exited", ended });
		});
	}

	/**
	 * Spawn omp in `cwd` with `launch`, on `model` and at `thinking` when they name one, and wait until it accepts commands.
	 * `emit` hears `instanceId` from spawn on, before this resolves. `isPrivate` when `launch` is a private session's.
	 */
	static start(
		instanceId: string,
		cwd: string,
		model: ModelOption | null,
		thinking: string | null,
		launch: AdmittedLaunch,
		emit: (update: DashboardUpdate) => void,
		isPrivate: boolean,
	): Promise<DashboardSession> {
		return DashboardSession.#spawn(instanceId, cwd, withSessionVisuals(launch), emit, isPrivate, async client => {
			if (model) await client.setModel(model.provider, model.id);
			if (thinking) {
				const levels = await client.getAvailableThinkingLevels();
				if (!levels.includes(thinking)) throw new Error(`This model does not support thinking level ${thinking}.`);
				await client.setThinkingLevel(thinking);
			}
		});
	}

	/**
	 * Spawn omp with `launch` holding the history of `sourceFile` before its user prompt `entryId`, as omp's
	 * `/branch` does. omp writes the fork to a new file; `sourceFile` is only read.
	 */
	static async fork(instanceId: string, sourceFile: string, entryId: string, launch: AdmittedLaunch, emit: (update: DashboardUpdate) => void): Promise<ForkedSession> {
		// omp would repair such a file in place on open.
		if (await endsMidTurn(sourceFile)) throw new Error("this session ended mid-turn. Resume it in omp once, then fork.");
		let prompt = "";
		const session = await DashboardSession.#spawn(instanceId, await recordedCwd(sourceFile), withSessionVisuals(launch), emit, false, async client => {
			if ((await client.switchSession({ sessionPath: sourceFile })).cancelled) throw new Error("an omp extension cancelled opening the session");
			try {
				const branched = await client.branch(entryId);
				if (branched.cancelled) throw new Error("an omp extension cancelled the branch");
				prompt = branched.text;
			} catch (err) {
				// omp records its exit in the session it holds, so leave the source before stopping.
				await client.newSession().catch(() => {});
				throw err;
			}
		});
		return { session, prompt };
	}

	/** Spawn omp holding exactly `sessionFile`, the copy `omp --resume` would open, which the caller picks with `continuationOf`. */
	static async resume(instanceId: string, sessionFile: string, launch: AdmittedLaunch, emit: (update: DashboardUpdate) => void): Promise<DashboardSession> {
		return DashboardSession.#spawn(instanceId, await recordedCwd(sessionFile), withSessionVisuals(launch), emit, false, async client => {
			if ((await client.switchSession({ sessionPath: sessionFile })).cancelled) throw new Error("an omp extension cancelled opening the session");
		});
	}

	/**
	 * Attach to session `instanceId`, whose omp a previous server started and left running, as it stands now: in the
	 * middle of a turn, with its questions and its subagents. `toolsFor` names the tools this server serves the session;
	 * `isPrivate` when it is a private session.
	 */
	static async reattach(instanceId: string, toolsFor: (sessionId: string) => RpcLaunch["tools"], emit: (update: DashboardUpdate) => void, isPrivate: boolean): Promise<DashboardSession> {
		return DashboardSession.#open(instanceId, emit, { kind: "attach" }, isPrivate, async child => {
			const { sessionId, sessionFile } = await child.client.getState();
			const tools = toolsFor(sessionId);
			if (tools.length > 0) await child.client.setCustomTools(tools);
			// omp runs already, so its session file decides only how this server shows it, never whether it runs.
			if (!sessionFile || !(await stat(sessionFile).catch(() => null))) return child.meta.cwd;
			return recordedCwd(sessionFile).catch(() => child.meta.cwd);
		});
	}

	/** Listens only once `prepare` is done, so the session reports the state `prepare` left it in. Questions count from spawn. */
	static #spawn(
		instanceId: string,
		cwd: string,
		launch: AdmittedLaunch,
		emit: (update: DashboardUpdate) => void,
		isPrivate: boolean,
		prepare: (client: RpcClient) => Promise<void>,
	): Promise<DashboardSession> {
		return DashboardSession.#open(instanceId, emit, { kind: "spawn", cwd, launch }, isPrivate, async child => {
			await prepare(child.client);
			return cwd;
		});
	}

	/** Opens the session on the omp `opening` reaches, once `prepare` readied it and named the directory it works in. */
	static async #open(
		instanceId: string,
		emit: (update: DashboardUpdate) => void,
		opening: Opening,
		isPrivate: boolean,
		prepare: (child: RpcChild) => Promise<string>,
	): Promise<DashboardSession> {
		const requests = new PendingRequests(() => emit({ kind: "roster" }));
		let session: DashboardSession | undefined;
		const onFrame = (frame: Record<string, unknown>): void => {
			if (frame.type === "session_info_update" || frame.type === "config_update") {
				if (session) session.#refresh();
				return;
			}
			if (frame.type === "command_output") {
				// The bare `/rename` that titles a session prints too; only a command the user typed shows its output.
				if (session && session.#userCommand && typeof frame.text === "string") emit({ kind: "note", agentId: null, level: "info", text: frame.text });
				return;
			}
			const change = parseRpcRequest(frame, Date.now());
			if (change?.kind === "add") requests.add(change.request, change.form);
			else if (change?.kind === "cancel") requests.remove(change.id);
		};
		// A spawn knows its directory up front, so its settings load while omp boots.
		const early = opening.kind === "spawn" ? { cwd: opening.cwd, config: loadSessionControlsConfig(opening.cwd) } : null;
		early?.config.catch(() => {});
		const { child, abandon } = await reach(instanceId, opening, onFrame);
		try {
			await child.client.setSubagentSubscription("progress");
			// An omp without the command answers it with an error and keeps asking in selects.
			child.write(ASK_DIALOG_OPT_IN);
			const cwd = await prepare(child);
			const config = await (early?.cwd === cwd ? early.config : loadSessionControlsConfig(cwd));
			// One round trip for the three reads. omp answers them in the order sent, so the state, asked last, is the newest,
			// and the session listens from right after it: an event in between would otherwise be lost.
			const { client } = child;
			const [levels, agents, state] = await Promise.all([client.getAvailableThinkingLevels(), client.getSubagents(), client.getState()]);
			session = new DashboardSession(instanceId, cwd, child, requests, state, emit, config, isPrivate);
			session.thinkingLevels = levels;
			// omp's snapshot has the fields of a lifecycle frame.
			for (const agent of agents) session.#onSubagent(SUBAGENT_LIFECYCLE, agent);
			return session;
		} catch (err) {
			await abandon();
			requests.clear();
			throw err;
		}
	}

	row(): LiveRow {
		return {
			source: "dashboard",
			instanceId: this.instanceId,
			pid: this.pid,
			sessionId: this.sessionId,
			sessionName: this.sessionName,
			cwd: this.cwd,
			model: this.model,
			thinkingLevel: this.thinkingLevel,
			thinkingLevels: this.thinkingLevels,
			switching: this.switching,
			fast: this.fast,
			compaction: this.compaction,
			advisor: this.advisor,
			goal: this.goal,
			loop: this.loop,
			private: this.private,
			...(this.#firstPrompt !== null && { firstPrompt: this.#firstPrompt }),
			context: this.context,
			startedAt: this.startedAt,
			status: this.status,
			control: { phase: "live", readOnly: false },
			agents: this.agents(),
			requests: this.requests(),
			queue: this.queue,
		};
	}

	transcriptPath(agentId: string | null): string | null {
		return agentId ? this.agentFile(agentId) : this.sessionFile;
	}

	/** A session this dashboard started follows its own process, which reports its exit, so the registry tells it nothing. */
	follow(): void {}

	/** Once its process exited. That reports itself ({@link DashboardUpdate} `exited`), so this catches only a session that exited before it was listed. */
	finished(): boolean {
		return this.#process === "exited";
	}

	/** omp keeps running, turn and all, and the next server attaches to it again ({@link reattach}). */
	async dispose(): Promise<void> {
		this.#process = "detached";
		this.#child.detach();
	}

	/** `working` from the ack of a prompt sent while idle, through its turn; `needs-input` over that while a question waits. */
	get status(): HostStatus {
		if (this.#requests.list().length > 0) return "needs-input";
		return this.#prompt.busy ? "working" : "idle";
	}

	/**
	 * The prompt omp admitted while the main agent was idle, from its ack until its turn shows it as a live user message,
	 * its `prompt_result` comes, or a stop, a switch to another file, or the exit ends it.
	 */
	get starting(): StartingPrompt | null {
		return this.#prompt.starting;
	}

	/** Whether a model switch is asked for and not yet read back. */
	get switching(): boolean {
		return this.#switches > 0;
	}

	requests(): UserRequest[] {
		return this.#requests.list();
	}

	/** Reply to a pending question; an answer the question cannot take, or one for a question already gone, is dropped. */
	answer(requestId: string, answer: UserAnswer): void {
		const form = this.#requests.form(requestId);
		if (!this.#requests.take(requestId, answer)) return;
		try {
			this.#child.write(rpcResponse(requestId, answer, form));
		} catch (err) {
			this.#fail("Answer failed", err);
		}
	}

	/** Shows `request` in this session as omp's own questions show, and resolves with the user's answer, or a cancel once `signal` aborts. */
	ask(request: UserRequest, signal: AbortSignal): Promise<UserAnswer> {
		return this.#requests.ask(request, signal);
	}

	agents(): AgentRow[] {
		return [...this.#agents.values()].map(rpcAgentRow);
	}

	agentFile(agentId: string): string | null {
		return this.#agents.get(agentId)?.sessionFile ?? null;
	}

	/**
	 * omp queues a prompt sent while a turn runs, as a steer or a follow-up, and starts one sent while idle. Its prompt runs
	 * the session's own slash-command and skill pipeline. A subagent takes every message as a steer: omp reaches only a
	 * running one, so a follow-up held until it stopped could never be sent. A message omp refuses is shown as a note and
	 * rejects with {@link PromptRefused}.
	 */
	async prompt(agentId: string | null, text: string, images: PromptImage[], delivery: Delivery): Promise<void> {
		this.#refuseUnlessRunning();
		if (agentId !== null && images.length > 0) throw new Error("omp sends a subagent text only.");
		if (agentId === null) {
			this.#firstPrompt ??= text;
			const command = goalCommand(text, this.goal.kind === "set" ? this.goal.goal : null);
			if (command !== null) return this.#goalPrompt(command, images);
		}
		if (agentId === null && text.startsWith("!")) {
			if (images.length > 0) throw new Error("A ! command takes no images.");
			return this.#shell(text);
		}
		const sent =
			agentId !== null
				? this.#noting("Message failed", () => this.#child.client.steerSubagent(agentId, text), agentId)
				: this.#prompt.resumes(text, images) ? this.#noting("Resume failed", () => this.#turn.run(() => { this.#refuseUnlessRunning(); return this.#child.client.resume(); }))
				: this.#noting("Prompt failed", () => this.#send(text, images, delivery));
		await sent.catch((err: unknown) => {
			throw new PromptRefused(errorText(err));
		});
		const command = agentId === null ? advisorCommand(text) : null;
		if (command && this.advisor) {
			this.advisor = { ...this.advisor, enabled: command === "toggle" ? !this.advisor.enabled : command === "on" };
			this.#emit({ kind: "roster" });
		}
	}

	async #goalPrompt(command: GoalChange | "show", images: PromptImage[]): Promise<void> {
		if (images.length > 0) throw new PromptRefused("A goal command takes no images.");
		try {
			if (command === "show") {
				await this.#modelLane.run(() => this.#readModelState("Goal refresh failed"));
				this.#emit({ kind: "note", agentId: null, level: "info", text: this.goal.kind === "set" ? `Goal ${this.goal.goal.status}: ${this.goal.goal.objective}` : "No goal is set." });
			} else await this.changeGoal(command);
		} catch (err) {
			throw new PromptRefused(errorText(err));
		}
	}

	/** Sends `text` and `images` to the main agent through the turn gate; rejects when omp does not take them. */
	async #send(text: string, images: PromptImage[], delivery: Delivery): Promise<void> {
		await this.#turn.run(() => this.#promptMain(text, images, delivery));
	}

	/**
	 * Prompts the main agent, and holds a prompt omp admitted while idle as {@link starting}. omp completes a builtin slash
	 * command itself without a turn or a `prompt_result`, so only a `/skill:` prompt among `/` prompts is held.
	 */
	async #promptMain(text: string, images: PromptImage[], delivery?: Delivery): Promise<void> {
		// omp may have exited while this prompt waited on the turn lane.
		this.#refuseUnlessRunning();
		this.#userCommand = text.startsWith("/");
		const pending = this.#prompt.send();
		const content = images.map(image => ({ type: "image" as const, ...image }));
		const id = await this.#child.client.prompt(text, content.length > 0 ? content : undefined, delivery).finally(() => pending.close());
		const local = text.startsWith("/") && !text.startsWith("/skill:");
		this.#change(() => pending.acked(id && !local ? { id, text, images } : null));
	}

	/** Rejects with {@link PromptRefused} once omp is no longer running for this server, which no client error would say plainly. */
	#refuseUnlessRunning(): void {
		const gone = goneText(this.#process);
		if (gone !== null) throw new PromptRefused(gone);
	}

	/** A `!` command, which omp runs in the session's directory and records in its file for the agent to see. */
	async #shell(text: string): Promise<void> {
		if (text.startsWith("!!")) throw new Error("omp's RPC mode cannot keep a command's output out of context. Use ! or the omp terminal.");
		// omp writes a fresh session's file only with its first reply, so a command run before it would show nowhere.
		if (!this.sessionFile || !(await stat(this.sessionFile).catch(() => null))) {
			throw new Error("omp saves this session with its first reply. Send a prompt before a ! command.");
		}
		const command = text.slice(1).trim();
		if (!command) throw new Error("! needs a command.");
		const file = this.sessionFile;
		await this.#child.client.bash(command).then(
			() => this.#emit({ kind: "written", path: file }),
			(err: unknown) => this.#fail("Shell command failed", err),
		);
	}

	async dequeue(agentId: string | null, queue: keyof MessageQueue, text: string): Promise<WithdrawnMessage | null> {
		return this.#turn.run(async () => {
			if (agentId !== null) return null;
			try {
				const { removed, images = [] } = await this.#child.client.removeQueuedMessage(text, queue);
				return removed ? withdrawn({ text, images }) : null;
			} catch (err) {
				this.#fail("Dequeue failed", err);
				return null;
			}
		});
	}

	async promote(agentId: string | null, text: string): Promise<boolean> {
		return this.#turn.run(async () => {
			if (agentId !== null) return false;
			try {
				return (await this.#child.client.promoteQueuedMessage(text)).promoted;
			} catch (err) {
				this.#fail("Send now failed", err);
				return false;
			}
		});
	}

	async interrupt(): Promise<WithdrawnMessage[]> {
		return this.#turn.run(() =>
			this.#noting("Stop failed", async () => {
				const mark = this.#prompt.interrupt();
				const { steering, followUp } = await this.#child.client.abortAndRestoreQueue();
				this.#change(() => this.#prompt.release());
				// omp's restore leaves out a prompt it admitted but never ran, so the composer gets it back from here.
				return [...mark.unsent(), ...steering, ...followUp].filter(({ text }) => promptAuthor(text).kind === "user").map(withdrawn);
			}),
		);
	}

	/** omp's queue as it stands now, not as the page last saw it: the turn may already have taken the steer. */
	flush(): void {
		void this.#turn
			.run(async () => {
				const { queuedMessages } = await this.#child.client.getState();
				if (queuedMessages.steering.length > 0) await this.#child.client.abort();
			})
			.catch((err: unknown) => this.#fail("Send now failed", err));
	}

	/** Replace user prompt `entryId` with `text` in this process, as omp's `/branch` then a prompt does, stopping a running turn first. */
	async editPrompt(entryId: string, text: string): Promise<void> {
		const { client } = this.#child;
		await this.#noting("Edit failed", () =>
			this.#turn.run(async () => {
				if (text.startsWith("!")) throw new Error("an edited prompt cannot be a ! command");
				if (this.#prompt.busy) {
					await client.abort();
					this.#change(() => this.#prompt.release());
				}
				if ((await client.branch(entryId)).cancelled) throw new Error("an omp extension cancelled the branch");
				const state = await client.getState();
				// omp keeps the directory on a branch, and writes a branch from the first prompt only with its reply.
				await this.#follow(state, this.cwd);
				this.queue = state.queuedMessages;
				this.#applyState(state);
				this.#emit({ kind: "switched" });
				await this.#promptMain(text, []);
			}),
		);
	}

	async cancelAgent(agentId: string): Promise<void> {
		if (this.#agents.get(agentId)?.status !== "running") return;
		await this.#noting("Cancel failed", () => this.#child.client.cancelSubagent(agentId), agentId);
	}

	/**
	 * Give the session `title` as the user's own. It takes the turn gate, so an automatic `/rename` already queued lands
	 * before it, and none starts after. omp answers `set_session_name` with no event, so a state read shows the title.
	 */
	async rename(title: string): Promise<void> {
		this.#titled = true;
		await this.#turn.run(async () => this.#child.write({ type: "set_session_name", name: title }));
		this.#refresh();
	}

	/** The models omp offers this session, from the providers you are connected to. */
	async models(): Promise<ModelEntry[]> {
		const [models, connected, config] = await Promise.all([this.#child.client.getAvailableModels(), connectedProviders(), loadOmpConfig(this.cwd)]);
		return modelEntries(models, config, connected);
	}

	/** Switches serialize with state reads; the flag is set before queuing so the page can show progress immediately. Rejects when omp refuses the switch. */
	setModel({ provider, id }: ModelOption, thinking: string | null): Promise<void> {
		this.#switches++;
		this.thinkingLevels = [];
		this.#emit({ kind: "roster" });
		return this.#modelLane.run(async () => {
			const { client } = this.#child;
			try {
				await client.setModel(provider, id);
				if (thinking) await client.setThinkingLevel(thinking);
			} catch (err) {
				this.#fail("Model switch failed", err);
				throw err;
			} finally {
				await this.#readModelState("Model state refresh failed");
				this.#switches--;
				this.#emit({ kind: "roster" });
			}
		});
	}

	setThinking(level: string): Promise<void> {
		return this.#modelLane.run(async () => {
			if (!this.thinkingLevels.includes(level)) return;
			await this.#noting("Thinking level switch failed", async () => {
				const levels = await this.#child.client.getAvailableThinkingLevels();
				if (!levels.includes(level)) return;
				await this.#child.client.setThinkingLevel(level);
			}).finally(() => this.#readModelState("Model state refresh failed"));
		});
	}

	setFast(enabled: boolean): Promise<void> {
		return this.#modelLane.run(async () => {
			await this.#noting("Fast mode switch failed", () => this.#child.client.setFastMode(enabled)).finally(() => this.#readModelState("Model state refresh failed"));
		});
	}

	async contextAction(action: ContextAction): Promise<void> {
		if (this.#prompt.busy || this.compaction.running) throw new Error("Wait for the turn to end, or stop it.");
		await this.prompt(null, contextCommand(action), [], "steer");
	}

	setAutoCompaction(enabled: boolean): Promise<void> {
		return this.#modelLane.run(() => this.#noting("Auto-compact switch failed", () => this.#child.client.setAutoCompaction(enabled)).finally(() => this.#readModelState("Context refresh failed")));
	}

	async setAdvisor(enabled: boolean): Promise<void> {
		if (!this.advisor) throw new Error("Assign a model to the advisor role in Settings > Models.");
		await this.prompt(null, `/advisor ${enabled ? "on" : "off"}`, [], "steer");
	}

	changeGoal(change: GoalChange): Promise<void> {
		return this.#modelLane.run(() => this.#noting("Goal change failed", async () => {
			const { client } = this.#child;
			if (change.op === "set") {
				if (this.goal.kind === "off") throw new Error(this.goal.reason);
				if ((await client.goal("get")).state) await client.goal("drop");
				await client.goal("create", { objective: change.objective, ...(change.tokenBudget === null ? {} : { tokenBudget: change.tokenBudget }) });
			} else {
				await client.goal(change.op === "clear" ? "drop" : change.op);
				if (change.op === "clear") this.#applyGoal(null, this.sessionId, true);
			}
		}).finally(() => this.#readModelState("Goal refresh failed")));
	}

	/** Stops omp, whose exit then reports as ended; a stop that fails leaves it running, so a later exit is no End. */
	async end(): Promise<void> {
		if (this.#process === "exited" || this.#process === "detached") return;
		this.#process = "ending";
		try {
			await this.#child.client.stop();
		} catch (err) {
			if (this.#process === "ending") this.#process = "running";
			throw err;
		}
	}

	/** Moves the session to `dir` as the user's `/move` does, once a turn ends with it idle: omp refuses `/move` while a turn runs. */
	moveAfterTurn(dir: string): void {
		this.#moveTo = dir;
	}

	/** Sends the move waiting for this turn's end, unless a turn runs again, which keeps it for the next one; a question left waiting does not. */
	#moveIfIdle(): void {
		const dir = this.#moveTo;
		if (dir === null || this.#prompt.busy) return;
		this.#moveTo = null;
		this.prompt(null, `/move ${dir}`, [], "steer").catch((err: unknown) => this.#fail(`Could not move to ${dir}`, err));
	}

	#fail(what: string, err: unknown, agentId: string | null = null): void {
		this.#emit({ kind: "note", agentId, level: "error", text: `${what}: ${errorText(err)}` });
	}

	/** Runs `work`, and shows its failure as an error note before rejecting with it. */
	async #noting<T>(what: string, work: () => Promise<T>, agentId: string | null = null): Promise<T> {
		try {
			return await work();
		} catch (err) {
			this.#fail(what, err, agentId);
			throw err;
		}
	}

	#onEvent(frame: unknown): void {
		const event = this.#stream.rebuild(frame);
		if (event === null) {
			// A reply that started before this server attached: its next frame comes whole, and the deltas after it apply to that.
			if (!this.#rejoining) this.#child.write(FULL_FILTER);
			this.#rejoining = true;
			return;
		}
		if (this.#rejoining && isObject(event) && event.type === "message_update") {
			this.#rejoining = false;
			this.#child.write(DELTA_FILTER);
		}
		this.#emit({ kind: "event", event });
		if (!isObject(event)) return;
		if (event.type === "manual_compaction_start" || event.type === "auto_compaction_start") {
			this.compaction = { ...this.compaction, running: event.type === "manual_compaction_start" ? "manual" : "auto" };
			this.#emit({ kind: "roster" });
		}
		if (event.type === "goal_updated") {
			const goal = parseRpcGoal(event.goal);
			if (goal?.status === "complete") this.#applyGoal(goal, this.sessionId);
		}
		if ((event.type === "message_start" || event.type === "message_end") && isObject(event.message) && isUserPrompt(event.message)) {
			this.#change(() => this.#prompt.shown());
		}
		const turn = turnUpdate(event);
		if (turn?.kind === "turn-started") {
			this.#change(() => this.#prompt.turnStarted());
			this.#emit(turn);
		} else if (turn?.kind === "turn-ended") {
			// Before the change that shows the session idle, so a listener can hold a session a usage limit stopped first.
			this.#emit(turn);
			this.#change(() => this.#prompt.turnEnded());
			this.#moveIfIdle();
			this.#refresh();
		} else if (event.type === "queue_update" && isTexts(event.steering) && isTexts(event.followUp)) {
			this.queue = { steering: event.steering, followUp: event.followUp };
			this.#emit({ kind: "roster" });
		} else if (
			event.type === "message_end" && isObject(event.message) && isUserPrompt(event.message) && promptAuthor(event.message.customType === SKILL_PROMPT ? skillArgs(event.message) : textOf(event.message.content)).kind === "user" && this.sessionName === null && !this.#titled
		) {
			// omp's RPC mode titles no prompt itself; a bare `/rename` makes omp title the session from the prompt it now holds.
			// A `/skill:` prompt is a custom message, not a user one, and omp's title context reads it as the user's prompt; its text is the skill's, its arguments what the user typed.
			// Through the turn gate, `/rename` can land after the turn's last state event, so read the title it made here.
			this.#titled = true;
			void this.#turn
				.run(() => this.#child.client.prompt("/rename"))
				.then(() => this.#refresh())
				.catch((err: unknown) => this.#fail("Titling failed", err));
		} else if (typeof event.type === "string" && STATE_EVENTS.has(event.type)) this.#refresh();
	}

	#applyState(state: RpcState): void {
		this.sessionName = state.sessionName ?? this.sessionName;
		this.model = state.model ? selectorOf(state.model) : this.model;
		this.thinkingLevel = state.thinkingLevel ?? null;
		this.context = contextOf(state.contextUsage);
		this.fast = state.model && fastAvailable(state.model) ? { enabled: state.fastModeEnabled, active: state.fastModeActive } : null;
		this.compaction = { auto: state.autoCompactionEnabled, running: state.isCompacting ? this.compaction.running ?? "auto" : null, thresholdTokens: this.context ? this.#config.compactionThreshold(state.model, this.context.window) : null };
		this.#applyGoal(state.goal?.goal ?? null, state.sessionId);
		this.#prompt.continueShortcuts = state.continueShortcuts;
	}

	/** A completed goal stays visible until explicitly cleared, replaced, or the session changes. */
	#applyGoal(native: RpcGoal | null, sessionId: string, cleared = false): void {
		if (cleared || this.#finishedGoal?.sessionId !== sessionId || (native && native.status !== "complete")) this.#finishedGoal = null;
		const goal: SessionGoal | null = native && native.status !== "dropped" ? { objective: native.objective, status: native.status, tokensUsed: native.tokensUsed, tokenBudget: native.tokenBudget ?? null, timeUsedSeconds: native.timeUsedSeconds } : null;
		if (goal?.status === "complete") this.#finishedGoal = { sessionId, goal };
		const shown = goal ?? this.#finishedGoal?.goal;
		this.goal = shown ? { kind: "set", goal: shown, continues: this.#config.goalContinues }
			: !this.#config.goalEnabled ? { kind: "off", reason: "Goal mode is off in this workspace's .omp/config.yml." }
			: { kind: "none", continues: this.#config.goalContinues };
	}

	/** Coalesce bursts while one read waits, without letting a read overtake a model setter. */
	#refresh(): void {
		if (this.#refreshQueued) return;
		this.#refreshQueued = true;
		void this.#modelLane.run(() => {
			this.#refreshQueued = false;
			// A failure means the process exited; `exited` reports it.
			return this.#readModelState(null);
		});
	}

	async #readModelState(failure: string | null): Promise<void> {
		try {
			const [state, levels] = await Promise.all([this.#child.client.getState(), this.#child.client.getAvailableThinkingLevels()]);
			const moved = await this.#follow(state);
			this.#applyState(state);
			this.thinkingLevels = levels;
			if (moved) this.#change(() => this.#prompt.release());
			this.#emit({ kind: moved ? "switched" : "roster" });
		} catch (err) {
			if (failure) this.#fail(failure, err);
		}
	}

	/**
	 * Whether omp now holds another file, as after `/move` or a branch; the session then works where that file's header
	 * says, or in `cwd` when the caller knows it.
	 */
	async #follow(state: RpcState, cwd?: string): Promise<boolean> {
		const file = state.sessionFile ?? null;
		if (file === this.sessionFile) return false;
		if (cwd === undefined) {
			// omp writes a moved session with no reply yet only with that reply, so the session follows on a later read.
			if (file && !(await stat(file).catch(() => null))) return false;
			cwd = file ? await recordedCwd(file) : this.cwd;
		}
		if (cwd !== this.cwd) this.#config = await loadSessionControlsConfig(cwd);
		this.sessionFile = file;
		this.cwd = cwd;
		if (state.sessionId !== this.sessionId) {
			this.sessionId = state.sessionId;
			this.#titled = false;
			this.#agents.clear();
		}
		return true;
	}

	/** Runs a {@link PromptTurn} transition, then tells the page what it changed. */
	#change(transition: () => void): void {
		const status = this.status;
		const starting = this.#prompt.starting;
		transition();
		if (this.#prompt.starting !== starting) this.#emit({ kind: "starting" });
		if (this.status !== status) this.#emit({ kind: "roster" });
	}

	#onSubagent(channel: string, payload: unknown): void {
		const frame = parseSubagentFrame(channel, payload);
		if (!frame) return;
		this.#agents.set(frame.id, mergedAgent(this.#agents.get(frame.id), frame));
		this.#emit({ kind: "roster" });
	}
}
