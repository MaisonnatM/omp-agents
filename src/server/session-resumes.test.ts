import { describe, expect, test } from "bun:test";
import { SessionResumes } from "./session-resumes";

/** Past session `s-old`, which resumes as instance `i2`, and live session `s-me`, the caller `i1`; `sent` holds each message a session got. */
function setup() {
	const sent: string[] = [];
	const live = { "s-me": "i1" } as Record<string, string>;
	const resumes = new SessionResumes({
		reach: async sessionId => {
			if (sessionId !== "s-old" && !live[sessionId]) throw new Error("Cannot resume the session: this session's file is not known.");
			live[sessionId] ??= "i2";
			return { instanceId: live[sessionId]!, sessionId, prompt: async (_agent, text) => void sent.push(`${sessionId}: ${text}`) };
		},
	});
	const call = (session: string, prompt: string | null) =>
		resumes.join("i1").rpc.tools[0]!.execute({ session, prompt }, { toolCallId: "c1", signal: new AbortController().signal });
	return { call, sent, live };
}

describe("the resume_session tool", () => {
	test("re-opens a past session and hands it the message", async () => {
		const { call, sent, live } = setup();
		expect(await call(" s-old ", "Rebase on main")).toBe("Session s-old runs in the dashboard and got your message; link it as [the session](#session/s-old).");
		expect(live["s-old"]).toBe("i2");
		expect(sent).toEqual(["s-old: Rebase on main"]);
	});

	test("refuses the caller's own session and an unknown one, sending nothing", async () => {
		const { call, sent } = setup();
		expect(call("s-me", "Hi")).rejects.toThrow("A session cannot resume itself.");
		expect(call("s-gone", null)).rejects.toThrow("this session's file is not known");
		expect(sent).toEqual([]);
	});
});
