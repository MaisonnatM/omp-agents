import { fromPartial } from "@total-typescript/shoehorn";
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { PastSession, RosterHost } from "../../../src/shared/sessions";
import { archiveAll, archivedConversations } from "../../use-archived-conversations";
import { ArchivedList } from "./archived-tab";

const host = (sessionId: string, lastActivityAt: number, control: RosterHost["control"]): RosterHost =>
	fromPartial<RosterHost>({ sessionId, instanceId: `i-${sessionId}`, sessionName: `Live ${sessionId}`, cwd: "/w", cwdDisplay: "~/w", workspace: null, status: "idle", startedAt: lastActivityAt, lastActivityAt, control, agents: [], scheduledCheck: null, pullRequests: [] });
const past = (sessionId: string, modifiedAt: number, source: PastSession["source"] = "omp"): PastSession =>
	fromPartial<PastSession>({ sessionId, title: `Past ${sessionId}`, cwd: "/w", cwdDisplay: "~/w", workspace: null, modifiedAt, source, pullRequests: [] });

const controlled = fromPartial<RosterHost["control"]>({ phase: "live", readOnly: false });
const watched = fromPartial<RosterHost["control"]>({ phase: "live", readOnly: true });

const sessions = {
	hosts: [host("live-mine", 40, controlled), host("live-terminal", 30, watched), host("live-archived", 50, controlled)],
	past: [past("old", 10), past("pinned", 20), past("gone", 60), past("claude", 5, "claude-code")],
};
const archived = new Set(["live-archived", "gone", "claude"]);

describe("archivedConversations", () => {
	const { archived: listed, unarchived } = archivedConversations(sessions, archived, new Set(["pinned"]));

	test("lists the archived conversations, live or not, last active first", () => {
		expect(listed.map(row => row.sessionId)).toEqual(["gone", "live-archived", "claude"]);
	});

	test("Archive all archives every listed conversation but the pinned and the archived, and ends only the omps the server controls", () => {
		expect(unarchived.map(row => row.sessionId)).toEqual(["live-mine", "live-terminal", "old"]);
		expect(archiveAll(unarchived)).toEqual({ change: { op: "archive", sessionIds: ["live-mine", "live-terminal", "old"] }, end: ["i-live-mine"] });
	});
});

test("the section lists each archived conversation with Open and Unarchive, and Delete only where it removes the files", () => {
	const actions = { open() {}, unarchive() {}, delete() {}, archiveAll() {}, deleteAll() {} };
	const html = renderToStaticMarkup(<ArchivedList conversations={archivedConversations(sessions, archived, new Set())} actions={actions} />);
	expect(html).toContain(">Past gone<");
	expect(html).toContain(">Live live-archived<");
	expect(html).toContain('aria-label="Unarchive Past claude"');
	expect(html).toContain('aria-label="Delete Past gone"');
	expect(html).toContain('aria-label="Delete Live live-archived"');
	expect(html).not.toContain('aria-label="Delete Past claude"');
	expect(html).toContain(">Archive all<");
	expect(html).toContain(">Delete all archived<");
	const empty = renderToStaticMarkup(<ArchivedList conversations={{ archived: [], unarchived: [] }} actions={actions} />);
	expect(empty).toContain("No archived conversations.");
});
