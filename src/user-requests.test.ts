import { afterEach, describe, expect, test, vi } from "bun:test";
import type { UserRequest } from "./shared/sessions";
import { PendingRequests, parseCollabRequest, parseRpcRequest, rpcResponse } from "./user-requests";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const NOW = 1_790_000_000_000;

afterEach(() => {
	vi.useRealTimers();
});

const AFTER = resolve("/Users/me/after.png");
const AFTER_URL = pathToFileURL(AFTER).href;

describe("parseRpcRequest", () => {
	test("maps each dialog method and its cancel, and ignores fire-and-forget frames", () => {
		const frame = (method: string, fields: Record<string, unknown>) => ({ type: "extension_ui_request", id: "r1", method, ...fields });
		expect(
			parseRpcRequest(
				frame("select", { title: "Pick", options: ["Red", "Blue"], optionDetails: [{}, { description: " calm " }], timeout: 30_000 }),
				NOW,
			),
		).toEqual({
			kind: "add",
			request: {
				id: "r1",
				title: "Pick",
				deadline: NOW + 30_000,
				kind: "select",
				options: [
					{ label: "Red", description: null },
					{ label: "Blue", description: "calm" },
				],
				checkboxes: 0,
				checked: [],
			},
		});
		expect(parseRpcRequest(frame("confirm", { title: "Deploy?", message: "To staging" }), NOW)).toStrictEqual({
			kind: "add",
			request: { id: "r1", title: "Deploy?", deadline: null, kind: "confirm", message: "To staging" },
		});
		expect(parseRpcRequest(frame("input", { title: "Name", placeholder: "e.g. x" }), NOW)).toEqual({
			kind: "add",
			request: { id: "r1", title: "Name", deadline: null, kind: "text", field: "line", placeholder: "e.g. x", prefill: "" },
		});
		expect(parseRpcRequest(frame("input", { title: "API key", placeholder: "sk-…", secret: true }), NOW)).toEqual({
			kind: "add",
			request: { id: "r1", title: "API key", deadline: null, kind: "text", field: "secret", placeholder: "sk-…", prefill: "" },
		});
		expect(parseRpcRequest(frame("editor", { title: "Notes", prefill: "draft" }), NOW)).toEqual({
			kind: "add",
			request: { id: "r1", title: "Notes", deadline: null, kind: "text", field: "lines", placeholder: null, prefill: "draft" },
		});
		expect(parseRpcRequest(frame("cancel", { targetId: "r0" }), NOW)).toEqual({ kind: "cancel", id: "r0" });
		expect(parseRpcRequest(frame("notify", { message: "hi" }), NOW)).toBeNull();
		expect(parseRpcRequest(frame("select", { title: "Pick", options: [1, 2] }), NOW)).toBeNull();
	});

	test("keeps a confirmation's tool call and enclosing call separate from its reply id", () => {
		const frame = { type: "extension_ui_request", id: "r1", method: "confirm", title: "Deploy?", message: "To staging", toolCallId: "call-2" };
		const request: UserRequest = { id: "r1", kind: "confirm", title: "Deploy?", message: "To staging", deadline: null, toolCallId: "call-2" };
		expect(parseRpcRequest({ ...frame, parentToolCallId: "call-1" }, NOW)).toStrictEqual({
			kind: "add",
			request: { ...request, parentToolCallId: "call-1" },
		});
		expect(parseRpcRequest(frame, NOW)).toStrictEqual({ kind: "add", request });
		expect(parseRpcRequest({ ...frame, toolCallId: 2, parentToolCallId: null }, NOW)).toStrictEqual({
			kind: "add",
			request: { id: "r1", kind: "confirm", title: "Deploy?", message: "To staging", deadline: null },
		});
	});

	test("reads an ask multi-select step as checkbox rows, its checked rows, and its trailing actions", () => {
		const frame = {
			type: "extension_ui_request",
			id: "r2",
			method: "select",
			title: "(1 selected) Scope",
			options: ["Combobox", "Color Picker", "Other (type your own)", "✓ Done selecting"],
			selectionMarker: "checkbox",
			checkedIndices: [1, 3, 7],
			markableCount: 3,
		};
		expect(parseRpcRequest(frame, NOW)).toMatchObject({ kind: "add", request: { kind: "select", checkboxes: 3, checked: [1] } });
	});

	test("reads a whole ask as one request titled by its first question, and drops a malformed one", () => {
		const questions = [
			{ id: "langs", question: "Which languages?", header: " Stack ", options: [{ label: "TS" }, { label: "Go", description: "fast" }], multi: true, recommended: 1 },
			{ id: "db", question: "Database?", options: [{ label: "SQLite" }], recommended: 5 },
		];
		expect(parseRpcRequest({ type: "extension_ui_request", id: "r1", method: "ask", questions, timeout: 10_000 }, NOW)).toEqual({
			kind: "add",
			request: {
				id: "r1",
				title: "Which languages?",
				deadline: NOW + 10_000,
				kind: "ask",
				questions: [
					{ id: "langs", question: "Which languages?", header: "Stack", options: [{ label: "TS", description: null }, { label: "Go", description: "fast" }], multi: true, recommended: 1 },
					{ id: "db", question: "Database?", header: null, options: [{ label: "SQLite", description: null }], multi: false, recommended: null },
				],
			},
		});
		expect(parseRpcRequest({ type: "extension_ui_request", id: "r1", method: "ask", questions: [] }, NOW)).toBeNull();
		expect(parseRpcRequest({ type: "extension_ui_request", id: "r1", method: "ask", questions: [{ id: "x", options: [] }] }, NOW)).toBeNull();
	});

	test("reads an ask tool form as one ask request, a question per named field, and answers with the form's data", () => {
		const html = `<form>
			<input type="hidden" name="token" value="t1">
			<fieldset><legend>Store</legend>
				<label><input type="radio" name="store" value="sqlite" checked> SQLite</label>
				<label><input type="radio" name="store" value="redis"> Redis</label>
				<label><input type="radio" name="store" value="pg" disabled> Postgres</label>
			</fieldset>
			<fieldset><legend>Extras</legend>
				<label><input type="checkbox" name="extras" value="a"> Same</label>
				<label><input type="checkbox" name="extras" value="b"> Same</label>
			</fieldset>
			<label>Days <input type="number" name="days" value="30"></label>
		</form>`;
		const change = parseRpcRequest({ type: "extension_ui_request", id: "f1", method: "form", html, timeout: 5_000 }, NOW);
		if (change?.kind !== "add" || !change.form) throw new Error("expected a form request");
		const { request, form } = change;
		if (request.kind !== "ask") throw new Error("expected an ask request");
		expect(request.deadline).toBe(NOW + 5_000);
		expect(request.questions.map(({ id, options, multi, recommended }) => ({ id, labels: options.map(option => option.label), multi, recommended }))).toEqual([
			{ id: "store", labels: ["SQLite", "Redis"], multi: false, recommended: 0 },
			{ id: "extras", labels: ["Same", "Same (b)"], multi: true, recommended: null },
			{ id: "days", labels: [], multi: false, recommended: null },
		]);
		expect(request.questions[2]!.question).toContain("(default: 30)");
		const reply = (store: string[], custom: string | null, days: string | null) => ({
			kind: "ask" as const,
			answers: [
				{ id: "store", selected: store, custom },
				{ id: "extras", selected: ["Same (b)"], custom: null },
				{ id: "days", selected: [], custom: days },
			],
		});
		expect(rpcResponse("f1", reply(["Redis"], null, null), form)).toEqual({ type: "extension_ui_response", id: "f1", data: { token: "t1", store: "redis", extras: ["b"], days: 30 } });
		expect(rpcResponse("f1", reply([], "MySQL", "7"), form)).toEqual({ type: "extension_ui_response", id: "f1", data: { token: "t1", store: "MySQL", extras: ["b"], days: 7 } });
	});

	test("shows a form's text with its questions and asks each named swipe card, answering with true, false, or nothing when skipped", () => {
		const html = `<form>
			<p>Cleanup: swipe right to remove.</p>
			<booldeck yes="Remove" no="Keep">
				<card name="rejoin"><p>Rejoin a game</p><p>Unused since V0.</p></card>
				<card name="wifi"><p>Wi-Fi simulator</p></card>
				<card><p>No name</p></card>
			</booldeck>
		</form>`;
		const change = parseRpcRequest({ type: "extension_ui_request", id: "d1", method: "form", html }, NOW);
		if (change?.kind !== "add" || change.request.kind !== "ask") throw new Error("expected an ask request");
		const { request, form } = change;
		expect(request.title).toBe("Rejoin a game");
		expect(request.questions.map(({ id, question, options }) => ({ id, question, labels: options.map(option => option.label) }))).toEqual([
			{ id: "rejoin", question: "Rejoin a game\n\nCleanup: swipe right to remove.\n\nUnused since V0.", labels: ["Remove", "Keep"] },
			{ id: "wifi", question: "Wi-Fi simulator", labels: ["Remove", "Keep"] },
		]);
		const answers = [
			{ id: "rejoin", selected: ["Remove"], custom: null },
			{ id: "wifi", selected: [], custom: "later" },
		];
		expect(rpcResponse("d1", { kind: "ask", answers }, form)).toEqual({ type: "extension_ui_response", id: "d1", data: { rejoin: true } });
		answers[1] = { id: "wifi", selected: ["Keep"], custom: null };
		expect(rpcResponse("d1", { kind: "ask", answers }, form)).toEqual({ type: "extension_ui_response", id: "d1", data: { rejoin: true, wifi: false } });

		const fields = parseRpcRequest({ type: "extension_ui_request", id: "c1", method: "form", html: `<form><p>The plan.</p><label>Name <input name="n"></label><p>Then we ship.</p></form>` }, NOW);
		if (fields?.kind !== "add" || fields.request.kind !== "ask") throw new Error("expected an ask request");
		expect(fields.request.questions[0]!.question).toBe("Name\n\nThe plan.\n\nThen we ship.");

		const read = parseRpcRequest({ type: "extension_ui_request", id: "f2", method: "form", html: "<form><p>Nothing to fill</p></form>" }, NOW);
		if (read?.kind !== "add" || read.request.kind !== "ask") throw new Error("a form with nothing to fill still asks, so omp gets its answer");
		expect(read.request.questions[0]!.question).toContain("Nothing to fill");
		expect(rpcResponse("f2", { kind: "ask", answers: [{ id: "continue", selected: ["Continue"], custom: null }] }, read.form)).toEqual({ type: "extension_ui_response", id: "f2", data: {} });
	});

	test("gives each question the pictures on this computer the form shows with it, and leaves out web pictures", () => {
		const html = `<form>
			<img src="shots/before.png" alt="Before"><img src="https://example.com/x.png" alt="Web">
			<p>Keep the grid?</p>
			<label><input type="radio" name="grid" value="yes"> Yes</label>
			<label><input type="radio" name="grid" value="no"> No</label>
			<label>Notes <input name="notes"></label>
			<img src="${AFTER_URL}" alt="After">
			<booldeck><card name="lamp"><img src="/abs/lamp.png" alt="Lamp"><p>Keep the lamp?</p></card></booldeck>
		</form>`;
		const change = parseRpcRequest({ type: "extension_ui_request", id: "p1", method: "form", html }, NOW);
		if (change?.kind !== "add" || change.request.kind !== "ask") throw new Error("expected an ask request");
		expect(change.request.questions.map(({ id, images }) => ({ id, images }))).toEqual([
			{ id: "grid", images: ["shots/before.png"] },
			{ id: "notes", images: [AFTER] },
			{ id: "lamp", images: ["/abs/lamp.png"] },
		]);

		const only = parseRpcRequest({ type: "extension_ui_request", id: "p2", method: "form", html: `<form><p>Look.</p><img src="a.png" alt="A"></form>` }, NOW);
		if (only?.kind !== "add" || only.request.kind !== "ask") throw new Error("expected an ask request");
		expect(only.request.questions[0]!.images).toEqual(["a.png"]);
	});
});

