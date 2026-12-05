import { expect, test } from "bun:test";
import { parseProgramStatus, programDotStatus, programStatusSummary } from "./program-status";

const b64 = (text: string): string => Buffer.from(text, "utf8").toString("base64");
const discard = { t: "discard" } as const;

test("a working report reads its progress and base64 message, trimming whitespace", () => {
	expect(parseProgramStatus(` state = working : progress=40:app=sync-tool:msg=${b64("Syncing ✓")}`)).toEqual({ t: "status", status: { state: "working", progress: 40, msg: "Syncing ✓" } });
});

test("pairs without `=` or a key are skipped, unknown keys ignored, and a repeated key keeps its last value", () => {
	expect(parseProgramStatus("junk:=x:state=idle:color=red:state=done")).toEqual({ t: "status", status: { state: "done" } });
});

test("a report without a known lowercase state is discarded, as is a query", () => {
	expect(parseProgramStatus("msg=aGk=")).toEqual(discard);
	expect(parseProgramStatus("state=Working")).toEqual(discard);
	expect(parseProgramStatus("state=busy")).toEqual(discard);
	expect(parseProgramStatus("?")).toEqual(discard);
});

test("a key over 16 bytes discards the report", () => {
	expect(parseProgramStatus("state=done:abcdefghijklmnopq=1")).toEqual(discard);
	expect(parseProgramStatus("state=done:abcdefghijklmnop=1")).toEqual({ t: "status", status: { state: "done" } });
});

test("kind shows only with blocked, and progress only with working or blocked and 0 to 100", () => {
	expect(parseProgramStatus("state=blocked:kind=permission:progress=10")).toEqual({ t: "status", status: { state: "blocked", kind: "permission", progress: 10 } });
	expect(parseProgramStatus("state=working:kind=question")).toEqual({ t: "status", status: { state: "working" } });
	expect(parseProgramStatus("state=blocked:kind=other")).toEqual({ t: "status", status: { state: "blocked" } });
	expect(parseProgramStatus("state=done:progress=50")).toEqual({ t: "status", status: { state: "done" } });
	expect(parseProgramStatus("state=working:progress=101")).toEqual({ t: "status", status: { state: "working" } });
	expect(parseProgramStatus("state=working:progress=4.5")).toEqual({ t: "status", status: { state: "working" } });
	expect(parseProgramStatus("state=working:progress=0")).toEqual({ t: "status", status: { state: "working", progress: 0 } });
});

test("invalid base64, non-UTF-8, or an oversized message or title discards the report", () => {
	expect(parseProgramStatus("state=done:msg=not base64!")).toEqual(discard);
	expect(parseProgramStatus(`state=done:msg=${Buffer.from([0xff, 0xfe]).toString("base64")}`)).toEqual(discard);
	expect(parseProgramStatus(`state=done:msg=${b64("a".repeat(2049))}`)).toEqual(discard);
	expect(parseProgramStatus(`state=done:msg=${b64("a".repeat(2048))}`)).toEqual({ t: "status", status: { state: "done", msg: "a".repeat(2048) } });
	expect(parseProgramStatus(`state=done:title=${b64("a".repeat(193))}`)).toEqual(discard);
	expect(parseProgramStatus(`state=clear:msg=%%%`)).toEqual(discard);
	expect(parseProgramStatus(`state=done:title=${b64("Build")}`)).toEqual({ t: "status", status: { state: "done" } });
});

test("an id marks a child record, and an invalid id discards the report", () => {
	expect(parseProgramStatus("state=working:id=job/step-1")).toEqual({ t: "child" });
	expect(parseProgramStatus("state=clear:id=job")).toEqual({ t: "child" });
	expect(parseProgramStatus("state=working:id=a//b")).toEqual(discard);
	expect(parseProgramStatus(`state=working:id=${Array(9).fill("a").join("/")}`)).toEqual(discard);
	expect(parseProgramStatus(`state=working:id=${"a".repeat(33)}`)).toEqual(discard);
});

test("clear with no id resets the root status", () => {
	expect(parseProgramStatus("state=clear")).toEqual({ t: "clear" });
});

test("the tab's dot and words follow the state, with a long message cut short", () => {
	expect(programDotStatus("blocked")).toBe("needs-input");
	expect(programDotStatus("error")).toBe("needs-input");
	expect(programDotStatus("done")).toBe("unread");
	expect(programDotStatus("working")).toBe("working");
	expect(programDotStatus("idle")).toBeNull();
	expect(programStatusSummary({ state: "blocked", kind: "permission", msg: "Deploy?", progress: 60 })).toBe("Blocked · asks permission · Deploy? · 60%");
	expect(programStatusSummary({ state: "done", msg: "x".repeat(500) })).toBe(`Done · ${"x".repeat(199)}…`);
});
