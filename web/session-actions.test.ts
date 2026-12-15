import { describe, expect, test } from "bun:test";
import type { LinkedPullRequest } from "../src/shared/github";
import type { ControlPhase, PastSession, RosterHost } from "../src/shared/sessions";
import { rowStatusOf } from "./attention";
import { CONFIRM_DELETE, paletteGroups, type SessionActionContext, type SessionActions, type SessionEntry, sessionActions } from "./session-actions";

const noop = (): void => {};
const context = (change: Partial<SessionActionContext> = {}): SessionActionContext => ({
	onScreen: false,
	pinned: false,
	archived: false,
	ending: false,
	open: noop,
	rename: noop,
	togglePin: noop,
	markUnread: noop,
	changeArchived: noop,
	end: noop,
	deleteSession: noop,
	workspaceSettings: null,
	...change,
});
const TURN = { at: 1_000, reply: "Done." };
const live = (control: ControlPhase, change: Partial<RosterHost> = {}): SessionEntry => ({
	kind: "live",
	host: {
		instanceId: "i1",
		sessionId: "s1",
		cwd: "/w",
		pullRequests: [],
		control,
		source: "dashboard",
		status: "idle",
		requests: [],
		agents: [],
		turnWaits: false,
		scheduledCheck: null,
		unread: null,
		lastTurn: TURN,
		...change,
	} as unknown as RosterHost,
});
const writable = (change: Partial<RosterHost> = {}) => live({ phase: "live", readOnly: false }, change);
const past = (change: Partial<PastSession> = {}): SessionEntry => ({
	kind: "past",
	session: { sessionId: "s2", cwd: "/w", source: "omp", pullRequests: [], interrupted: false, ended: null, ...change } as PastSession,
});
const ids = (entry: SessionEntry, change?: Partial<SessionActionContext>) => {
	const { opening, organizing, ending, more } = sessionActions(entry, context(change));
	const of = (group: SessionActions["more"]) => group.map(({ id }) => id);
	return { opening: of(opening), organizing: of(organizing), ending: of(ending), more: of(more) };
};
const run = (entry: SessionEntry, id: string, change?: Partial<SessionActionContext>) => {
	const action = paletteGroups(sessionActions(entry, context(change)))
		.flat()
		.find(action => action.id === id);
	if (action?.run.kind === "do") action.run.fn();
	return action;
};

