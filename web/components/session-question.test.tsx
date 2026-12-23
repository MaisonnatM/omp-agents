/** The open question under a large image: it answers as the composer's card does, shares its draft, and keeps its keys from the image. */
import { expect, test } from "bun:test";
import { join } from "node:path";

// A new process mounts the real viewer, request card, and drafts with React DOM over a minimal in-memory DOM; the dialog, the zoom, and the card's looks are plain stand-ins.
const scenario = String.raw`
import { act, createElement, Fragment } from "react";
import { mock } from "bun:test";

const noop = () => {};
class Node {
	constructor(nodeType, nodeName) { Object.assign(this, { nodeType, nodeName, tagName: nodeName, childNodes: [], parentNode: null, attributes: new Map(), listeners: [], namespaceURI: "http://www.w3.org/1999/xhtml", style: { setProperty(name, value) { this[name] = value; }, removeProperty(name) { delete this[name]; } } }); }
	get ownerDocument() { return document; }
	get firstChild() { return this.childNodes[0] ?? null; }
	get lastChild() { return this.childNodes.at(-1) ?? null; }
	get nextSibling() { const siblings = this.parentNode?.childNodes ?? []; return siblings[siblings.indexOf(this) + 1] ?? null; }
	appendChild(child) { child.parentNode?.removeChild(child); this.childNodes.push(child); child.parentNode = this; return child; }
	insertBefore(child, before) { child.parentNode?.removeChild(child); const at = this.childNodes.indexOf(before); this.childNodes.splice(at < 0 ? this.childNodes.length : at, 0, child); child.parentNode = this; return child; }
	removeChild(child) { this.childNodes.splice(this.childNodes.indexOf(child), 1); child.parentNode = null; return child; }
	contains(node) { for (let at = node; at; at = at.parentNode) if (at === this) return true; return false; }
	get textContent() { return this.nodeType === 3 ? this.nodeValue : this.childNodes.map(child => child.textContent).join(""); }
	set textContent(text) { for (const child of this.childNodes) child.parentNode = null; this.childNodes = []; if (text !== "") this.appendChild(Object.assign(new Node(3, "#text"), { nodeValue: String(text) })); }
	setAttribute(name, value) { this.attributes.set(name, String(value)); }
	getAttribute(name) { return this.attributes.get(name) ?? null; }
	removeAttribute(name) { this.attributes.delete(name); }
	hasAttribute(name) { return this.attributes.has(name); }
	addEventListener(type, listener, options) { this.listeners.push({ type, listener, capture: options === true || options?.capture === true }); }
	removeEventListener(type, listener) { this.listeners = this.listeners.filter(each => each.type !== type || each.listener !== listener); }
	focus() {}
	blur() {}
}
Node.prototype.oninput = null;
const document = new Node(9, "#document");
Object.assign(document, {
	createElement: tag => new Node(1, tag.toUpperCase()),
	createElementNS: (_, tag) => new Node(1, tag.toUpperCase()),
	createTextNode: text => Object.assign(new Node(3, "#text"), { nodeValue: text }),
	activeElement: null,
	querySelector: () => null,
});
document.body = document.documentElement = new Node(1, "BODY");
const container = document.body.appendChild(new Node(1, "DIV"));
const localStorage = { getItem: () => null, setItem: noop, removeItem: noop };
Object.assign(globalThis, { window: globalThis, document, localStorage, addEventListener: noop, removeEventListener: noop, HTMLIFrameElement: class {}, requestAnimationFrame: noop, IS_REACT_ACT_ENVIRONMENT: true });

const dir = process.env.DIR;
const plain = tag => ({ children, onKeyDown }) => createElement(tag, { onKeyDown }, children);
let zoomKeys = 0;
mock.module(dir + "/ui/dialog.tsx", () => ({ Dialog: plain("section"), DialogBackdrop: () => null, DialogClose: () => null, DialogContent: plain("section"), DialogDescription: plain("p"), DialogTitle: plain("h2") }));
mock.module(dir + "/ui/button.tsx", () => ({ Button: ({ children, onClick }) => createElement("button", { onClick }, children) }));
mock.module(dir + "/ui/tooltip.tsx", () => ({ Tooltip: ({ children }) => createElement(Fragment, null, children) }));
mock.module(dir + "/ui/approval-card.tsx", () => ({ ApprovalCard: () => null, KeyHint: () => null }));
mock.module(dir + "/toaster.tsx", () => ({ toasts: noop }));
mock.module(dir + "/zoom-pane.tsx", () => ({ useZoom: () => ({ level: 1 }), ZoomControls: () => null, ZoomPane: () => createElement("i", { "data-image": "" }), zoomKey: () => (zoomKeys++, false) }));
mock.module(dir + "/question-card.tsx", () => ({
	QuestionCard: ({ question, text, onAnswer, onTextChange }) => createElement("form", null, question.title,
		question.kind === "text"
			? [createElement("textarea", { key: "t", value: text, onChange: event => onTextChange(event.target.value) }), createElement("button", { key: "s", type: "button", onClick: () => onAnswer({ kind: "text", text }) }, "Submit")]
			: question.options.map((option, index) => createElement("button", { key: index, type: "button", onClick: () => onAnswer({ kind: "option", index }) }, option.label ?? option.title))),
}));
const sent = [];
mock.module(dir + "/dashboard-context.tsx", () => ({ useDashboardActions: () => ({ request: async message => { sent.push(message); } }) }));
const { createRoot } = await import("react-dom/client");
const { ImageViewer } = await import(dir + "/media-viewer.tsx");
const { SessionQuestion, SessionQuestionCard } = await import(dir + "/session-question.tsx");

const walk = node => [node, ...node.childNodes.flatMap(walk)];
const viewer = () => walk(container).find(node => node.tagName === "SECTION");
const buttons = node => walk(node).filter(each => each.tagName === "BUTTON");
const pick = (node, label) => buttons(node).find(each => each.textContent.startsWith(label));
const field = node => walk(node).find(each => each.tagName === "TEXTAREA");
// React gives a new field its text as defaultValue.
const typed = node => field(node)?.value ?? field(node)?.defaultValue ?? null;
function fire(target, type, init = {}) {
	const event = { type, target, srcElement: target, bubbles: true, cancelable: true, defaultPrevented: false, timeStamp: 0, isTrusted: true, preventDefault() { this.defaultPrevented = true; }, stopPropagation: noop, ...init };
	for (const capture of [true, false]) for (const each of container.listeners) if (each.type === type && each.capture === capture) each.listener(event);
}
const click = node => act(async () => fire(node, "click", { button: 0 }));
const type = (node, value) => act(async () => { node.value = value; fire(node, "input"); });
const key = (node, name) => act(async () => fire(node, "keydown", { key: name }));

const view = { kind: "live", instanceId: "i1", agentId: null };
const ask = { id: "r1", kind: "ask", title: "Layout?", deadline: null, questions: [{ id: "q1", question: "Layout?", header: null, options: [{ label: "Sidebar", description: null }, { label: "Top bar", description: null }], multi: false, recommended: null }] };
const steps = [];
const root = createRoot(container);
const render = ({ open = true, requests = [ask], session = true }) => act(async () => {
	const image = open && createElement(ImageViewer, { key: "viewer", src: "/a.png", caption: "A", index: 0, count: 2, previousLabel: "Previous", nextLabel: "Next", onIndex: index => steps.push(index), onClose: noop });
	root.render(session ? createElement(SessionQuestion, { view, requests }, createElement("main", { key: "composer" }, createElement(SessionQuestionCard, { view, requests, shortcuts: false })), image) : image);
});
const composer = () => walk(container).find(node => node.tagName === "MAIN");
const results = {};
switch (process.env.CASE) {
	case "answer": {
		await render({});
		await click(pick(viewer(), "Top bar"));
		await click(pick(composer(), "Sidebar"));
		Object.assign(results, { sent });
		break;
	}
	case "draft": {
		await render({});
		await click(pick(viewer(), "Other"));
		await type(field(viewer()), "A mix of both");
		results.composer = typed(composer());
		await render({ open: false });
		results.closed = typed(composer());
		await type(field(composer()), "A mix, sidebar first");
		await render({});
		results.reopened = typed(viewer());
		break;
	}
	case "keys": {
		await render({});
		await click(pick(viewer(), "Other"));
		for (const name of ["ArrowLeft", "ArrowRight", "+", "-", "0"]) await key(field(viewer()), name);
		results.inField = { steps: [...steps], zoomKeys };
		await key(walk(viewer()).find(node => node.getAttribute("data-image") !== null), "ArrowRight");
		results.onImage = { steps: [...steps], zoomKeys };
		break;
	}
	case "none": {
		await render({ requests: [] });
		results.noQuestion = walk(viewer()).some(node => node.tagName === "FORM");
		await render({ session: false });
		results.noSession = walk(viewer()).some(node => node.tagName === "FORM");
		break;
	}
}
console.log(JSON.stringify(results));
`;

