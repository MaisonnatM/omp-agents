import { describe, expect, test } from "bun:test";
import type { StudioFrame } from "../src/shared/studio";
import { nitpickSides, replaceOnce, type StudioNitpickView, type StudioReview } from "../src/shared/studio-nitpicks";
import { PENDING_MS } from "./studio-model";
import { acceptAllIds, nitpickPrompt, nitpickStatus, reviewComing, undoAllIds } from "./studio-nitpicks-model";

const nitpick = (id: number, fields: Partial<StudioNitpickView> = {}): StudioNitpickView => ({ id, title: `N${id}`, why: "", before: `<b${id}>`, after: `<a${id}>`, applies: true, ...fields });
const reviewOf = (nitpicks: StudioNitpickView[]): StudioReview => ({ reviewedAt: 1000, takeChangedAt: 1000, nitpicks });

describe("nitpick status", () => {
	test("an open nitpick whose patch no longer applies is outdated; a decision shows as itself", () => {
		expect(nitpickStatus(nitpick(0))).toBe("open");
		expect(nitpickStatus(nitpick(0, { applies: false }))).toBe("outdated");
		expect(nitpickStatus(nitpick(0, { decision: "accepted", applies: false }))).toBe("accepted");
		expect(nitpickStatus(nitpick(0, { decision: "dismissed" }))).toBe("dismissed");
	});

	test("Accept all takes every open one in order; Undo all reverts accepted ones that still revert, last first", () => {
		const review = reviewOf([
			nitpick(0, { decision: "accepted" }),
			nitpick(1),
			nitpick(2, { applies: false }),
			nitpick(3, { decision: "dismissed" }),
			nitpick(4),
			nitpick(5, { decision: "accepted", applies: false }),
			nitpick(6, { decision: "accepted" }),
		]);
		expect(acceptAllIds(review)).toEqual([1, 4]);
		expect(undoAllIds(review)).toEqual([6, 0]);
	});
});

describe("patches", () => {
	test("a patch lands only on text found exactly once", () => {
		expect(replaceOnce("<p>a</p><p>b</p>", "<p>a</p>", "<h1>a</h1>")).toBe("<h1>a</h1><p>b</p>");
		expect(replaceOnce("<p>a</p><p>a</p>", "<p>a</p>", "x")).toBeNull();
		expect(replaceOnce("<p>a</p>", "<p>z</p>", "x")).toBeNull();
		expect(replaceOnce("aaa", "aa", "b")).toBeNull();
	});

	test("the preview sides come from the take as it is now, before or after accepting", () => {
		const open = { title: "", why: "", before: "gap-2", after: "gap-4" };
		expect(nitpickSides(open, "<div class=gap-2>")).toEqual({ before: "<div class=gap-2>", after: "<div class=gap-4>" });
		expect(nitpickSides({ ...open, decision: "accepted" }, "<div class=gap-4>")).toEqual({ before: "<div class=gap-2>", after: "<div class=gap-4>" });
		expect(nitpickSides(open, "<div class=gap-8>")).toBeNull();
	});
});

describe("a requested review", () => {
	test("is coming until a review newer than the request exists, or the wait runs out", () => {
		expect(reviewComing(undefined, null, 0)).toBe(false);
		expect(reviewComing(2000, null, 2500)).toBe(true);
		expect(reviewComing(2000, reviewOf([]), 2500)).toBe(true);
		expect(reviewComing(500, reviewOf([]), 2500)).toBe(false);
		expect(reviewComing(2000, null, 2000 + PENDING_MS)).toBe(false);
	});
});

describe("the Nitpick prompt", () => {
	test("names the take and the review file beside it, and asks for exact once-only patches", () => {
		const frame: StudioFrame = { id: "f1", title: "Users", url: "http://localhost:5173/users", capturedAt: 0, size: { width: 1440, height: 900 }, state: { kept: null, dropped: [] }, takes: [] };
		const prompt = nitpickPrompt("/s/studio", frame, { file: "3-cards.html", number: 3, name: "Cards" });
		expect(prompt).toContain("`/s/studio/f1/takes/3-cards.html`");
		expect(prompt).toContain("`/s/studio/f1/takes/3-cards.nitpicks.json`");
		expect(prompt).toContain("found once in it");
		expect(prompt).toContain("Do not change the take file");
	});
});
