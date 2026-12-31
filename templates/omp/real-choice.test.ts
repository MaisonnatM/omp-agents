import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { QUESTION_WORDS, questionRefusal } from "./agent/extensions/real-choice/question";

// Imported by path, so the typecheck, which leaves omp's extension types out, stays off the extension's own file.
const { default: realChoice } = await import(join(import.meta.dir, "agent/extensions/real-choice.ts"));

const radio = (name: string, label: string, attributes = "") => `<label><input type="radio" name="${name}" value="${label}"${attributes}> ${label}</label>`;
const form = (body: string) => `<form>${body}</form>`;
const last = (name: string) => radio(name, "Tu recommandes quoi ?") + radio(name, "Je ne sais pas");
const GOOD = `<p>Où ranger les archives ?</p>${radio("where", "Dans la liste : visible, mais plus longue")}${radio("where", "Dans un onglet : plus court, mais caché")}${last("where")}`;
const words = (count: number) => Array.from({ length: count }, () => "mot").join(" ");

describe("a question that leaves the choice to the user", () => {
	test("passes when it is short, neutral, and allows not knowing", () => {
		expect(questionRefusal(form(GOOD))).toBeUndefined();
	});

	test("is refused past the word limit, options included", () => {
		const options = last("a");
		expect(questionRefusal(form(`<p>${words(QUESTION_WORDS - 7)}</p>${options}`))).toBeUndefined();
		expect(questionRefusal(form(`<p>${words(QUESTION_WORDS - 6)}</p>${options}`))).toContain("from 61 words to 60");
	});

	test("gets the limit once per question", () => {
		const two = `<p>${words(100)}</p>${last("a")}${radio("b", "What do you recommend?")}${radio("b", "Not sure")}`;
		expect(questionRefusal(form(two))).toBeUndefined();
	});

	test("does not count a draft or a table shown for approval", () => {
		expect(questionRefusal(form(`<pre>${words(300)}</pre><table><tr><td>${words(300)}</td></tr></table>${GOOD}`))).toBeUndefined();
	});

	test("is refused with an option already chosen", () => {
		expect(questionRefusal(form(GOOD + radio("where", "Ailleurs", " checked")))).toContain("preselect nothing");
		expect(questionRefusal(form('<select name="s"><option selected>A</option></select>'))).toContain("preselect nothing");
		expect(questionRefusal(form('<label><input type="checkbox" name="c" value="x" checked="checked"> Le menu</label>'))).toContain("preselect nothing");
		expect(questionRefusal(form('<label><input type="checkbox" name="c" value="keep checked"> Le menu</label>'))).toBeUndefined();
	});

	test("is refused when it gives the agent's advice", () => {
		for (const advice of ["Liste (Recommended)", "Liste (recommandé)", "The list (Recommended, how it works now)", "Je recommande la liste", "I recommend the list"]) {
			expect(questionRefusal(form(GOOD + radio("where", advice)))).toContain("recommendation out");
		}
	});

	test("is refused when one list of options lacks a way to say you don't know", () => {
		expect(questionRefusal(form(radio("a", "Oui") + radio("a", "Non")))).toContain("Je ne sais pas");
		expect(questionRefusal(form(GOOD + radio("b", "Oui") + radio("b", "Non")))).toContain("Je ne sais pas");
	});

	test("is refused when one list of options lacks a way to ask for the agent's pick", () => {
		expect(questionRefusal(form(radio("a", "Oui") + radio("a", "Je ne sais pas")))).toContain("Tu recommandes quoi ?");
		expect(questionRefusal(form(GOOD + radio("b", "Yes") + radio("b", "I don't know")))).toContain("Tu recommandes quoi ?");
	});

	test("may be a long list from a routine, a Pilot, or a review, which still favors nothing", () => {
		for (const kind of ["routine", "pilot", "review"]) {
			const batch = (body: string) => `<form data-batch="${kind}"><p>${words(200)}</p>${body}</form>`;
			expect(questionRefusal(batch(radio("a", "Toutes") + radio("a", "Aucune")))).toBeUndefined();
			expect(questionRefusal(batch(radio("a", "Toutes", " checked")))).toContain("preselect nothing");
			expect(questionRefusal(batch(radio("a", "Toutes (Recommended)")))).toContain("recommendation out");
		}
		expect(questionRefusal(`<form data-batch="other"><p>${words(200)}</p></form>`)).toContain("cut it");
	});

	test("leaves a typed answer and a deck of cards alone", () => {
		expect(questionRefusal(form('<label>Quel nom ?<input type="text" name="n"></label>'))).toBeUndefined();
		expect(questionRefusal(form(`<booldeck><card name="a"><p>${words(200)}</p></card></booldeck>`))).toBeUndefined();
	});
});

test("the extension blocks only an ask that breaks the rule", () => {
	let handler: ((event: object) => { block?: boolean } | undefined) | undefined;
	realChoice({ on: (_name: string, added: typeof handler) => { handler = added; } });
	expect(handler!({ toolName: "ask", input: { html: form(radio("a", "Oui", " checked")) } })?.block).toBe(true);
	expect(handler!({ toolName: "ask", input: { html: form(GOOD) } })).toBeUndefined();
	expect(handler!({ toolName: "bash", input: { command: "ls" } })).toBeUndefined();
});
