/** A click on a conversation's link to a page on this computer: it opens when it answers, and a stopped one offers what can work. */
import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import type { DevServerStart } from "../src/shared/processes";
import type { ClientMsg } from "../src/shared/protocol";
import { toasts } from "./components/toaster";
import { endedAdvice, type LinkSession, openLocalPage } from "./local-pages";

const url = "http://localhost:4321/settings";
const open = mock((_url: string) => null);
const saved = globalThis.window;
let puts: { path: string; body: unknown }[];
let prompts: ClientMsg[];
let answers: boolean | Error;
let start: DevServerStart;

const live: LinkSession = { view: { kind: "live", instanceId: "i1", agentId: null }, request: async msg => void prompts.push(msg) };

beforeEach(() => {
	puts = [];
	prompts = [];
	answers = false;
	start = { started: { port: 4321, command: "bun run dev --port 4321" } };
	open.mockClear();
	globalThis.window = { open } as unknown as typeof window;
	spyOn(globalThis, "fetch").mockImplementation((async (path: string, init?: RequestInit) => {
		if (init?.method === "PUT") {
			puts.push({ path, body: JSON.parse(String(init.body)) });
			return Response.json(start);
		}
		if (path !== `/api/local-page?url=${encodeURIComponent(url)}`) return Response.json([]);
		if (answers instanceof Error) throw answers;
		return Response.json({ answers });
	}) as typeof fetch);
});

afterEach(() => {
	toasts.dismiss();
	mock.restore();
	globalThis.window = saved;
});

const opened = (): string[] => open.mock.calls.map(([address]) => address);
const shown = () => toasts.toasts().map(({ title, action }) => ({ title, action: action?.label }));
/** Clicks the shown toast's button and waits for what it started to settle. */
async function clickAction(): Promise<void> {
	const [toast] = toasts.toasts();
	(toast!.action!.onAction as unknown as () => void)();
	const { promise, resolve } = Promise.withResolvers<void>();
	const stop = toasts.subscribe(() => {
		if (!toasts.toasts().some(({ type }) => type === "loading")) resolve();
	});
	await promise;
	stop();
}

test("a page that answers opens, and so does one the dashboard could not check", async () => {
	answers = true;
	await openLocalPage(url, live);
	answers = new Error("offline");
	await openLocalPage(url, live);
	expect(opened()).toEqual([url, url]);
	expect(shown()).toEqual([]);
});

test("Start again starts a stopped page's server on the link's own port, then opens the page", async () => {
	await openLocalPage(url, live);
	expect(opened()).toEqual([]);
	expect(shown()).toEqual([{ title: "Nothing answers at localhost:4321", action: "Start again" }]);
	await clickAction();
	expect(puts).toEqual([{ path: "/api/session-processes/start-server", body: { instanceId: "i1", port: 4321 } }]);
	expect(opened()).toEqual([url]);
	expect(prompts).toEqual([]);
});

test("Start again asks the session for that exact address when the dashboard cannot start the server", async () => {
	start = { fallback: "no package.json" };
	await openLocalPage(url, live);
	await clickAction();
	expect(opened()).toEqual([]);
	expect(prompts).toEqual([expect.objectContaining({ t: "prompt", view: { kind: "live", instanceId: "i1", agentId: null }, delivery: "followUp", text: expect.stringContaining(url) })]);
	expect(shown()[0]!.title).toBe("Asked the session to start it again");
});

test("a stopped page of an ended session says what to do and offers no button", async () => {
	await openLocalPage(url, { advice: endedAdvice(true) });
	expect(opened()).toEqual([]);
	expect(toasts.toasts().map(({ description, action }) => ({ description, action }))).toEqual([{ description: "This session has ended. Resume it, then click the link again.", action: undefined }]);
});
