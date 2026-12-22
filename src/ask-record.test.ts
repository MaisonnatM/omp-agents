import { expect, test } from "bun:test";
import { askRecord, askSummary } from "./ask-record";

const FORM = `<form><p>Pick a store.</p>
<fieldset><legend>Store</legend><label><input type="radio" name="store" value="a"> Alpha</label><label><input type="radio" name="store" value="b"> Beta</label></fieldset>
<fieldset><legend>Extras</legend><label><input type="checkbox" name="extras" value="1"> One</label><label><input type="checkbox" name="extras" value="2"> Two</label></fieldset>
<label>Key <input type="password" name="key"></label></form>`;
const DECK = `<form><booldeck yes="Fix" no="Ignore"><card name="one"><p>Bug: one?</p></card><card name="two"><p>Bug two?</p></card><card name="three"><p>Bug three?</p></card></booldeck></form>`;

const result = (data: object, notes = ""): string => `User answers:\n${JSON.stringify(data, null, 2)}${notes}`;
const answers = (html: string, text: string) => askRecord(html, text)?.questions.map(question => question.answer);

test("answers read as the labels the user saw, typed text stays, and a password is masked", () => {
	const text = result({ store: "b", extras: ["2", "typed } text"], key: "hunter2" });
	expect(answers(FORM, text)).toEqual([["Beta"], ["Two", "typed } text"], ["••••••"]]);
	expect(askRecord(FORM, text)?.questions[1]?.options).toEqual(["One", "Two"]);
	expect(JSON.stringify(askRecord(FORM, text))).not.toContain("hunter2");
});

test("a card answers with its side's label, and a skipped one has no answer", () => {
	expect(answers(DECK, result({ one: true, two: false }))).toEqual([["Fix"], ["Ignore"], []]);
});

test("a note goes to its question, past a colon in the title and over several lines", () => {
	const notes = '\n\nOption notes:\n- Store: Alpha [store="a"] (not chosen) — too slow\n  and old\n';
	expect(askRecord(FORM, result({ store: "b" }, notes))?.questions[0]?.notes).toEqual(["Alpha: too slow\nand old"]);
	expect(askRecord(DECK, result({ one: true }, "\n\nOption notes:\n- Bug: one?: Fix [one=true] — soon\n"))?.questions[0]?.notes).toEqual(["Fix: soon"]);
});

test("an ask that ended early keeps its questions and any answer given before", () => {
	expect(askRecord(FORM, "Ask tool was cancelled by the user")).toMatchObject({ ending: "cancelled", questions: [{ title: "Store", answer: [] }, {}, {}] });
	const interrupted = askRecord(FORM, `Ask interrupted by message. Answers the user gave before it:\n${JSON.stringify({ store: "a" }, null, 2)}`);
	expect(interrupted).toMatchObject({ ending: "interrupted", questions: [{ answer: ["Alpha"] }, {}, {}] });
	expect(askRecord(FORM, "The ask timed out before the user answered its required fields; no answer was given.")?.ending).toBe("timedOut");
});

test("a refused form or one without a question has no record", () => {
	expect(askRecord(FORM, "Error: ask takes one `html` string holding a <form>.")).toBeNull();
	expect(askRecord("<form><p>Hello</p></form>", "User answers:\n{}")).toBeNull();
});

test("the summary names the questions, also while the form is still streaming", () => {
	expect(askSummary(FORM)).toBe("Store · Extras · Key");
	expect(askSummary("<form><p>Pick")).toBe("");
});
