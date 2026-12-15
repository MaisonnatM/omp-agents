import { describe, expect, test } from "bun:test";
import type { LinkedPullRequest } from "../src/shared/github";
import type { ControlPhase, PastSession, RosterHost } from "../src/shared/sessions";
import { type SessionActionContext, type SessionEntry, sessionActions } from "./session-actions";

const noop = (): void => {};
const context = (change: Partial<SessionActionContext> = {}): SessionActionContext => ({
	onScreen: false,
	pinned: false,
	ending: false,
	open: noop,
	togglePin: noop,
	end: noop,
	workspaceSettings: null,
	...change,
});
const live = (control: ControlPhase): SessionEntry => ({
	kind: "live",
	host: { instanceId: "i1", sessionId: "s1", cwd: "/w", pullRequests: [], control } as unknown as RosterHost,
});
const past = (change: Partial<PastSession> = {}): SessionEntry => ({
	kind: "past",
	session: { sessionId: "s2", cwd: "/w", source: "omp", pullRequests: [], interrupted: false, ended: null, ...change } as PastSession,
});
const ids = (entry: SessionEntry, change?: Partial<SessionActionContext>) => sessionActions(entry, context(change)).map(group => group.map(({ id }) => id));

describe("sessionActions", () => {
	test("End is offered only for a live session the dashboard controls", () => {
		expect(ids(live({ phase: "live", readOnly: false })).at(-1)).toEqual(["end"]);
		expect(ids(live({ phase: "live", readOnly: true })).flat()).not.toContain("end");
		expect(ids(live({ phase: "reconnecting", reason: "lost" })).flat()).not.toContain("end");
		expect(ids(past()).flat()).not.toContain("end");
	});

	test("a conversation offers the same actions however its omp stopped, since a message wakes it", () => {
		for (const change of [{}, { interrupted: true }, { ended: "discard" as const }, { source: "codex" as const }]) expect(ids(past(change))[0]).toEqual(["open", "split", "pin"]);
		expect(ids(live({ phase: "live", readOnly: false }))[0]).toEqual(["open", "split", "pin"]);
	});

	test("a session already in a pane offers no split", () => {
		expect(ids(past(), { onScreen: true })[0]).toEqual(["open", "pin"]);
	});

	test("End reads Archiving… and is disabled while the server ends that session", () => {
		const action = sessionActions(live({ phase: "live", readOnly: false }), context({ ending: true })).flat().find(({ id }) => id === "end");
		expect([action?.title, action?.disabled]).toEqual(["Archiving…", true]);
	});

	test("each pull request gets its own link, before the workspace settings", () => {
		const entry = past({ pullRequests: [{ owner: "o", repo: "r", number: 4 } as LinkedPullRequest, { owner: "o", repo: "r", number: 5 } as LinkedPullRequest] });
		expect(sessionActions(entry, context({ workspaceSettings: noop }))[1].map(({ title, run }) => [title, run])).toEqual([
			["Open r#4", { kind: "link", href: "https://github.com/o/r/pull/4", external: true }],
			["Open r#5", { kind: "link", href: "https://github.com/o/r/pull/5", external: true }],
			["Workspace settings", { kind: "do", fn: noop }],
		]);
	});

	test("a session whose workspace the sidebar cannot pick offers no workspace settings", () => {
		expect(ids(past()).flat()).not.toContain("settings");
	});

	test("a session with no pull request and no workspace settings has no empty links group", () => {
		expect(ids(past())).toEqual([
			["open", "split", "pin"],
			["copy-path", "copy-id"],
		]);
	});
});