async function run(name: string) {
	const child = Bun.spawn([process.execPath, "--eval", scenario], { cwd: join(import.meta.dir, ".."), env: { ...process.env, CASE: name, DIR: import.meta.dir }, stdout: "pipe", stderr: "pipe" });
	const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	expect({ exitCode, stderr }).toEqual({ exitCode: 0, stderr: "" });
	return JSON.parse(stdout);
}

test("an answer picked under a large image goes to the session once, and the composer's card then takes no other", async () => {
	expect((await run("answer")).sent).toEqual([{ t: "answer", instanceId: "i1", requestId: "r1", answer: { kind: "ask", answers: [{ id: "q1", selected: ["Top bar"], custom: null }] } }]);
}, 60_000);

test("what is typed under a large image shows above the composer, and stays when the viewer closes and opens again", async () => {
	expect(await run("draft")).toEqual({ composer: "A mix of both", closed: "A mix of both", reopened: "A mix, sidebar first" });
}, 60_000);

test("keys pressed in the question neither change the image nor zoom it, while the same keys on the image do", async () => {
	const { inField, onImage } = await run("keys");
	expect(inField).toEqual({ steps: [], zoomKeys: 0 });
	expect(onImage).toEqual({ steps: [1], zoomKeys: 1 });
}, 60_000);

test("a large image shows no question when the session asks none or the image belongs to no session", async () => {
	expect(await run("none")).toEqual({ noQuestion: false, noSession: false });
}, 60_000);
