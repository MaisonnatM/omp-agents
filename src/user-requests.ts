/**
 * Questions a live session waits on, from either transport: omp's RPC `extension_ui_request`
 * frames for dashboard sessions and Collab `ui-request` frames for terminal sessions.
 */
import { fileURLToPath } from "node:url";
import { isObject, str } from "./json";
import type { ChoiceField, FormBlock, FormField, HtmlForm, HtmlFormValue } from "./omp/module-types/rpc";
import { htmlForm, htmlFormData } from "./omp/modules";
import type { AskQuestion, AskReply, RequestOption, UserAnswer, UserRequest } from "./shared/sessions";

function parseOptions(options: unknown, details: unknown): RequestOption[] | null {
	if (!Array.isArray(options)) return null;
	const rows: RequestOption[] = [];
	for (const [index, option] of options.entries()) {
		// Collab rows are a label or `{ label, description }`; RPC rows are labels with descriptions alongside.
		const label = typeof option === "string" ? option : isObject(option) ? str(option.label) : undefined;
		if (label === undefined) return null;
		const detail = isObject(option) ? option : Array.isArray(details) && isObject(details[index]) ? details[index] : null;
		const description = detail ? str(detail.description)?.trim() || null : null;
		rows.push({ label, description });
	}
	return rows;
}

/**
 * A select's checkbox rows from omp's `selectionMarker`, `markableCount`, and `checkedIndices`, which RPC and Collab
 * frames share: an `ask` multi-select question sent step by step, whose trailing rows, such as Done selecting, are actions.
 */
function checkboxesOf(frame: Record<string, unknown>, options: RequestOption[]): { checkboxes: number; checked: number[] } {
	if (frame.selectionMarker !== "checkbox") return { checkboxes: 0, checked: [] };
	const markable = frame.markableCount;
	const checkboxes = typeof markable === "number" && Number.isInteger(markable) && markable >= 0 && markable <= options.length ? markable : options.length;
	const checked = Array.isArray(frame.checkedIndices)
		? frame.checkedIndices.filter((index): index is number => Number.isInteger(index) && index >= 0 && index < checkboxes)
		: [];
	return { checkboxes, checked };
}

/** omp's `RpcAskDialogQuestion`s, or `null` when any is malformed. */
function parseAskQuestions(value: unknown): AskQuestion[] | null {
	if (!Array.isArray(value) || value.length === 0) return null;
	const questions: AskQuestion[] = [];
	for (const item of value) {
		if (!isObject(item)) return null;
		const id = str(item.id);
		const question = str(item.question);
		const options = parseOptions(item.options, null);
		if (id === undefined || question === undefined || !options) return null;
		const recommended = typeof item.recommended === "number" && Number.isInteger(item.recommended) && item.recommended >= 0 && item.recommended < options.length ? item.recommended : null;
		questions.push({ id, question, header: str(item.header)?.trim() || null, options, multi: item.multi === true, recommended });
	}
	return questions;
}

/** The first question of an `ask` tool call's arguments `args`, on one line, from its questions or its HTML form; `null` when they hold none. */
export function askTitle(args: Record<string, unknown>): string | null {
	const html = str(args.html);
	const questions = html === undefined ? parseAskQuestions(args.questions) : formQuestions(htmlForm.parseHtmlForm(html));
	return questions?.[0]?.question.split("\n", 1)[0] ?? null;
}

/** A choice field's option labels, told apart by value where two read the same. */
export function formOptionLabels(field: ChoiceField): string[] {
	const labels = field.options.map(option => htmlForm.spansText(option.label).replace(/\s+/g, " ").trim() || option.value);
	return labels.map((label, index) => (labels.indexOf(label) === index ? label : `${label} (${field.options[index]!.value})`));
}

/** A question's text: its title line, then the form text a host that draws the form shows around it, which the card shows under the title. */
function withContext(title: string, context: readonly string[]): string {
	const body = context.map(part => part.trim()).filter(Boolean);
	return body.length === 0 ? title : `${title}\n\n${body.join("\n\n")}`;
}

/** The question that lets the user read a form with nothing to answer and send it as it is. */
const READ_QUESTION = "Read this, then continue";

