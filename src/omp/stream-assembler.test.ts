import { expect, test } from "bun:test";
import { StreamAssembler } from "./stream-assembler";

type Frame = Record<string, unknown>;

const update = (assistantMessageEvent: Frame, messageId = "msg-1"): Frame => ({ type: "message_update", messageId, message: { role: "assistant" }, assistantMessageEvent });
const partialOf = (frame: unknown): Frame => ((frame as Frame).assistantMessageEvent as Frame).partial as Frame;

const START = { type: "message_start", messageId: "msg-1", message: { role: "assistant", content: [], timestamp: 5 } };

test("text and thinking deltas rebuild the whole reply, in both message and partial", () => {
	const stream = new StreamAssembler();
	stream.rebuild(START);
	stream.rebuild(update({ type: "start", message: { role: "assistant", content: [], timestamp: 5 } }));
	stream.rebuild(update({ type: "thinking_start", contentIndex: 0, block: { type: "thinking", thinking: "" } }));
	stream.rebuild(update({ type: "thinking_delta", contentIndex: 0, delta: "hm" }));
	stream.rebuild(update({ type: "thinking_end", contentIndex: 0, content: "hmm", block: { type: "thinking", thinkingSignature: "sig" } }));
	stream.rebuild(update({ type: "text_start", contentIndex: 1 }));
	stream.rebuild(update({ type: "text_delta", contentIndex: 1, delta: "Hel" }));
	const last = stream.rebuild(update({ type: "text_delta", contentIndex: 1, delta: "lo" })) as Frame;
	const expected = { role: "assistant", timestamp: 5, content: [{ type: "thinking", thinking: "hmm", thinkingSignature: "sig" }, { type: "text", text: "Hello" }] };
	expect(partialOf(last)).toEqual(expected);
	expect(last.message).toEqual(expected);
});

test("a tool call's streamed arguments parse as they grow, and its end replaces them whole", () => {
	const stream = new StreamAssembler();
	stream.rebuild(START);
	stream.rebuild(update({ type: "toolcall_start", contentIndex: 0, block: { type: "toolCall", id: "call-1", name: "read", arguments: {} } }));
	const partial = stream.rebuild(update({ type: "toolcall_delta", contentIndex: 0, delta: '{"path":"src/a' }));
	expect((partialOf(partial).content as Frame[])[0]).toEqual({ type: "toolCall", id: "call-1", name: "read", arguments: { path: "src/a" } });
	const end = stream.rebuild(update({ type: "toolcall_end", contentIndex: 0, toolCall: { type: "toolCall", id: "call-1", name: "read", arguments: { path: "src/a.ts" } } }));
	expect((partialOf(end).content as Frame[])[0]).toEqual({ type: "toolCall", id: "call-1", name: "read", arguments: { path: "src/a.ts" } });
});

test("a message a reader already holds never changes under a later delta", () => {
	const stream = new StreamAssembler();
	stream.rebuild(START);
	stream.rebuild(update({ type: "text_start", contentIndex: 0 }));
	const first = partialOf(stream.rebuild(update({ type: "text_delta", contentIndex: 0, delta: "a" })));
	stream.rebuild(update({ type: "text_delta", contentIndex: 0, delta: "b" }));
	expect(first.content).toEqual([{ type: "text", text: "a" }]);
});

test("a delta of a message whose start it never saw is null, and a whole frame then gives the base later deltas apply to", () => {
	const stream = new StreamAssembler();
	expect(stream.rebuild(update({ type: "text_delta", contentIndex: 0, delta: "lost" }))).toBeNull();
	const whole = update({ type: "text_delta", contentIndex: 0, delta: "b", partial: { role: "assistant", content: [{ type: "text", text: "ab" }, { type: "toolCall", id: "c", name: "x", arguments: { a: 1 } }] } });
	expect(stream.rebuild(whole)).toBe(whole);
	const next = stream.rebuild(update({ type: "text_delta", contentIndex: 0, delta: "c" }));
	expect((partialOf(next).content as Frame[])[0]).toEqual({ type: "text", text: "abc" });
	// The call's earlier arguments came whole, so a delta of its rest cannot be parsed alone; they stay until its end.
	const call = stream.rebuild(update({ type: "toolcall_delta", contentIndex: 1, delta: ',"b":2}' }));
	expect((partialOf(call).content as Frame[])[1]).toEqual({ type: "toolCall", id: "c", name: "x", arguments: { a: 1 } });
});

test("done replaces the rebuilt message with omp's final one, and the end forgets it", () => {
	const stream = new StreamAssembler();
	stream.rebuild(START);
	const final = { role: "assistant", content: [{ type: "text", text: "done" }], stopReason: "stop" };
	expect(partialOf(stream.rebuild(update({ type: "done", reason: "stop", message: final })))).toEqual(final);
	stream.rebuild({ type: "message_end", messageId: "msg-1", message: final });
	expect(stream.rebuild(update({ type: "text_delta", contentIndex: 0, delta: "x" }))).toBeNull();
});

test("frames other than a message update pass as they came", () => {
	const stream = new StreamAssembler();
	const frame = { type: "tool_execution_end", toolCallId: "c" };
	expect(stream.rebuild(frame)).toBe(frame);
});
