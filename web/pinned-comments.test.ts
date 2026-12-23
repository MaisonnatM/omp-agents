import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { MessageMarkdown } from "./components/message-markdown";
import { type ArtifactPlace, type DiffPlace, clearPinned, commentsOf, editPinned, pinComment, restorePinned, unpinComment, withPinned } from "./pinned-comments";

const line: DiffPlace = { kind: "diff", path: "web/price.ts", side: "RIGHT", start: 4, end: 4, quote: "const price = 14;" };
const passage: ArtifactPlace = { kind: "artifact", file: "proof.md", title: "Proof", version: 2, quote: "It costs 14$/month, or 7$/month", text: "It costs 14$/month, or 7$/month", start: 0 };

test("the message carries the typed text, then each comment with its place and what it was pinned to", () => {
	const text = withPinned("Two things.", [
		{ id: "a", place: line, body: "Rename this." },
		{ id: "b", place: { ...line, side: "LEFT", start: 2, end: 3 }, body: "Keep these." },
	]);
	expect(text).toStartWith("Two things.\n\n**2 comments**\n\n1. `web/price.ts`, line 4");
	expect(text).toContain("const price = 14;");
	expect(text).toContain("Rename this.");
	expect(text).toContain("2. `web/price.ts`, old lines 2–3");
	expect(withPinned("Alone.", [])).toBe("Alone.");
	expect(withPinned("", [{ id: "a", place: line, body: "Rename this." }])).toStartWith("**1 comment**");
});

test("a quoted passage with two prices reads as it did in the artifact, not as a formula", () => {
	const html = renderToStaticMarkup(createElement(MessageMarkdown, { text: withPinned("", [{ id: "a", place: passage, body: "Fix it." }]) }));
	expect(html).not.toContain("katex");
	expect(html).toContain("It costs 14$/month, or 7$/month");
});

test("a failed send puts its comments back before those pinned since, and other composers keep theirs", () => {
	pinComment("one", line, "first");
	pinComment("two", line, "elsewhere");
	const taken = commentsOf("one");
	clearPinned("one");
	pinComment("one", passage, "since");
	restorePinned("one", taken);
	expect(commentsOf("one").map(({ body }) => body)).toEqual(["first", "since"]);
	editPinned("one", taken[0]!.id, "edited");
	unpinComment("one", commentsOf("one")[1]!.id);
	expect(commentsOf("one").map(({ body }) => body)).toEqual(["edited"]);
	expect(commentsOf("two").map(({ body }) => body)).toEqual(["elsewhere"]);
});
