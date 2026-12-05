import { expect, test } from "bun:test";
import { programDotStatus, programStatusSummary } from "./program-status";

test("the tab's dot and words follow the state, with a long message cut short", () => {
	expect(programDotStatus("blocked")).toBe("needs-input");
	expect(programDotStatus("error")).toBe("needs-input");
	expect(programDotStatus("done")).toBe("unread");
	expect(programDotStatus("working")).toBe("working");
	expect(programDotStatus("idle")).toBeNull();
	expect(programStatusSummary({ state: "blocked", kind: "permission", msg: "Deploy?", progress: 60 })).toBe("Blocked · asks permission · Deploy? · 60%");
	expect(programStatusSummary({ state: "done", msg: "x".repeat(500) })).toBe(`Finished · ${"x".repeat(199)}…`);
});
