import { expect, test } from "bun:test";

// A new process mounts the real hook with React DOM, an in-memory localStorage, and a clock the scenario sets.
const scenario = String.raw`
import { act, createElement } from "react";

const noop = () => {};
const document = { addEventListener: noop, removeEventListener: noop };
const container = { nodeType: 1, nodeName: "DIV", tagName: "DIV", namespaceURI: "http://www.w3.org/1999/xhtml", ownerDocument: document, addEventListener: noop, removeEventListener: noop };
document.documentElement = container;
const memory = new Map();
const localStorage = { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value), removeItem: key => memory.delete(key) };
Object.assign(globalThis, { window: globalThis, document, localStorage, HTMLIFrameElement: class {}, IS_REACT_ACT_ENVIRONMENT: true });
let now = 0;
Date.now = () => now;
// React DOM reads these globals as it loads, so it is imported after they are set.
const { createRoot } = await import("react-dom/client");
const { appendToComposer, clearDraft, draftKey, NEW_DRAFT_KEY, putDraft, replaceInComposer, useComposerDraft, useComposerReplacements } = await import("./composer-drafts.ts");

const DAY = 24 * 60 * 60 * 1000;
const STORAGE_KEY = "omp-agents.composer-drafts";
const live = (sessionId, agentId = null) => draftKey({ sessionId, agentId });
let composer;
function Probe({ draftKey, seed }) {
	composer = useComposerDraft(draftKey, seed);
	return null;
}
const root = createRoot(container);
const open = async (draftKey, seed = "") => {
	await act(async () => root.render(null));
	await act(async () => root.render(createElement(Probe, { draftKey, seed })));
	return composer[0];
};
const type = text => act(async () => composer[1](text));
const stored = () => JSON.parse(memory.get(STORAGE_KEY) ?? "null");
const results = {};

await open(live("a"));
await type("for a");
await open(live("a", "agent-1"));
await type("for its subagent");
await open(live("b"));
await type("for b");
results.separate = { a: await open(live("a")), subagent: await open(live("a", "agent-1")), b: await open(live("b")), stored: stored() };

memory.clear();
results.seeded = [await open(live("seeded"), "Fix the build")];
await type("Fix the build first");
results.seeded.push(stored());
await type("Fix the build");
results.seeded.push(stored());
await type("Something else");
await type("");
results.seeded.push(stored(), await open(live("seeded"), "Fix the build"));

memory.clear();
putDraft(live("fork"), "the prompt it branched at");
results.put = await open(live("fork"));
clearDraft(live("fork"));
results.cleared = await open(live("fork"));

memory.clear();
const append = (draftKey, text) => act(async () => appendToComposer(draftKey, text));
await open(live("grab"));
await append(live("grab"), "[<h1>Get started</h1> in App]");
await type(composer[0] + "\nmake this bigger");
await append(live("grab"), "[<button>Count</button> in App]");
await append(live("other"), "[<p>Edit</p> in App]");
results.appended = { mounted: composer[0], other: stored()["conversation/other"].text };
await open(live("other"));
await append(live("grab"), "[<a>Docs</a> in App]");
results.appended.unmounted = stored()["conversation/grab"].text;

memory.clear();
putDraft(live("old"), "old");
now = 2 * DAY;
putDraft(live("recent"), "recent");
now = 31 * DAY;
putDraft(NEW_DRAFT_KEY, "new");
results.expiry = stored();

memory.set(STORAGE_KEY, "{not json");
results.corrupt = await open(live("a"));
memory.set(STORAGE_KEY, JSON.stringify({ "conversation/a": { text: 3, at: now }, "conversation/b": "bare", "conversation/c": { text: "kept", at: now } }));
results.mistyped = [await open(live("a")), await open(live("b")), await open(live("c"))];

memory.clear();
const received = [];
function Receiver({ draftKey }) {
	useComposerReplacements(draftKey, replacement => received.push(replacement));
	return null;
}
const replace = (draftKey, base, replacement) => act(async () => replaceInComposer(draftKey, base, replacement));
await act(async () => root.render(createElement(Receiver, { draftKey: live("mic") })));
await replace(live("mic"), "fix  bug", { start: 4, end: 4, text: "the" });
results.replaced = { mounted: received, storedWhileMounted: stored() };
await act(async () => root.render(null));
putDraft(live("kept"), "fix it now");
await replace(live("kept"), "ignored", { start: 4, end: 6, text: "the bug" });
await replace(live("gone"), "say  then", { start: 4, end: 4, text: "hi" });
await replace(live("short"), "ab", { start: 5, end: 9, text: "!" });
results.replaced.unmounted = { kept: stored()["conversation/kept"].text, gone: stored()["conversation/gone"].text, short: stored()["conversation/short"].text };
await act(async () => root.unmount());
console.log(JSON.stringify(results));
`;

test("each composer keeps its own draft, forgets one equal to its seed or empty, drops drafts untouched for 30 days or unreadable, and takes appended or replacing text in place or in its draft", async () => {
	const child = Bun.spawn([process.execPath, "--eval", scenario], { cwd: import.meta.dir, stdout: "pipe", stderr: "pipe" });
	const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	expect({ exitCode, stderr }).toEqual({ exitCode: 0, stderr: "" });
	const day = 24 * 60 * 60 * 1000;
	expect(JSON.parse(stdout)).toEqual({
		separate: {
			a: "for a",
			subagent: "for its subagent",
			b: "for b",
			stored: { "conversation/a": { text: "for a", at: 0 }, "conversation/a/agent-1": { text: "for its subagent", at: 0 }, "conversation/b": { text: "for b", at: 0 } },
		},
		seeded: ["Fix the build", { "conversation/seeded": { text: "Fix the build first", at: 0 } }, {}, {}, "Fix the build"],
		put: "the prompt it branched at",
		cleared: "",
		appended: {
			mounted: "[<h1>Get started</h1> in App]\nmake this bigger\n\n[<button>Count</button> in App]",
			other: "[<p>Edit</p> in App]",
			unmounted: "[<h1>Get started</h1> in App]\nmake this bigger\n\n[<button>Count</button> in App]\n\n[<a>Docs</a> in App]",
		},
		expiry: { "conversation/recent": { text: "recent", at: 2 * day }, new: { text: "new", at: 31 * day } },
		corrupt: "",
		mistyped: ["", "", "kept"],
		replaced: {
			mounted: [{ start: 4, end: 4, text: "the" }],
			storedWhileMounted: null,
			unmounted: { kept: "fix the bug now", gone: "say hi then", short: "ab!" },
		},
	});
});
