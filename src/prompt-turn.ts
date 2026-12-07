import type { RpcPromptResult } from "./omp/rpc";
import type { StartingPrompt } from "./transcript";

type PromptOutcome = Omit<RpcPromptResult, "id">;

/**
 * Whether a `prompt_result` failed where the session shows it nowhere else: after its ack, before the agent saw it. omp
 * reports a cost-cap refusal in its own notice too, and a turn's failure in that turn's reply.
 */
export function failedUnseen(outcome: PromptOutcome): outcome is PromptOutcome & { error: { message: string } } {
	return outcome.status === "error" && !outcome.agentInvoked && outcome.error !== undefined && outcome.error.code !== "cost_cap";
}

/** A main-agent prompt sent but not acked yet; {@link PromptTurn.send} opens it. */
export interface PendingPrompt {
	/** Ends the wait for the ack, whether it came or the send failed. */
	close(): void;
	/** Holds `prompt` as starting when omp admitted it while idle and neither its turn nor its `prompt_result` came first. */
	acked(prompt: StartingPrompt | null): void;
}

/** What {@link PromptTurn.interrupt} marks before an abort; after it, `unsent` holds the starting prompt unless its turn showed it. */
export interface StopMark {
	readonly unsent: () => StartingPrompt[];
}

/**
 * The main agent's turn and the prompt omp admitted while idle that has not shown yet.
 * omp acks a prompt before its turn starts, and its `agent_start`, user message, or `prompt_result` may each come before the ack.
 */
export class PromptTurn {
	/** Whether a turn runs, from its `agent_start` to the `agent_end` that gives the turn back, as `turnUpdate` reads it. */
	#running = false;
	#starting: StartingPrompt | null = null;
	/** The `agent_start`s seen, so a prompt whose turn started before its ack came back is not held as starting. */
	#turnStarts = 0;
	/** The live user messages seen, so Stop can tell whether the starting prompt's turn showed it. */
	#promptsShown = 0;
	/** For each prompt waiting for its ack, the ids of the `prompt_result`s that came meanwhile: its own may come first. */
	readonly #awaitingAck = new Set<Set<string>>();
	/** Texts omp takes as its continue shortcut when sent alone, from `get_state`. */
	continueShortcuts: readonly string[] = [];

	get running(): boolean {
		return this.#running;
	}

	get starting(): StartingPrompt | null {
		return this.#starting;
	}

	get busy(): boolean {
		return this.#running || this.#starting !== null;
	}

	/** Whether a message resumes the agent, as omp's terminal sends its continue shortcut, rather than prompting it: no user message shows and none is held as starting. */
	resumes(text: string, images: readonly unknown[]): boolean {
		return images.length === 0 && this.continueShortcuts.includes(text);
	}

	send(): PendingPrompt {
		const idle = !this.busy;
		const starts = this.#turnStarts;
		const settled = new Set<string>();
		this.#awaitingAck.add(settled);
		return {
			close: () => {
				this.#awaitingAck.delete(settled);
			},
			acked: prompt => {
				if (prompt && idle && this.#turnStarts === starts && !settled.has(prompt.id)) this.#starting = prompt;
			},
		};
	}

	/** A `prompt_result`: the prompt ended, with or without a turn. */
	result(id: string): void {
		for (const settled of this.#awaitingAck) settled.add(id);
		if (id === this.#starting?.id) this.#starting = null;
	}

	/** A live user message: the starting prompt shows in the conversation now. */
	shown(): void {
		this.#promptsShown++;
		this.#starting = null;
	}

	turnStarted(): void {
		this.#turnStarts++;
		this.#running = true;
	}

	turnEnded(): void {
		this.#running = false;
	}

	/** Lets go of the starting prompt, as an abort, a branch, a move, or the process exiting does. */
	release(): void {
		this.#starting = null;
	}

	/** Marks a stop before its abort, so the prompt omp drops unrun can go back to the composer after it. */
	interrupt(): StopMark {
		const starting = this.#starting;
		const shown = this.#promptsShown;
		return { unsent: () => (starting && this.#promptsShown === shown ? [starting] : []) };
	}
}
