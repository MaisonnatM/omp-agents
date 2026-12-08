import { describe, expect, test } from "bun:test";
import type { StudioFrame, StudioTake } from "../src/shared/studio";
import { addPending, changePrompt, drop, filmstrip, fiveTakesPrompt, frameAfterDelete, frameName, implementPrompt, improvePrompt, keep, nextTakeNumber, ORIGINAL, PENDING_MS, renamedTo, selectionAfterDrop, step, waiting } from "./studio-model";
import { elementName, pointedElement } from "./studio-point";

const DIR = "/sessions/main/studio";
const take = (number: number, slug: string, name = slug): StudioTake => ({ file: `${number}-${slug}.html`, number, name });

function frameOf(takes: StudioTake[], dropped: string[] = [], kept: string | null = null): StudioFrame {
	return { id: "f1", title: "Users", url: "http://localhost:5173/users", capturedAt: 0, size: { width: 1440, height: 900 }, state: { kept, dropped }, takes };
}

describe("filmstrip", () => {
	test("shows the original first, then the takes not dropped, in their order", () => {
		const frame = frameOf([take(1, "clean"), take(2, "cards"), take(3, "dense")], ["2-cards.html"]);
		expect(filmstrip(frame)).toEqual([ORIGINAL, "1-clean.html", "3-dense.html"]);
	});

	test("arrows stop at either end, and a selection that left starts over at the original", () => {
		const items = [ORIGINAL, "1-a.html", "2-b.html"];
		expect(step(items, "2-b.html", 1)).toBe("2-b.html");
		expect(step(items, ORIGINAL, -1)).toBe(ORIGINAL);
		expect(step(items, "1-a.html", 1)).toBe("2-b.html");
		expect(step(items, "9-gone.html", 1)).toBe(ORIGINAL);
	});

	test("a new take numbers past every take, dropped ones too, so a file is never written over", () => {
		expect(nextTakeNumber(frameOf([]))).toBe(1);
		expect(nextTakeNumber(frameOf([take(1, "a"), take(7, "b")], ["7-b.html"]))).toBe(8);
	});
});

describe("keep and drop", () => {
	test("keeping the original keeps no take, and dropping the kept take unkeeps it", () => {
		const state = keep({ kept: null, dropped: [] }, "2-cards.html");
		expect(state.kept).toBe("2-cards.html");
		expect(keep(state, ORIGINAL).kept).toBeNull();
		expect(drop(state, "2-cards.html")).toEqual({ kept: null, dropped: ["2-cards.html"] });
		expect(drop(state, "1-clean.html")).toEqual({ kept: "2-cards.html", dropped: ["1-clean.html"] });
	});

	test("undo restores the state from before the drop, which brings the take back to the filmstrip", () => {
		const frame = frameOf([take(1, "a"), take(2, "b")], [], "2-b.html");
		const before = frame.state;
		const after = drop(before, "2-b.html");
		expect(filmstrip({ ...frame, state: after })).toEqual([ORIGINAL, "1-a.html"]);
		expect(filmstrip({ ...frame, state: before })).toEqual([ORIGINAL, "1-a.html", "2-b.html"]);
		expect(before.kept).toBe("2-b.html");
	});

	test("after a drop the selection moves to the next take, else the one before", () => {
		const items = [ORIGINAL, "1-a.html", "2-b.html"];
		expect(selectionAfterDrop(items, "1-a.html")).toBe("2-b.html");
		expect(selectionAfterDrop(items, "2-b.html")).toBe("1-a.html");
	});
});

describe("pending takes", () => {
	test("a frame waits for the takes asked for until their files exist, stacking a second request", () => {
		const frame = frameOf([take(1, "a")]);
		let pending = addPending([], frame, 5, 0);
		expect(waiting(pending, [frame], 1).get("f1")).toBe(5);
		pending = addPending(pending, frame, 1, 2);
		expect(waiting(pending, [frame], 3).get("f1")).toBe(6);
		const written = frameOf([1, 2, 3, 4, 5, 6, 7].map(number => take(number, `t${number}`)));
		expect(waiting(pending, [written], 4).has("f1")).toBe(false);
	});

	test("it stops waiting once the request expires", () => {
		const frame = frameOf([]);
		const pending = addPending([], frame, 5, 0);
		expect(waiting(pending, [frame], PENDING_MS).has("f1")).toBe(false);
		expect(addPending(pending, frame, 1, PENDING_MS + 1)[0]!.target).toBe(1);
	});
});

