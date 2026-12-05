import { expect, test } from "bun:test";
import { parseProgramStatus, programUpdateFromJson } from "./program-status";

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

test("an id marks a child record's update, with its status or reset and its name, and an invalid id discards the report", () => {
	expect(parseProgramStatus(`state=working:id=job/step-1:app=ci:msg=${b64("Build")}`)).toEqual({ t: "child", update: { id: "job/step-1", status: { state: "working", msg: "Build" }, app: "ci" } });
	expect(parseProgramStatus("state=clear:id=job")).toEqual({ t: "child", update: { id: "job", status: null, app: null } });
	expect(parseProgramStatus("state=working:id=a//b")).toEqual(discard);
	expect(parseProgramStatus(`state=working:id=${Array(9).fill("a").join("/")}`)).toEqual(discard);
	expect(parseProgramStatus(`state=working:id=${"a".repeat(33)}`)).toEqual(discard);
});

test("clear with no id resets the root status", () => {
	expect(parseProgramStatus("state=clear")).toEqual({ t: "clear" });
});

test("JSON carries the same fields with a plain message, under the same rules", () => {
	expect(programUpdateFromJson({ id: "deploy", state: "blocked", kind: "question", msg: "Ship it?", progress: 40, app: " deployer " })).toEqual({
		id: "deploy",
		status: { state: "blocked", kind: "question", progress: 40, msg: "Ship it?" },
		app: "deployer",
	});
	expect(programUpdateFromJson({ id: "ci/web", state: "done", kind: "question", progress: 40 })).toEqual({ id: "ci/web", status: { state: "done" }, app: null });
	expect(programUpdateFromJson({ id: "ci", state: "clear" })).toEqual({ id: "ci", status: null, app: null });
	expect(programUpdateFromJson({ state: "done" })).toBeNull();
	expect(programUpdateFromJson({ id: "a b", state: "done" })).toBeNull();
	expect(programUpdateFromJson({ id: "ci", state: "busy" })).toBeNull();
	expect(programUpdateFromJson({ id: "ci", state: "done", msg: "a".repeat(2049) })).toBeNull();
	expect(programUpdateFromJson(["ci"])).toBeNull();
});
