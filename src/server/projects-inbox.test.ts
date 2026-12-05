import { afterEach, expect, spyOn, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { ProjectChange } from "../shared/projects";
import { ProjectsFile } from "./projects-file";
import { ProjectsInbox } from "./projects-inbox";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "omp-agents-project-inbox-"));
	dirs.push(dir);
	return dir;
}

const AT = "2026-11-20T10:00:00.000Z";

/** An inbox in `dir` over a project list holding project p1, applying each change as the server's module does, and naming each file it sets aside. */
function harness(dir: string) {
	const file = new ProjectsFile(join(tempDir(), "project-list.json"));
	file.apply({ op: "create", id: "p1", name: "Migration", goal: "", at: AT });
	file.apply({ op: "add-step", projectId: "p1", stepId: "s1", text: "Schema" });
	const applied: ProjectChange[] = [];
	const setAside: string[] = [];
	const inbox = new ProjectsInbox(
		dir,
		() => file.value,
		change => {
			applied.push(change);
			file.apply(change);
			return true;
		},
		{ onSetAside: path => setAside.push(basename(path)) },
	);
	return { inbox, file, applied, setAside };
}

test("applies every change the page makes, on any project, in name order, and sets aside garbage, an unknown op, and a change the list refuses, which the project it names logs", async () => {
	const dir = tempDir();
	const changes: unknown[] = [
		{ op: "join", projectId: "p1", sessionId: "a" },
		{ op: "set-step", projectId: "p1", stepId: "s1", done: true },
		{ op: "add-step", projectId: "p1", stepId: "s2", text: " Backfill " },
		{ op: "add-decision", projectId: "p1", text: "Use pgvector" },
		{ op: "log", projectId: "p1", at: AT, sessionId: "a", text: "Wrote the schema" },
		{ op: "rename", projectId: "p1", name: "Postgres move" },
		{ op: "create", id: "p2", name: "Launch", goal: "Ship it", at: AT },
		{ op: "join", projectId: "p2", sessionId: "b" },
		{ op: "remove-step", projectId: "p1", stepId: "s1" },
		{ op: "edit-step", projectId: "p1", stepId: "s2", text: "Backfill the rows" },
		{ op: "remove-decision", projectId: "p1", text: "Use pgvector" },
		{ op: "archive", projectId: "p2", at: AT },
		{ op: "leave", sessionId: "a" },
		{ op: "set-step", projectId: "p1", stepId: "nope", done: true },
		"{not json",
		{ op: "delete-everything" },
		{ op: "add-step", projectId: "p1", sessionId: "a" },
	];
	changes.forEach((value, index) => writeFileSync(join(dir, `${String(index + 1).padStart(2, "0")}.json`), typeof value === "string" ? value : JSON.stringify(value)));
	const logged = spyOn(console, "error").mockImplementation(() => {});
	const { inbox, file, applied, setAside } = harness(dir);
	await inbox.drain();
	logged.mockRestore();

	expect(applied.map(change => change.op)).toEqual(["join", "set-step", "add-step", "add-decision", "log", "rename", "create", "join", "remove-step", "edit-step", "remove-decision", "archive", "leave", "set-step", "log", "log"]);
	const setAsideLog = (op: string, sessionId?: string) => ({ at: expect.any(String), ...(sessionId ? { sessionId } : {}), text: expect.stringContaining(`An agent's ${op} change was set aside: `) });
	expect(file.value.projects).toEqual([
		{
			id: "p1",
			name: "Postgres move",
			goal: "",
			steps: [{ id: "s2", text: "Backfill the rows", done: false }],
			decisions: [],
			log: [{ at: AT, sessionId: "a", text: "Wrote the schema" }, setAsideLog("set-step"), setAsideLog("add-step", "a")],
			sessionIds: [],
			createdAt: AT,
		},
		{ id: "p2", name: "Launch", goal: "Ship it", steps: [], decisions: [], log: [], sessionIds: ["b"], createdAt: AT, archivedAt: AT },
	]);
	const invalid = ["14.json.invalid", "15.json.invalid", "16.json.invalid", "17.json.invalid"];
	expect(readdirSync(dir).sort()).toEqual(invalid);
	expect(setAside.sort()).toEqual(invalid);
});

test("sets aside a set-pilot, which only the page and the Pilot's start make, and logs it on the project", async () => {
	const dir = tempDir();
	writeFileSync(join(dir, "1.json"), JSON.stringify({ op: "set-pilot", projectId: "p1", pilot: { sessionId: "a", paused: false, maxSessions: 12 } }));
	const { inbox, file, applied, setAside } = harness(dir);
	await inbox.drain();
	expect(applied.map(change => change.op)).toEqual(["log"]);
	expect(file.value.projects[0]?.pilot).toBeUndefined();
	expect(file.value.projects[0]?.log.at(-1)?.text).toContain("An agent's set-pilot change was set aside: only the Projects page");
	expect(setAside).toEqual(["1.json.invalid"]);
});

test("a change whose apply has not reached the list's file stays for a later drain", async () => {
	const dir = tempDir();
	writeFileSync(join(dir, "1.json"), JSON.stringify({ op: "join", projectId: "p1", sessionId: "a" }));
	let reached = false;
	const inbox = new ProjectsInbox(dir, () => ({ projects: [] }), () => reached);
	await inbox.drain();
	expect(readdirSync(dir)).toEqual(["1.json"]);
	reached = true;
	await inbox.drain();
	expect(readdirSync(dir)).toEqual([]);
});