describe("sessionActions", () => {
	test("a running conversation lists Open, then Rename, Pin, Mark as unread, then Archive and Delete, with the rarer actions under More", () => {
		expect(ids(writable())).toEqual({
			opening: ["open", "split"],
			organizing: ["rename", "pin", "mark-unread"],
			ending: ["archive", "delete"],
			more: ["copy-path", "copy-id"],
		});
	});

	test("the palette keeps Open first, for Enter, and Open in split second, for ⌘Enter, with More trailing", () => {
		expect(paletteGroups(sessionActions(past(), context({ rename: null, deleteSession: null }))).map(group => group.map(({ id }) => id))).toEqual([
			["open", "split"],
			["pin"],
			["archive"],
			["copy-path", "copy-id"],
		]);
	});

	test("every conversation offers Archive, which also ends the omp only when the dashboard controls it", () => {
		const archive = (entry: SessionEntry) => {
			const calls: string[] = [];
			run(entry, "archive", { changeArchived: change => calls.push(`${change.op} ${change.sessionIds.join()}`), end: instanceId => calls.push(`end ${instanceId}`) });
			return calls;
		};
		expect(archive(writable())).toEqual(["archive s1", "end i1"]);
		expect(archive(live({ phase: "live", readOnly: true }))).toEqual(["archive s1"]);
		expect(archive(past())).toEqual(["archive s2"]);
	});

	test("an archived conversation offers Unarchive, then Delete", () => {
		const calls: string[] = [];
		expect(ids(past(), { archived: true }).ending).toEqual(["unarchive", "delete"]);
		run(past(), "unarchive", { archived: true, changeArchived: change => calls.push(change.op) });
		expect(calls).toEqual(["unarchive"]);
	});

	test("Delete asks for a second click in the row and deletes the conversation it names", () => {
		const deleted: string[] = [];
		const action = run(past(), "delete", { deleteSession: sessionId => deleted.push(sessionId) });
		expect([action?.confirm, action?.tone, deleted]).toEqual([CONFIRM_DELETE, "destructive", ["s2"]]);
	});

	test("only omp's own conversations rename and delete, and a running one only where the dashboard controls it", () => {
		for (const source of ["claude-code", "codex"] as const) {
			const { organizing, ending } = ids(past({ source }));
			expect([organizing, ending]).toEqual([["pin"], ["archive"]]);
		}
		expect(ids(live({ phase: "live", readOnly: true }, { source: "terminal" }))).toMatchObject({ organizing: ["pin", "mark-unread"], ending: ["archive"] });
		expect(ids(writable({ source: "terminal" }))).toMatchObject({ organizing: ["pin", "mark-unread"], ending: ["archive", "delete"] });
	});

	test("Mark as unread makes the turn the session last ended unread again", () => {
		const marked: string[] = [];
		run(writable(), "mark-unread", { markUnread: instanceId => marked.push(instanceId) });
		expect(marked).toEqual(["i1"]);
	});

	test("a read row offers Mark as unread, and the unread turn the server sends back gives it the unread dot", () => {
		const entry = writable();
		if (entry.kind !== "live") throw new Error("a live entry");
		expect([rowStatusOf(entry.host), ids(entry).organizing]).toEqual(["read", ["rename", "pin", "mark-unread"]]);
		const marked = { ...entry.host, unread: entry.host.lastTurn };
		expect([rowStatusOf(marked), ids({ kind: "live", host: marked }).organizing]).toEqual(["unread", ["rename", "pin"]]);
	});

	test("Mark as unread shows only for a running session whose last turn you read, while no pane shows it", () => {
		const offers = (entry: SessionEntry, change?: Partial<SessionActionContext>) => ids(entry, change).organizing.includes("mark-unread");
		expect(offers(writable())).toBe(true);
		expect(offers(writable({ unread: TURN }))).toBe(false);
		expect(offers(writable({ lastTurn: null }))).toBe(false);
		expect(offers(writable({ status: "working" }))).toBe(false);
		expect(offers(writable(), { onScreen: true })).toBe(false);
		expect(offers(past())).toBe(false);
	});

	test("a conversation offers the same actions however its omp stopped, since a message wakes it", () => {
		for (const change of [{}, { interrupted: true }, { ended: "discard" as const }]) expect(ids(past(change)).opening).toEqual(["open", "split"]);
	});

	test("a session already in a pane offers no split", () => {
		expect(ids(past(), { onScreen: true }).opening).toEqual(["open"]);
	});

	test("Archive reads Archiving… and is disabled, and so is Delete, while the server ends that session", () => {
		const actions = sessionActions(writable(), context({ ending: true })).ending;
		expect(actions.map(({ title, disabled }) => [title, disabled])).toEqual([
			["Archiving…", true],
			["Delete", true],
		]);
	});

	test("each pull request gets its own link under More, before the workspace settings and the copies", () => {
		const entry = past({ pullRequests: [{ owner: "o", repo: "r", number: 4 } as LinkedPullRequest, { owner: "o", repo: "r", number: 5 } as LinkedPullRequest] });
		expect(sessionActions(entry, context({ workspaceSettings: noop })).more.slice(0, 3).map(({ title, run }) => [title, run])).toEqual([
			["Open r#4", { kind: "link", href: "https://github.com/o/r/pull/4", external: true }],
			["Open r#5", { kind: "link", href: "https://github.com/o/r/pull/5", external: true }],
			["Workspace settings", { kind: "do", fn: noop }],
		]);
	});

	test("a session whose workspace the sidebar cannot pick offers no workspace settings", () => {
		expect(ids(past()).more).not.toContain("settings");
	});
});
