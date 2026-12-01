import { expect, test } from "bun:test";
import type { Project } from "../../../src/shared/projects";
import { inWorkspace, projectSearch } from "./filter";
import { decodeSeen, isUnread } from "./seen";

const project: Project = {
	id: "p1",
	name: "Migration",
	goal: "Move billing to Postgres",
	steps: [{ id: "s1", text: "Dump the tables", done: false }],
	decisions: ["Keep the old schema"],
	log: [{ at: "2026-11-20T10:00:00.000Z", text: "Copied invoices" }],
	sessionIds: [],
	createdAt: "2026-11-20T09:00:00.000Z",
};

test("a project shows in its own Workspace and for every Workspace; one with no Workspace shows in each", () => {
	const scoped = { ...project, workspace: "/code/app" };
	expect(inWorkspace(scoped, "/code/app")).toBe(true);
	expect(inWorkspace(scoped, null)).toBe(true);
	expect(inWorkspace(scoped, "/code/web")).toBe(false);
	expect(inWorkspace(project, "/code/web")).toBe(true);
});

test("a search matches every word across the name, goal, steps, decisions, and log", () => {
	expect(projectSearch("")(project)).toBe(true);
	expect(projectSearch("postgres tables")(project)).toBe(true);
	expect(projectSearch("schema invoices")(project)).toBe(true);
	expect(projectSearch("migration redis")(project)).toBe(false);
});

test("a project is unread while its newest log line is newer than the one its page last showed", () => {
	expect(isUnread(project, {})).toBe(true);
	expect(isUnread(project, { p1: "2026-11-20T10:00:00.000Z" })).toBe(false);
	expect(isUnread(project, { p1: "2026-11-20T09:30:00.000Z" })).toBe(true);
	expect(isUnread({ ...project, log: [] }, {})).toBe(false);
});

test("stored seen times drop anything but strings and survive a broken value", () => {
	expect(decodeSeen('{"p1":"2026-11-20T10:00:00.000Z","p2":3}')).toEqual({ p1: "2026-11-20T10:00:00.000Z" });
	expect(decodeSeen("not json")).toEqual({});
	expect(decodeSeen(null)).toEqual({});
});