test("rpcResponse writes omp's extension_ui_response for each answer", () => {
	expect(rpcResponse("r1", { kind: "value", value: "Blue" })).toEqual({ type: "extension_ui_response", id: "r1", value: "Blue" });
	expect(rpcResponse("r1", { kind: "confirm", confirmed: false })).toEqual({ type: "extension_ui_response", id: "r1", confirmed: false });
	expect(rpcResponse("r1", { kind: "cancel" })).toEqual({ type: "extension_ui_response", id: "r1", cancelled: true });
	expect(
		rpcResponse("r1", {
			kind: "ask",
			answers: [
				{ id: "langs", selected: ["TS", "Go"], custom: "Rust" },
				{ id: "db", selected: ["SQLite"], custom: null },
			],
		}),
	).toEqual({
		type: "extension_ui_response",
		id: "r1",
		answers: [
			{ id: "langs", selectedOptions: ["TS", "Go"], customInput: "Rust" },
			{ id: "db", selectedOptions: ["SQLite"] },
		],
	});
});

describe("parseCollabRequest", () => {
	test("keeps checked rows of a checkbox select and drops indices past the rows", () => {
		const request = {
			reqId: 7,
			kind: "select",
			title: "Languages",
			options: [{ label: "TypeScript", description: "typed JS" }, "Rust", "Next →"],
			selectionMarker: "checkbox",
			checkedIndices: [0, 9],
			markableCount: 2,
		};
		expect(parseCollabRequest(request)).toEqual({
			id: "7",
			title: "Languages",
			deadline: null,
			kind: "select",
			options: [
				{ label: "TypeScript", description: "typed JS" },
				{ label: "Rust", description: null },
				{ label: "Next →", description: null },
			],
			checkboxes: 2,
			checked: [0],
		});
	});

	test("reads an editor as a multi-line text request and a radio select as unchecked", () => {
		expect(parseCollabRequest({ reqId: 8, kind: "editor", title: "Custom answer: Languages" })).toEqual({
			id: "8",
			title: "Custom answer: Languages",
			deadline: null,
			kind: "text",
			field: "lines",
			placeholder: null,
			prefill: "",
		});
		expect(parseCollabRequest({ reqId: 9, kind: "select", title: "Ship?", options: ["Yes"], selectionMarker: "radio", checkedIndices: [0] })).toEqual({
			id: "9",
			title: "Ship?",
			deadline: null,
			kind: "select",
			options: [{ label: "Yes", description: null }],
			checkboxes: 0,
			checked: [],
		});
	});
});

