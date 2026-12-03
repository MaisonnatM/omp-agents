/**
 * Sends the scheduled messages and starts the scheduled sessions once their time comes.
 * A send is claimed on disk before it goes, so a second tick or the next server never sends it twice; one that a stopped
 * server left sending fails rather than going again, since it may have reached its session.
 */
import { errorText } from "../json";
import type { LiveSession } from "../live-session";
import { displayPath } from "../paths";
import type { WaitingWork } from "../shared/resources";
import { CONTINUE_PROMPT, isDueSend, type ScheduledTarget } from "../shared/scheduled";
import type { StartRequest, StartResult } from "../shared/sessions";
import type { ScheduledFile } from "./scheduled-file";

/** A live session as the runner reaches it: it sends the text as a follow-up while a turn runs, else as a prompt. */
type Recipient = Pick<LiveSession, "prompt">;

export interface ScheduledRunnerDeps {
	file: ScheduledFile;
	start(request: StartRequest): Promise<StartResult>;
	/** The live session that continues `sessionId`, else that session resumed; rejects when it does not resume. */
	reach(sessionId: string): Promise<Recipient>;
	now(): number;
	/** The scheduled sends changed; every socket should hear them. */
	onChange(): void;
	/** Why unattended work waits now, such as memory pressure or load; `null` when a due send may go. */
	holdsUnattended(): string | null;
}

export const STOPPED_WHILE_SENDING = "The dashboard stopped while it sent this. Check the session before you send it again.";

export class ScheduledRunner {
	readonly #deps: ScheduledRunnerDeps;

	constructor(deps: ScheduledRunnerDeps) {
		this.#deps = deps;
	}

	/** Fails the sends a stopped server left sending. Called by the server that sends them, when it starts or takes over. */
	recover(): void {
		const { file, now } = this.#deps;
		file.reload();
		const stranded = file.value.filter(send => send.state.phase === "sending");
		for (const send of stranded) file.failed(send.id, STOPPED_WHILE_SENDING, now());
		if (stranded.length > 0) this.#deps.onChange();
	}

	/** Sends every send whose time came, soonest first, while unattended work may start; the rest wait for a later tick. */
	async tick(): Promise<void> {
		const { file, now } = this.#deps;
		file.reload();
		const at = now();
		for (const send of file.value.filter(candidate => isDueSend(candidate, at))) {
			if (this.#deps.holdsUnattended() !== null) return;
			await this.sendNow(send.id);
		}
	}

	/** The waiting sends whose time came, soonest first, which the Resources page lists while unattended work waits. */
	waiting(): WaitingWork[] {
		const at = this.#deps.now();
		return this.#deps.file.value
			.filter(send => isDueSend(send, at))
			.toSorted((a, b) => a.at - b.at)
			.map(({ target, at: since }) => ({ kind: target.kind, label: labelOf(target), since }));
	}

	/** Sends `id` now, whatever its time and whatever holds unattended work, or tries a failed one again; a send already under way sends once. */
	async sendNow(id: string): Promise<void> {
		const { file, now, onChange } = this.#deps;
		const send = file.claim(id);
		if (!send) return;
		onChange();
		try {
			await this.#deliver(send.target);
			file.sent(id);
		} catch (error) {
			file.failed(id, errorText(error), now());
		}
		onChange();
	}

	async #deliver(target: ScheduledTarget): Promise<void> {
		switch (target.kind) {
			case "start": {
				const result = await this.#deps.start(target.request);
				if (!result.ok) throw new Error(result.error);
				return;
			}
			case "message":
				return (await this.#deps.reach(target.sessionId)).prompt(null, target.text, [], "followUp");
			case "continue":
				return (await this.#deps.reach(target.sessionId)).prompt(null, CONTINUE_PROMPT, [], "followUp");
			default: {
				const unhandled: never = target;
				return unhandled;
			}
		}
	}
}

/** How the Resources page names a send that waits: the new session's folder, the message's first line, or the continue's provider. */
function labelOf(target: ScheduledTarget): string {
	switch (target.kind) {
		case "start":
			return displayPath(target.request.cwd);
		case "message":
			return target.text.trim().split("\n")[0] ?? "";
		case "continue":
			return target.provider;
		default: {
			const unhandled: never = target;
			return unhandled;
		}
	}
}
