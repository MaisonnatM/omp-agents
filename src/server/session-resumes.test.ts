import { describe, expect, test } from "bun:test";
import { fromPartial } from "@total-typescript/shoehorn";
import type { LiveRow } from "../live-session";
import type { HostStatus, MessageQueue, UserRequest } from "../shared/sessions";
import { SessionResumes } from "./session-resumes";

const question: UserRequest = { id: "q1", title: "Merge now?", deadline: null, kind: "confirm", message: "" };

/** Past session `s-old`, titled "Old importer", which resumes as instance `i2`, two past sessions titled "Twin", session `s-pc`, titled "Port", on the paired Gaming PC, and live session `s-me`, the caller `i1`; `sent` holds each message a session got, `requests` the questions every session waits on, `receiver` the status of the session reached, and `queue` what waits on the caller's turn. */
function setup() {
	const sent: string[] = [];
	const requests: UserRequest[] = [];
	const receiver: { status: HostStatus } = { status: "idle" };
	const queue: MessageQueue = { steering: [], followUp: [] };
	const live = { "s-me": "i1", "s-pc": "pc~i9" } as Record<string, string>;
	const resumes = new SessionResumes({
		reach: async sessionId => {
			if (sessionId !== "s-old" && !live[sessionId]) throw new Error("Cannot resume the session: this session's file is not known.");
			live[sessionId] ??= "i2";
			return {
				instanceId: live[sessionId]!,
				sessionId,
				...(sessionId === "s-pc" && { machine: "Gaming PC" }),
				row: () => fromPartial<LiveRow>({ requests, status: receiver.status }),
				finished: () => false,
				prompt: async (_agent, text, _images, delivery) => void sent.push(`${sessionId} (${delivery}): ${text}`),
				promote: async (_agent, text) => sent.push(`${sessionId} (promoted): ${text}`) > 0,
			};
		},
		past: () => [{ sessionId: "s-old", title: "Old importer" }, { sessionId: "s-a", title: "Twin" }, { sessionId: "s-b", title: "Twin" }, { sessionId: "s-c", title: null }, { sessionId: "s-pc", title: "Port" }],
		queueOf: instanceId => (instanceId === "i1" ? queue : { steering: [], followUp: [] }),
	});
	const call = (session: string, prompt: string | null, interrupt?: boolean) =>
		resumes.join("i1").rpc.tools[0]!.execute({ session, prompt, ...(interrupt === undefined ? {} : { interrupt }) }, { toolCallId: "c1", signal: new AbortController().signal });
	return { call, sent, live, requests, resumes, receiver, queue };
}

describe("the resume_session tool", () => {
	test("re-opens a past session and hands it the message", async () => {
		const { call, sent, live } = setup();
		expect(await call(" s-old ", "Rebase on main")).toBe("Session s-old runs in the dashboard and got your message; link it as [the session](#session/s-old).");
		expect(live["s-old"]).toBe("i2");
		expect(sent).toEqual(["s-old (followUp): Rebase on main"]);
	});

	test("delivers an interrupting message into the session's running turn instead of queueing it", async () => {
		const { call, sent } = setup();
		await call("s-old", "Stop, the API changed", true);
		await call("s-old", "Then rebase", false);
		expect(sent).toEqual(["s-old (steer): Stop, the API changed", "s-old (followUp): Then rebase"]);
	});

	test("holds an interrupting message while a question to the user is open, and delivers it into the turn once, after the answer", async () => {
		const { call, sent, requests, resumes } = setup();
		requests.push(question);
		expect(await call("s-old", "Stop, the API changed", true)).toContain("your message waits for the answer");
		resumes.check();
		expect(sent).toEqual(["s-old (followUp): Stop, the API changed"]);
		requests.pop();
		resumes.check();
		resumes.check();
		expect(sent).toEqual(["s-old (followUp): Stop, the API changed", "s-old (promoted): Stop, the API changed"]);
	});

	test("says the session is in the middle of a turn, and quotes the messages waiting for the caller without naming a sender", async () => {
		const { call, sent, receiver, queue } = setup();
		receiver.status = "working";
		expect(await call("s-old", "Rebase on main")).toBe("Session s-old is in the middle of a turn, so it reads your message once that turn ends; link it as [the session](#session/s-old).");
		queue.followUp.push("[omp-agents] A pull request merged.", "Already rebased.\nLanding now.");
		const answer = await call("s-old", "Stop", true);
		expect(answer).toContain("is in the middle of a turn, so it reads your message right after its current tool call");
		expect(answer).toContain("may come from that session or another sender");
		expect(answer).toEndWith("\n\n> Already rebased.\n> Landing now.");
		expect(answer).not.toContain("A pull request merged");
		expect(sent).toEqual(["s-old (followUp): Rebase on main", "s-old (steer): Stop"]);
	});

	test("answers for an idle session as before, even while messages wait for the caller", async () => {
		const { call, queue } = setup();
		queue.followUp.push("Already rebased.");
		expect(await call("s-old", "Rebase on main")).toBe("Session s-old runs in the dashboard and got your message; link it as [the session](#session/s-old).");
	});

	test("finds a past session by its exact title, in any case, and refuses a title two sessions share", async () => {
		const { call, sent } = setup();
		expect(await call("old IMPORTER", null)).toBe("Session s-old runs in the dashboard; link it as [the session](#session/s-old).");
		expect(call("Twin", "Hi")).rejects.toThrow('2 past sessions are titled "Twin"; pass the session\'s id instead.');
		expect(sent).toEqual([]);
	});

	test("messages a paired computer's session by its title, and says which computer it runs on", async () => {
		const { call, sent } = setup();
		expect(await call("port", "Run the tests")).toBe("Session s-pc runs on Gaming PC and got your message; link it as [the session](#session/s-pc).");
		expect(sent).toEqual(["s-pc (followUp): Run the tests"]);
	});

	test("refuses the caller's own session and an unknown one, sending nothing", async () => {
		const { call, sent } = setup();
		expect(call("s-me", "Hi")).rejects.toThrow("A session cannot resume itself.");
		expect(call("s-gone", null)).rejects.toThrow("this session's file is not known");
		expect(sent).toEqual([]);
	});
});