/** The path of the picture `block` shows on this computer: a local path as written, or a `file:` URL's; `null` for a web or inline picture, which the page never fetches. A scheme has two letters at least: one is a Windows drive. */
function picturePath(block: FormBlock): string | null {
	if (block.kind !== "image") return null;
	if (block.src.startsWith("file:")) {
		try {
			return fileURLToPath(block.src);
		} catch {
			// No path here: another host's share, or on Windows one without a drive.
			return null;
		}
	}
	return /^[a-z][a-z\d+.-]+:/i.test(block.src) ? null : block.src;
}

/**
 * The pictures each named field shows, by the rule omp's `fieldContexts` gives a field its text: those since the named
 * field before it, and for the last field those after it too. `loose` holds every picture when no field is named.
 */
function fieldPictures(form: HtmlForm): { byField: Map<FormField, string[]>; loose: string[] } {
	const byField = new Map<FormField, string[]>();
	let pending: string[] = [];
	let last: string[] | undefined;
	for (const block of form.sections.flatMap(section => section.blocks)) {
		if (block.kind === "field") {
			if (!block.field.name) continue;
			byField.set(block.field, pending);
			last = pending;
			pending = [];
			continue;
		}
		const path = picturePath(block);
		if (path !== null) pending.push(path);
	}
	last?.push(...pending);
	return { byField, loose: last ? [] : pending };
}

/** `question` with `images`, left without the key when there are none. */
const withImages = (question: AskQuestion, images: string[]): AskQuestion => (images.length === 0 ? question : { ...question, images });

/**
 * One `ask` question per named field of omp's `ask` tool form, then one per named `<booldeck>` card: a choice field's
 * enabled options, none for a text field, answered by typing, and a card's two sides. Each question carries the form
 * text around it; with no named field, the text outside the cards leads the first card's, and a form with nothing to
 * answer asks one question to continue, so omp always gets its answer.
 */
export function formQuestions(form: HtmlForm): AskQuestion[] {
	const titles = htmlFormData.fieldQuestions(form);
	const contexts = htmlFormData.fieldContexts(form);
	const pictures = fieldPictures(form);
	const fields = form.fields.flatMap((field): AskQuestion[] => {
		if (!field.name) return [];
		const title = titles.get(field) ?? field.name;
		const context = [contexts.get(field) ?? ""];
		const images = pictures.byField.get(field) ?? [];
		if (field.kind === "text") {
			const prefill = field.value === "" ? "" : ` (default: ${field.value})`;
			return [withImages({ id: field.name, question: withContext(`${title}${prefill}`, context), header: null, options: [], multi: false, recommended: null }, images)];
		}
		const labels = formOptionLabels(field);
		const enabled = field.options.flatMap((option, index) => (option.disabled ? [] : [index]));
		const checked = enabled.findIndex(index => field.options[index]!.checked);
		const options = enabled.map(index => ({ label: labels[index]!, description: null }));
		return [withImages({ id: field.name, question: withContext(title, context), header: null, options, multi: field.multi, recommended: checked < 0 ? null : checked }, images)];
	});
	const loose = fields.length === 0 ? htmlFormData.formContext(form) : [];
	const cards = form.cards
		.filter(card => card.name)
		.map((card, index): AskQuestion => {
			const first = index === 0;
			const context = [...(first ? loose : []), htmlFormData.cardContext(card)];
			const images = [...(first ? pictures.loose : []), ...card.blocks.flatMap(block => picturePath(block) ?? [])];
			const options = [card.yes, card.no].map(label => ({ label, description: null }));
			return withImages({ id: card.name, question: withContext(htmlFormData.cardQuestion(card), context), header: null, options, multi: false, recommended: null }, images);
		});
	const questions = [...fields, ...cards];
	if (questions.length > 0) return questions;
	return [
		withImages({ id: "continue", question: withContext(READ_QUESTION, loose), header: null, options: [{ label: "Continue", description: null }], multi: false, recommended: null }, pictures.loose),
	];
}

/**
 * omp's form `data` for `answers` to `form`'s questions: the form's defaults, then each field's answer, where a blank text
 * answer keeps its default, then each card's side, `true` for its yes and `false` for its no; a card left without a side is skipped.
 */