describe("prompts", () => {
	const frame = frameOf([take(1, "clean", "Clean table"), take(2, "cards", "Cards")], ["1-clean.html"]);

	test("Five takes names five new files after the last take, in the frame's takes folder, and the capture", () => {
		const prompt = fiveTakesPrompt(DIR, frame);
		for (const number of [3, 4, 5, 6, 7]) expect(prompt).toContain(`\`${DIR}/f1/takes/${number}-<slug>.html\``);
		expect(prompt).not.toContain("/takes/8-");
		expect(prompt).toContain(`${DIR}/f1/capture.png`);
		expect(prompt).toContain("1440×900");
	});

	test("Duplicate and improve starts from the selected take's file, or from the capture for the original", () => {
		expect(improvePrompt(DIR, frame, "2-cards.html")).toContain(`the take "Cards" in \`${DIR}/f1/takes/2-cards.html\``);
		expect(improvePrompt(DIR, frame, ORIGINAL)).toContain(`the capture \`${DIR}/f1/capture.png\``);
		expect(improvePrompt(DIR, frame, "2-cards.html")).toContain(`\`${DIR}/f1/takes/3-<slug>.html\``);
	});

	test("a change keeps the user's words and writes a new take rather than over the selected one", () => {
		const prompt = changePrompt(DIR, frame, "2-cards.html", "  Make the header sticky.  ");
		expect(prompt).toContain("\nMake the header sticky.\n");
		expect(prompt).toContain(`\`${DIR}/f1/takes/3-<slug>.html\``);
	});

	test("a change to a pointed element names it by selector, tag and text in the take's file, and keeps the rest", () => {
		const element = { selector: 'main > button[data-id="save"]', tag: "button", text: "Save" };
		const prompt = changePrompt(DIR, frame, "2-cards.html", "Make it the primary action", element);
		expect(prompt).toStartWith(`Studio: change one element of the take "Cards" in \`${DIR}/f1/takes/2-cards.html\``);
		expect(prompt).toContain('the `<button>` with the text "Save", which `document.querySelector("main > button[data-id=\\"save\\"]")` finds in that file');
		expect(prompt).toContain("leaves every other element as it is");
		expect(prompt).toContain(`\`${DIR}/f1/takes/3-<slug>.html\``);
		expect(changePrompt(DIR, frame, "2-cards.html", "Hide it", { ...element, text: "" })).toContain("the `<button>` with no text");
	});

	test("Send to session names the kept take's file, the page's address, and the capture", () => {
		const prompt = implementPrompt(DIR, frame, frame.takes[1]!);
		expect(prompt).toContain(`"Cards" in \`${DIR}/f1/takes/2-cards.html\``);
		expect(prompt).toContain("http://localhost:5173/users");
		expect(prompt).toContain(`${DIR}/f1/capture.png`);
	});
});

describe("rename and delete a frame", () => {
	test("a renamed frame shows its name, while the prompts still name the captured page", () => {
		const renamed = { ...frameOf([take(1, "clean")]), name: "Users, wide" };
		expect(frameName(frameOf([]))).toBe("Users");
		expect(frameName(renamed)).toBe("Users, wide");
		expect(fiveTakesPrompt(DIR, renamed)).toContain('"Users"');
		expect(fiveTakesPrompt(DIR, renamed)).not.toContain("Users, wide");
	});

	test("a rename saves the trimmed name, and nothing when it is blank or the name shown", () => {
		const frame = frameOf([]);
		expect(renamedTo(frame, "  Users, wide ")).toBe("Users, wide");
		expect(renamedTo(frame, "   ")).toBeNull();
		expect(renamedTo(frame, " Users ")).toBeNull();
		expect(renamedTo({ ...frame, name: "Wide" }, "Users")).toBe("Users");
	});

	test("deleting the frame shown shows the next one, else the one before, else none", () => {
		expect(frameAfterDelete(["a", "b", "c"], "b")).toBe("c");
		expect(frameAfterDelete(["a", "b", "c"], "c")).toBe("b");
		expect(frameAfterDelete(["a"], "a")).toBeNull();
		expect(frameAfterDelete(["a"], "gone")).toBeNull();
	});
});

describe("Point", () => {
	const frame = frameOf([take(1, "clean"), take(2, "cards")]);
	const element = { selector: "h1", tag: "h1", text: "A heading far longer than the forty characters a name shows" };
	const point = { frameId: "f1", take: "2-cards.html", element };

	test("an element pointed at belongs to its take only, so another take, the original or another frame shows none", () => {
		expect(pointedElement(point, frame, "2-cards.html")).toBe(element);
		expect(pointedElement(point, frame, "1-clean.html")).toBeNull();
		expect(pointedElement(point, frame, ORIGINAL)).toBeNull();
		expect(pointedElement(point, { ...frame, id: "f2" }, "2-cards.html")).toBeNull();
		expect(pointedElement(null, frame, "2-cards.html")).toBeNull();
	});

	test("an element's name is its tag and its text cut short, or its tag alone", () => {
		expect(elementName(element)).toBe("<h1> “A heading far longer than the forty cha…”");
		expect(elementName({ ...element, text: "" })).toBe("<h1>");
	});
});
