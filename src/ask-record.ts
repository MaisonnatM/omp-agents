/** What an `ask` tool call asked and what the user answered, read from its HTML form and its result's text for the transcript. */
import { isObject } from "./json";
import type { FormField } from "./omp/module-types/rpc";
import { htmlForm, htmlFormData } from "./omp/modules";
import type { AskedQuestion, AskRecord } from "./shared/transcript";
import { formOptionLabels, formQuestions } from "./user-requests";

/** How each result omp writes starts (pi-coding-agent src/prompts/tools/ask-result.md, src/tools/ask.ts); any other one, such as a refused form, never reached the user. */
const ENDINGS: readonly [start: string, ending: AskRecord["ending"]][] = [
	["User answers:", "answered"],
	["No answer before the timeout", "timedOut"],
	["The ask timed out", "timedOut"],
	["Ask interrupted by message", "interrupted"],
	["Ask tool was cancelled by the user", "cancelled"],
];

/** The submitted form data, which omp writes as JSON indented by two spaces, so only its last brace starts a line. */
const DATA = /^(?:\{\}|\{\n[\s\S]*?\n\})$/m;
const NOTES = "\nOption notes:\n";
/** One option note: its question and option, the field's name and value, and the note, whose later lines are indented. */
const NOTE = /^- (.*?) \[([^\]=]*)(?:=(?:"(?:[^"\\]|\\.)*"|true|false))?\](?: \(not chosen\))? — ([\s\S]*)$/;

/** The questions of an `ask` call's form on one line; empty while its form holds none yet. */
export function askSummary(html: string): string {
	const form = htmlForm.parseHtmlForm(html);
	const fields = [...htmlFormData.fieldQuestions(form)].flatMap(([field, question]) => (field.name ? [question] : []));
	return [...fields, ...form.cards.filter(card => card.name).map(htmlFormData.cardQuestion)].join(" · ");
}

function dataOf(text: string): Record<string, unknown> {
	const json = DATA.exec(text)?.[0];
	if (json === undefined) return {};
	try {
		const data: unknown = JSON.parse(json);
		return isObject(data) ? data : {};
	} catch {
		return {};
	}
}

function fieldAnswer(field: FormField, value: unknown): string[] {
	const values = (Array.isArray(value) ? value : [value]).flatMap(entry => (entry === undefined || String(entry).trim() === "" ? [] : [String(entry)]));
	if (field.kind === "text") return field.type === "password" ? values.map(() => "••••••") : values;
	const labels = formOptionLabels(field);
	return values.map(entry => labels[field.options.findIndex(option => option.value === entry)] ?? entry);
}

function notesByName(text: string): Map<string, string[]> {
	const notes = new Map<string, string[]>();
	const at = text.indexOf(NOTES);
	if (at < 0) return notes;
	for (const line of text.slice(at + NOTES.length).trim().split(/\n+(?=- )/)) {
		const [, about, name, note] = NOTE.exec(line) ?? [];
		if (about === undefined || name === undefined || note === undefined) continue;
		notes.set(name, [...(notes.get(name) ?? []), `${about.slice(about.lastIndexOf(": ") + 1).trim()}: ${note.replace(/\n {2}/g, "\n")}`]);
	}
	return notes;
}

/** What the call with form `html` asked and how it ended, from its result's `text`; `null` when the user never saw a question. */
export function askRecord(html: string, text: string): AskRecord | null {
	const ending = ENDINGS.find(([start]) => text.startsWith(start))?.[1];
	if (ending === undefined) return null;
	const form = htmlForm.parseHtmlForm(html);
	const fields = form.fields.filter(field => field.name);
	const cards = form.cards.filter(card => card.name);
	if (fields.length + cards.length === 0) return null;
	const data = dataOf(text);
	const notes = notesByName(text);
	const answers = [
		...fields.map(field => fieldAnswer(field, data[field.name])),
		...cards.map(card => (data[card.name] === true ? [card.yes] : data[card.name] === false ? [card.no] : [])),
	];
	const options = [...fields.map(field => (field.kind === "text" ? [] : formOptionLabels(field))), ...cards.map(card => [card.yes, card.no])];
	const questions = formQuestions(form).map(({ id, question }, index): AskedQuestion => {
		const [title = "", ...context] = question.split("\n\n");
		return { id, title, context: context.join("\n\n"), options: options[index] ?? [], answer: answers[index] ?? [], notes: notes.get(id) ?? [] };
	});
	return { ending, questions };
}