function formData(form: HtmlForm, answers: AskReply[]): Record<string, HtmlFormValue | boolean> {
	const data: Record<string, HtmlFormValue | boolean> = htmlFormData.defaultFormData(form);
	const named = form.fields.filter(field => field.name);
	const cards = form.cards.filter(card => card.name);
	answers.forEach((reply, index) => {
		const field = named[index];
		if (!field) {
			const card = cards[index - named.length];
			const side = reply.selected[0];
			if (card && side !== undefined) data[card.name] = side === card.yes;
			return;
		}
		const value =
			field.kind === "text"
				? htmlFormData.textValue(field, reply.custom ?? field.value)
				: htmlFormData.choiceValue(field, new Set(reply.selected.map(label => formOptionLabels(field).indexOf(label))), reply.custom ?? undefined);
		if (value === undefined) delete data[field.name!];
		else data[field.name!] = value;
	});
	return data;
}

/** What one RPC `extension_ui_request` does to the pending questions, or `null` for frames that ask nothing. A form keeps its parse to build the answer. */
export type RpcRequestChange = { kind: "add"; request: UserRequest; form?: HtmlForm } | { kind: "cancel"; id: string } | null;

/** omp's `RpcExtensionUIRequest` (src/modes/rpc/rpc-types.ts), received at `now`. */
export function parseRpcRequest(frame: Record<string, unknown>, now: number): RpcRequestChange {
	const id = str(frame.id);
	if (id === undefined) return null;
	if (frame.method === "cancel") {
		const target = str(frame.targetId);
		return target === undefined ? null : { kind: "cancel", id: target };
	}
	const deadline = typeof frame.timeout === "number" && frame.timeout > 0 ? now + frame.timeout : null;
	const toolCallId = str(frame.toolCallId);
	const parentToolCallId = str(frame.parentToolCallId);
	const base = { id, deadline, ...(toolCallId !== undefined && { toolCallId }), ...(parentToolCallId !== undefined && { parentToolCallId }) };
	if (frame.method === "ask") {
		const questions = parseAskQuestions(frame.questions);
		return questions && { kind: "add", request: { ...base, title: questions[0]!.question, kind: "ask", questions } };
	}
	if (frame.method === "form") {
		const html = str(frame.html);
		if (html === undefined) return null;
		const form = htmlForm.parseHtmlForm(html);
		const questions = formQuestions(form);
		return { kind: "add", request: { ...base, title: questions[0]!.question.split("\n", 1)[0]!, kind: "ask", questions }, form };
	}
	const title = str(frame.title);
	if (title === undefined) return null;
	switch (frame.method) {
		case "select": {
			const options = parseOptions(frame.options, frame.optionDetails);
			return options ? { kind: "add", request: { ...base, title, kind: "select", options, ...checkboxesOf(frame, options) } } : null;
		}
		case "confirm":
			return { kind: "add", request: { ...base, title, kind: "confirm", message: str(frame.message) ?? "" } };
		case "input":
			return {
				kind: "add",
				request: { ...base, title, kind: "text", field: frame.secret === true ? "secret" : "line", placeholder: str(frame.placeholder) ?? null, prefill: "" },
			};
		case "editor":
			return {
				kind: "add",
				request: { ...base, title, kind: "text", field: "lines", placeholder: null, prefill: str(frame.prefill) ?? "" },
			};
		default:
			return null;
	}
}

/** The command that has omp send each `ask` call whole, as one `ask` request, instead of a chain of selects. */
export const ASK_DIALOG_OPT_IN = { type: "set_ask_dialog", enabled: true };

/** omp's `RpcExtensionUIResponse` for `answer` to request `id`; an answer to a `form` request carries its `data`. */
export function rpcResponse(id: string, answer: UserAnswer, form?: HtmlForm): Record<string, unknown> {
	switch (answer.kind) {
		case "value":
			return { type: "extension_ui_response", id, value: answer.value };
		case "confirm":
			return { type: "extension_ui_response", id, confirmed: answer.confirmed };
		case "ask":
			if (form) return { type: "extension_ui_response", id, data: formData(form, answer.answers) };
			return {
				type: "extension_ui_response",
				id,
				answers: answer.answers.map(reply => ({ id: reply.id, selectedOptions: reply.selected, ...(reply.custom === null ? {} : { customInput: reply.custom }) })),
			};
		case "cancel":
			return { type: "extension_ui_response", id, cancelled: true };
	}
}