describe("PendingRequests", () => {
	const select = (id: string, deadline: number | null = null): Extract<UserRequest, { kind: "select" }> => ({
		id,
		title: "Pick",
		deadline,
		kind: "select",
		options: [{ label: "Red", description: null }],
		checkboxes: 0,
		checked: [],
	});

	test("takes only answers the request can take, then forgets it", () => {
		const pending = new PendingRequests(() => {});
		pending.add(select("a"));
		pending.add({ id: "b", title: "Deploy?", deadline: null, kind: "confirm", message: "" });
		expect(pending.take("a", { kind: "value", value: "Green" })).toBe(false);
		expect(pending.take("a", { kind: "confirm", confirmed: true })).toBe(false);
		expect(pending.take("b", { kind: "value", value: "Red" })).toBe(false);
		expect(pending.list().map(request => request.id)).toEqual(["a", "b"]);
		expect(pending.take("a", { kind: "value", value: "Red" })).toBe(true);
		expect(pending.take("a", { kind: "value", value: "Red" })).toBe(false);
		expect(pending.take("b", { kind: "cancel" })).toBe(true);
		expect(pending.list()).toEqual([]);
	});

	test("an ask takes one answer per question in order, of its own rows, and one pick when single-select", () => {
		const pending = new PendingRequests(() => {});
		const option = (label: string) => ({ label, description: null });
		pending.add({
			id: "a",
			title: "Which languages?",
			deadline: null,
			kind: "ask",
			questions: [
				{ id: "langs", question: "Which languages?", header: null, options: [option("TS"), option("Go")], multi: true, recommended: null },
				{ id: "db", question: "Database?", header: null, options: [option("SQLite"), option("Postgres")], multi: false, recommended: null },
			],
		});
		const answer = (langs: string[], db: string[], custom: string | null = null) => ({
			kind: "ask" as const,
			answers: [
				{ id: "langs", selected: langs, custom: null },
				{ id: "db", selected: db, custom },
			],
		});
		expect(pending.take("a", { kind: "value", value: "TS" })).toBe(false);
		expect(pending.take("a", answer(["TS", "Rust"], ["SQLite"]))).toBe(false);
		expect(pending.take("a", answer(["TS", "TS"], ["SQLite"]))).toBe(false);
		expect(pending.take("a", answer(["TS"], ["SQLite", "Postgres"]))).toBe(false);
		expect(pending.take("a", answer(["TS"], ["SQLite"], "MySQL"))).toBe(false);
		expect(pending.take("a", { kind: "ask", answers: answer(["TS"], ["SQLite"]).answers.reverse() })).toBe(false);
		expect(pending.take("a", answer(["TS", "Go"], [], "MySQL"))).toBe(true);
	});

	test("a resent request replaces its copy in place", () => {
		const pending = new PendingRequests(() => {});
		pending.add(select("a"));
		pending.add(select("b"));
		pending.add({ ...select("a"), checked: [0] });
		expect(pending.list().map(request => [request.id, request.kind === "select" ? request.checked : null])).toEqual([
			["a", [0]],
			["b", []],
		]);
	});

	test("a request leaves at its deadline and reports the change", () => {
		vi.useFakeTimers({ now: NOW });
		let changes = 0;
		const pending = new PendingRequests(() => changes++);
		pending.add(select("a", NOW + 30_000));
		pending.add(select("b"));
		vi.advanceTimersByTime(29_999);
		expect(pending.list().map(request => request.id)).toEqual(["a", "b"]);
		vi.advanceTimersByTime(1);
		expect(pending.list().map(request => request.id)).toEqual(["b"]);
		expect(changes).toBe(3);
	});

	test("clear drops every request and its deadline timer", () => {
		vi.useFakeTimers({ now: NOW });
		let changes = 0;
		const pending = new PendingRequests(() => changes++);
		pending.add(select("a", NOW + 30_000));
		pending.clear();
		vi.advanceTimersByTime(60_000);
		expect(pending.list()).toEqual([]);
		expect(changes).toBe(2);
	});
});

describe("the dashboard's own questions", () => {
	const request: UserRequest = { id: "own1", title: "Start 2 sessions?", deadline: null, kind: "confirm", message: "" };

	test("resolve with the user's answer, which the caller never sends to omp", async () => {
		const pending = new PendingRequests(() => {});
		const answer = pending.ask(request, new AbortController().signal);
		expect(pending.take("own1", { kind: "confirm", confirmed: true })).toBe(false);
		expect(await answer).toEqual({ kind: "confirm", confirmed: true });
		expect(pending.list()).toEqual([]);
	});

	test("cancel when the call aborts or the session's questions clear", async () => {
		const pending = new PendingRequests(() => {});
		const abort = new AbortController();
		const aborted = pending.ask(request, abort.signal);
		abort.abort();
		expect(await aborted).toEqual({ kind: "cancel" });
		const cleared = pending.ask(request, new AbortController().signal);
		pending.clear();
		expect(await cleared).toEqual({ kind: "cancel" });
	});
});
