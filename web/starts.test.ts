import { describe, expect, test } from "bun:test";
import { beginStart, dismissSettled, dropHidden, failStart, messageOf, refusedStart, settleResumeAll, settleStart, type StartOp, startOf, type Starts } from "./starts";

const point = { entryId: "e1", prefill: true };
const fork = { kind: "fork", view: { sessionId: "s1", agentId: null }, itemId: "u1", point } as const;
const resume = { kind: "resume", sessionId: "s1" } as const;
const pr = { owner: "acme", repo: "app", number: 7 };
const quick = { kind: "quick", cwd: "/tmp", branch: null, prompt: "fix", subject: { kind: "pull-request", pr, action: "review" }, skill: null } as const;
const ok = { ok: true, instanceId: "i1", sessionId: "s9", workspace: "/tmp", prompt: null } as const;

describe("starts", () => {
	test("a new start drops the failure the last of its kind left and keeps the other kinds", () => {
		let starts: Starts = settleStart(beginStart(new Map(), 1, resume), 1, { ok: false, error: "no file" });
		starts = beginStart(starts, 2, fork);
		starts = beginStart(starts, 3, { kind: "resume", sessionId: "s2" });
		expect([...starts.keys()]).toEqual([2, 3]);
		expect(startOf(starts, "resume")?.op.sessionId).toBe("s2");
	});

	test("two quick actions in a row both wait for their answer, and each answer settles its own start", () => {
		const other = { ...quick, subject: { kind: "pull-request", pr: { ...pr, number: 8 }, action: "review" } } as const;
		let starts = beginStart(beginStart(new Map(), 1, quick), 2, other);
		expect(startOf(starts, "quick")).toMatchObject({ phase: "starting", op: { subject: { pr: { number: 8 } } } });
		starts = settleStart(starts, 2, ok);
		expect(startOf(starts, "quick")).toMatchObject({ phase: "starting", op: { subject: { pr: { number: 7 } } } });
		starts = settleStart(starts, 1, { ok: false, error: "busy" });
		expect(startOf(starts, "quick")).toMatchObject({ phase: "failed", error: "busy", op: { subject: { pr: { number: 7 } } } });
	});

	test("an answer settles only a start still waiting: success removes it, failure keeps the reason", () => {
		const starts = beginStart(new Map(), 1, resume);
		const failed = settleStart(starts, 1, { ok: false, error: "no file" });
		expect(startOf(failed, "resume")).toMatchObject({ phase: "failed", error: "no file" });
		expect(settleStart(failed, 1, ok)).toBe(failed);
		// A start on a paired machine that failed waiting may answer late, and its session opens then.
		expect(settleStart(failed, 1, { ...ok, instanceId: "studio~new-1" }).size).toBe(0);
		expect(settleStart(starts, 1, ok).size).toBe(0);
		expect(settleStart(starts, 9, ok)).toBe(starts);
	});

	test("a request that fails fails its start only while it waits, with the request's reason", () => {
		let starts = beginStart(new Map(), 1, resume);
		starts = settleStart(starts, 1, { ok: false, error: "no file" });
		starts = beginStart(starts, 2, fork);
		const lost = failStart(failStart(starts, 1, "gone"), 2, "Not connected to the server.");
		expect(startOf(lost, "resume")).toMatchObject({ phase: "failed", error: "no file" });
		expect(startOf(lost, "fork")).toMatchObject({ phase: "failed", error: "Not connected to the server." });
		expect(failStart(lost, 2, "again")).toBe(lost);
	});

	test("a failure's reason leaves with its view, a start under way stays, and a draft's failure outlives any view", () => {
		let starts = settleStart(beginStart(new Map(), 1, resume), 1, { ok: false, error: "no file" });
		starts = settleStart(
			beginStart(starts, 2, { kind: "new", cwd: "~", prompt: "hi", images: [], branch: null, model: null, thinking: null, skill: null, projectId: null, stepIds: [], private: false, machine: null }),
			2,
			{ ok: false, error: "not a directory" },
		);
		starts = beginStart(starts, 3, fork);
		const none = (): boolean => false;
		const hidden = dropHidden(starts, none);
		expect([...hidden.keys()]).toEqual([2, 3]);
		expect(dismissSettled(hidden, "new").size).toBe(1);
		expect(dismissSettled(hidden, "fork")).toBe(hidden);
	});

	test("a quick action asks for a new session on what it works on, without the action", () => {
		expect(messageOf(quick, 4)).toMatchObject({ t: "start", kind: "new", subject: { kind: "pull-request", pr } });
		expect(settleStart(beginStart(new Map(), 1, quick), 1, ok).size).toBe(0);
	});

	test("a new pull request asks for a new session on the change, and stays apart from the New session page's start", () => {
		const op: StartOp = { kind: "pull-request-new", cwd: "/work", repo: "webapp", change: "Add dark mode", skill: null };
		expect(messageOf(op, 5)).toMatchObject({ t: "start", kind: "new", cwd: "/work", subject: null, prompt: "Make this change in webapp on a new branch, then open a pull request for it.\n\nAdd dark mode" });
		const starts = settleStart(beginStart(new Map(), 1, op), 1, { ok: false, error: "busy" });
		expect(startOf(starts, "new")).toBeNull();
		expect(startOf(starts, "pull-request-new")).toMatchObject({ phase: "failed", error: "busy" });
	});

	test("a Resume all leaves when every session resumed, and its failure outlives the connection and every view until dismissed", () => {
		const resumeAll: StartOp = { kind: "resume-all", sessionIds: ["s1", "s2"] };
		const waiting = beginStart(new Map(), 1, resumeAll);
		expect(settleResumeAll(waiting, 1, []).size).toBe(0);
		const failed = settleResumeAll(waiting, 1, ["no file", "busy"]);
		expect(startOf(failed, "resume-all")?.phase).toBe("failed");
		expect(settleResumeAll(failed, 1, [])).toBe(failed);
		const lost = failStart(waiting, 1, "gone");
		expect(startOf(lost, "resume-all")?.phase).toBe("failed");
		expect(dropHidden(lost, () => false)).toBe(lost);
		expect(dismissSettled(lost, "resume-all").size).toBe(0);
	});

	test("a Resume all refused for untrusted project code asks the trust dialog about that project", () => {
		const resumeAll: StartOp = { kind: "resume-all", sessionIds: ["s1", "s2"] };
		const trust = { root: "/repo", rootDisplay: "/repo", code: [] };
		const waiting = beginStart(new Map(), 1, resumeAll);
		const failed = settleResumeAll(waiting, 1, ["not trusted"], trust);
		expect(refusedStart(failed)).toEqual({ reqId: 1, op: resumeAll, trust });
		expect(refusedStart(settleResumeAll(waiting, 1, ["no file"]))).toBeNull();
	});
});