/** A Collab `CollabUiRequest` (pi-wire); only writable guests receive one. */
export function parseCollabRequest(value: unknown): UserRequest | null {
	if (!isObject(value) || typeof value.reqId !== "number") return null;
	const title = str(value.title);
	if (title === undefined) return null;
	const base = { id: String(value.reqId), title, deadline: null };
	if (value.kind === "editor") {
		return { ...base, kind: "text", field: "lines", placeholder: null, prefill: str(value.prefill) ?? "" };
	}
	if (value.kind !== "select") return null;
	const options = parseOptions(value.options, null);
	if (!options) return null;
	return { ...base, kind: "select", options, ...checkboxesOf(value, options) };
}

/**
 * Whether `answer` is a reply `request` can take: one of its rows, text for a text field, yes or no for a confirm, and for
 * an `ask` one answer per question in order, each of known distinct rows, with at most one pick or typed text when single-select.
 */
function fits(request: UserRequest, answer: UserAnswer): boolean {
	if (answer.kind === "cancel") return true;
	switch (request.kind) {
		case "select":
			return answer.kind === "value" && request.options.some(option => option.label === answer.value);
		case "text":
			return answer.kind === "value";
		case "confirm":
			return answer.kind === "confirm";
		case "ask":
			return (
				answer.kind === "ask" &&
				answer.answers.length === request.questions.length &&
				request.questions.every((question, index) => {
					const reply = answer.answers[index]!;
					const known = reply.selected.every(label => question.options.some(option => option.label === label));
					const picks = reply.selected.length + (reply.custom === null ? 0 : 1);
					return reply.id === question.id && known && new Set(reply.selected).size === reply.selected.length && (question.multi || picks <= 1);
				})
			);
	}
}

/** One session's pending questions in arrival order. A question with a deadline leaves on its own when omp stops waiting. */
export class PendingRequests {
	#pending = new Map<string, { request: UserRequest; form: HtmlForm | undefined; timer: NodeJS.Timeout | undefined }>();
	/** The questions the dashboard itself asks, by id: each resolves with its answer, which never reaches omp. */
	#own = new Map<string, (answer: UserAnswer) => void>();
	readonly #onChange: () => void;

	constructor(onChange: () => void) {
		this.#onChange = onChange;
	}

	list(): UserRequest[] {
		return [...this.#pending.values()].map(entry => entry.request);
	}

	/** A request with a known id replaces the old copy in place; `form` is the parsed form a `form` request answers. */
	add(request: UserRequest, form?: HtmlForm): void {
		clearTimeout(this.#pending.get(request.id)?.timer);
		const timer = request.deadline === null ? undefined : setTimeout(() => this.remove(request.id), Math.max(0, request.deadline - Date.now()));
		this.#pending.set(request.id, { request, form, timer });
		this.#onChange();
	}

	/** The parsed form pending request `id` answers, when it is a `form` request. */
	form(id: string): HtmlForm | undefined {
		return this.#pending.get(id)?.form;
	}

	/** Removes request `id` when it is pending and can take `answer`; true when the caller then sends the answer to omp, false when it was the dashboard's own question, now answered. */
	take(id: string, answer: UserAnswer): boolean {
		const entry = this.#pending.get(id);
		if (!entry || !fits(entry.request, answer)) return false;
		this.remove(id);
		const own = this.#own.get(id);
		own?.(answer);
		return own === undefined;
	}

	/** Adds the dashboard's own `request`, and resolves with its answer, or a cancel once `signal` aborts. */
	ask(request: UserRequest, signal: AbortSignal): Promise<UserAnswer> {
		if (signal.aborted) return Promise.resolve({ kind: "cancel" });
		const { promise, resolve } = Promise.withResolvers<UserAnswer>();
		const aborted = () => {
			this.remove(request.id);
			done({ kind: "cancel" });
		};
		const done = (answer: UserAnswer) => {
			this.#own.delete(request.id);
			signal.removeEventListener("abort", aborted);
			resolve(answer);
		};
		signal.addEventListener("abort", aborted, { once: true });
		this.#own.set(request.id, done);
		this.add(request);
		return promise;
	}

	remove(id: string): void {
		const entry = this.#pending.get(id);
		if (!entry) return;
		clearTimeout(entry.timer);
		this.#pending.delete(id);
		this.#onChange();
	}

	/** Drops every question, as when omp exits; the dashboard's own questions resolve with a cancel. */
	clear(): void {
		for (const done of [...this.#own.values()]) done({ kind: "cancel" });
		if (this.#pending.size === 0) return;
		for (const entry of this.#pending.values()) clearTimeout(entry.timer);
		this.#pending.clear();
		this.#onChange();
	}
}
