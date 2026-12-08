import { describe, expect, test } from "bun:test";
import { STUDIO_POINT_CHANNEL, TAKE_ELEMENT_SELECTOR_MAX, takePointCommand, takePointEvent } from "./studio";

const on = (message: unknown) => ({ [STUDIO_POINT_CHANNEL]: message });
const element = { selector: "main > h1", tag: "h1", text: "Users" };

describe("Point messages", () => {
	test("a take's page is read only through its channel, with an element the prompt can name", () => {
		expect(takePointEvent(on({ kind: "picked", element }))).toEqual({ kind: "picked", element });
		expect(takePointEvent(on({ kind: "escape" }))).toEqual({ kind: "escape" });
		expect(takePointEvent({ kind: "picked", element })).toBeNull();
		expect(takePointEvent("picked")).toBeNull();
		expect(takePointEvent(on({ kind: "navigate", url: "https://example.com" }))).toBeNull();
	});

	test("a take's own scripts cannot hand the Studio an empty, oversized or partial element", () => {
		expect(takePointEvent(on({ kind: "picked", element: { ...element, selector: "" } }))).toBeNull();
		expect(takePointEvent(on({ kind: "picked", element: { ...element, selector: "a".repeat(TAKE_ELEMENT_SELECTOR_MAX + 1) } }))).toBeNull();
		expect(takePointEvent(on({ kind: "picked", element: { ...element, text: "x".repeat(10_000) } }))).toBeNull();
		expect(takePointEvent(on({ kind: "picked", element: { selector: "h1", tag: "h1" } }))).toBeNull();
	});

	test("a command says whether Point picks, in which color, and which element stays outlined", () => {
		const command = { on: true, color: "#3b82f6", selector: null };
		expect(takePointCommand(on(command))).toEqual(command);
		expect(takePointCommand(on({ ...command, selector: "h1" }))).toEqual({ ...command, selector: "h1" });
		expect(takePointCommand(on({ ...command, on: "yes" }))).toBeNull();
	});
});
