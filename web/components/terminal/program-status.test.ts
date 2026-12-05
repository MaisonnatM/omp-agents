import { expect, test } from "bun:test";
import { parseProgramStatus, programDotStatus, programStatusSummary } from "./program-status";

const b64 = (text: string): string => Buffer.from(text, "utf8").toString("base64");

test("a working report reads its progress, app, and base64 message, trimming whitespace", () => {
	expect(parseProgramStatus(` state = working : progress=40:app=sync-tool:msg=${b64("Syncing ✓")}`)).toEqual({ state: "working", progress: 40, app: "sync-tool", msg: "Syncing ✓" });
});

test("pairs without `=` or a key are skipped, unknown keys ignored, and a repeated key keeps its last value", () => {
	expect(parseProgramStatus("junk:=x:state=idle:color=red:state=done")).toEqual({ state: "done" });
});

test("a report without a known lowercase state is discarded, as is a query", () => {
	expect(parseProgramStatus("msg=aGk=")).toBeNull();
	expect(parseProgramStatus("state=Working")).toBeNull();
	expect(parseProgramStatus("state=busy")).toBeNull();
	expect(parseProgramStatus("?")).toBeNull();
});

test("a key over 16 bytes discards the report", () => {
	expect(parseProgramStatus("state=done:abcdefghijklmnopq=1")).toBeNull();
	expect(parseProgramStatus("state=done:abcdefghijklmnop=1")).toEqual({ state: "done" });
});

test("kind shows only with blocked, and progress only with working or blocked and 0 to 100", () => {
	expect(parseProgramStatus("state=blocked:kind=permission:progress=10")).toEqual({ state: "blocked", kind: "permission", progress: 10 });
	expect(parseProgramStatus("state=working:kind=question")).toEqual({ state: "working" });
	expect(parseProgramStatus("state=blocked:kind=other")).toEqual({ state: "blocked" });
	expect(parseProgramStatus("state=done:progress=50")).toEqual({ state: "done" });
	expect(parseProgramStatus("state=working:progress=101")).toEqual({ state: "working" });
	expect(parseProgramStatus("state=working:progress=4.5")).toEqual({ state: "working" });
	expect(parseProgramStatus("state=working:progress=0")).toEqual({ state: "working", progress: 0 });
});

test("an app name outside the allowed characters is left out", () => {
	expect(parseProgramStatus("state=idle:app=my app")).toEqual({ state: "idle" });
});

test("invalid base64, non-UTF-8, or an oversized message or title discards the report", () => {
	expect(parseProgramStatus("state=done:msg=not base64!")).toBeNull();
	expect(parseProgramStatus(`state=done:msg=${Buffer.from([0xff, 0xfe]).toString("base64")}`)).toBeNull();
	expect(parseProgramStatus(`state=done:msg=${b64("a".repeat(2049))}`)).toBeNull();
	expect(parseProgramStatus(`state=done:msg=${b64("a".repeat(2048))}`)?.msg).toHaveLength(2048);
	expect(parseProgramStatus(`state=done:title=${b64("a".repeat(193))}`)).toBeNull();
	expect(parseProgramStatus(`state=done:title=${b64("Build")}`)).toEqual({ state: "done", title: "Build" });
});

test("an id marks a child record, and an invalid id discards the report", () => {
	expect(parseProgramStatus("state=working:id=job/step-1")).toEqual({ state: "working", id: "job/step-1" });
	expect(parseProgramStatus("state=working:id=a//b")).toBeNull();
	expect(parseProgramStatus(`state=working:id=${Array(9).fill("a").join("/")}`)).toBeNull();
	expect(parseProgramStatus(`state=working:id=${"a".repeat(33)}`)).toBeNull();
});

test("clear is a root report with no id", () => {
	expect(parseProgramStatus("state=clear")).toEqual({ state: "clear" });
});

test("the tab's dot and words follow the state", () => {
	expect(programDotStatus("blocked")).toBe("needs-input");
	expect(programDotStatus("error")).toBe("needs-input");
	expect(programDotStatus("done")).toBe("unread");
	expect(programDotStatus("working")).toBe("working");
	expect(programDotStatus("idle")).toBeNull();
	expect(programStatusSummary({ state: "blocked", kind: "permission", msg: "Deploy?", progress: 60 })).toBe("Blocked · asks permission · Deploy? · 60%");
});
