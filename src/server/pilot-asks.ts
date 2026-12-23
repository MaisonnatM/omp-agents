/**
 * The `ask_for_session` tool, with which a project's Pilot asks the user a question that one of its step sessions needs
 * answered: the card names that session, and the user's answer goes to it word for word as well as to the Pilot.
 */
import { randomUUID } from "node:crypto";
import { errorText, isObject } from "../json";
import type { RpcHostTool } from "../omp/module-types/rpc";
import { PLAIN_LAUNCH } from "../omp/rpc";
import { type Project, type ProjectList, type ProjectStep, pilotedBy } from "../shared/projects";
import type { AskQuestion, AskReply, UserAnswer, UserRequest } from "../shared/sessions";
import type { SessionJoin } from "./start";

export const ASK_FOR_SESSION_TOOL = "ask_for_session";

export interface PilotAsksDeps {
	/** Live session `instanceId`, which the dashboard started, and how to ask its user. */
	session(instanceId: string): { sessionId: string; ask(request: UserRequest, signal: AbortSignal): Promise<UserAnswer> } | undefined;
	/** The project list as saved now, which says which session is a project's Pilot and which hold its steps. */
	projects(): ProjectList;
	/** The title of session `sessionId`, running or not; `null` when it has none. */
	titleOf(sessionId: string): string | null;
	/** Sends `text` to session `sessionId`, once its turn ends when it works, resuming it when it stopped. */
	prompt(sessionId: string, text: string): Promise<unknown>;
}

/** The longest name of the receiving session that the card's top line shows; an untitled session's is its whole first prompt. */
const MAX_NAME = 80;

/** The questions of a tool call, for a card whose top line names `receiver`. */
function questionsOf(value: unknown, receiver: string): AskQuestion[] {
	if (!Array.isArray(value) || value.length === 0) throw new Error("questions must list one or more questions.");
	return value.map((item: unknown, index) => {
		if (!isObject(item) || typeof item.question !== "string" || item.question.trim() === "") throw new Error(`Question ${index + 1} has no text.`);
		const options = (Array.isArray(item.options) ? item.options : []).map((option: unknown) => {
			if (!isObject(option) || typeof option.label !== "string" || option.label.trim() === "") throw new Error(`Question ${index + 1} has an option with no label.`);
			return { label: option.label.trim(), description: typeof option.description === "string" ? option.description.trim() || null : null };
		});
		if (options.length === 0) throw new Error(`Question ${index + 1} needs at least one option; the user can always type another answer.`);
		if (new Set(options.map(option => option.label)).size < options.length) throw new Error(`Question ${index + 1} has two options with the same label.`);
		const recommended = typeof item.recommended === "number" && options[item.recommended] ? item.recommended : null;
		return { id: `q${index}`, question: item.question.trim(), header: `Answer goes to ${receiver}`, options, multi: item.multi === true, recommended };
	});
}

const picksOf = (reply: AskReply | undefined): string[] => (reply ? [...reply.selected, ...(reply.custom === null ? [] : [reply.custom])] : []);

/** Each question with the user's answer, word for word. */
const answered = (questions: readonly AskQuestion[], replies: readonly AskReply[]): string =>
	questions.map(({ id, question }) => `Question: ${question}\n\nAnswer: ${picksOf(replies.find(reply => reply.id === id)).join("\n") || "(left blank)"}`).join("\n\n");

export class PilotAsks {
	readonly #deps: PilotAsksDeps;

	constructor(deps: PilotAsksDeps) {
		this.#deps = deps;
	}

	/** How session `instanceId` joins the server: with its own ask tool. */
	join(instanceId: string): SessionJoin {
		return { rpc: { ...PLAIN_LAUNCH, tools: [this.#toolFor(instanceId)] }, attach() {} };
	}

	/** The project session `pilotId` is the Pilot of, and the step left to do that session `sessionId` holds in it; the reason when either is missing. */
	#stepFor(pilotId: string, sessionId: string): { project: Project; step: ProjectStep } | { error: string } {
		const project = pilotedBy(this.#deps.projects(), pilotId);
		if (!project) return { error: "This session is not a project's Pilot; ask the user with ask." };
		const step = sessionId === pilotId ? undefined : project.steps.find(each => !each.done && each.sessionId === sessionId);
		return step ? { project, step } : { error: `Session ${sessionId} holds no step left to do in project "${project.name}".` };
	}

	/** The ask tool of session `caller`. */
	#toolFor(caller: string): RpcHostTool {
		return {
			name: ASK_FOR_SESSION_TOOL,
			label: "Ask for a step session",
			description: [
				"For a project's Pilot only: ask the user a question that one of your step sessions needs answered.",
				"The card names that session, and the dashboard sends it the user's answer word for word, with the question; you get the same answer as this call's result, so never retype or forward it.",
				"Use ask for a question that concerns only you or the whole project.",
			].join(" "),
			parameters: {
				type: "object",
				properties: {
					session: { type: "string", description: "The full id of the step session the answer is for." },
					questions: {
						type: "array",
						minItems: 1,
						items: {
							type: "object",
							properties: {
								question: { type: "string", description: "The question, clear to someone who has not read the step session; its first line is the title." },
								options: {
									type: "array",
									minItems: 1,
									items: {
										type: "object",
										properties: { label: { type: "string" }, description: { type: "string" } },
										required: ["label"],
										additionalProperties: false,
									},
									description: "The answers to pick from; the card adds Other, for a typed one.",
								},
								multi: { type: "boolean", description: "Whether the user may pick several." },
								recommended: { type: "integer", minimum: 0, description: "The index of the option you recommend." },
							},
							required: ["question", "options"],
							additionalProperties: false,
						},
					},
				},
				required: ["session", "questions"],
				additionalProperties: false,
			},
			loadMode: "essential",
			execute: async ({ session: target, questions: asked }, { signal }) => {
				if (typeof target !== "string" || target.trim() === "") throw new Error("session must be a step session's id.");
				const receiver = target.trim();
				const pilot = this.#deps.session(caller);
				if (!pilot) throw new Error("Only a session the dashboard runs can ask for a step session.");
				const before = this.#stepFor(pilot.sessionId, receiver);
				if ("error" in before) throw new Error(before.error);
				const name = this.#deps.titleOf(receiver) ?? before.step.text;
				const questions = questionsOf(asked, name.length > MAX_NAME ? `${name.slice(0, MAX_NAME - 1).trimEnd()}…` : name);
				const answer = await pilot.ask({ id: `pilot-ask-${randomUUID()}`, title: questions[0]!.question, deadline: null, kind: "ask", questions }, signal);
				if (answer.kind !== "ask" || answer.answers.every(reply => picksOf(reply).length === 0)) return `The user gave no answer, so nothing went to session ${receiver}.`;
				const text = answered(questions, answer.answers);
				const undelivered = (reason: string): string => `${text}\n\nThis answer did not reach session ${receiver}: ${reason} Decide how to go on from the answer above.`;
				// The step may have changed hands while the question was open.
				const after = this.#stepFor(pilot.sessionId, receiver);
				if ("error" in after) return undelivered(after.error);
				try {
					await this.#deps.prompt(receiver, `The user's answer to a question the Pilot of project "${after.project.name}" asked for you, word for word:\n\n${text}`);
				} catch (err) {
					return undelivered(`${errorText(err)}.`);
				}
				return `${text}\n\nThe dashboard sent this answer word for word to session ${receiver}; do not send it again.`;
			},
		};
	}
}
