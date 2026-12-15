import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as forget from "../omp/forget-sessions";
import type { SavedSession } from "../omp/sessions";
import { type DeleteSessionDeps, deleteSession } from "./delete-session";

const dirs: string[] = [];
afterEach(() => {
	mock.restore();
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A session directory holding conversation `s1`'s file, its artifacts, and a subagent transcript among them. */
function sessionDir(): { file: string; artifacts: string } {
	const dir = mkdtempSync(join(tmpdir(), "omp-agents-delete-"));
	dirs.push(dir);
	const file = join(dir, "2026_s1.jsonl");
	const artifacts = join(dir, "2026_s1");
	writeFileSync(file, `${JSON.stringify({ type: "session", id: "s1", cwd: "/work" })}\n`);
	mkdirSync(artifacts);
	writeFileSync(join(artifacts, "0-Explore.jsonl"), `${JSON.stringify({ type: "session", id: "sub1", cwd: "/work" })}\n`);
	writeFileSync(join(artifacts, "notes.md"), "notes");
	return { file, artifacts };
}

/** What a delete asked of the server, over a roster listing `listed` until a refresh lists the files left on disk. */
function server(listed: SavedSession[], running = false) {
	let roster = listed;
	const calls: string[] = [];
	spyOn(forget, "forgetSessions").mockImplementation(async (sessionIds, files) => void calls.push(`forget ${sessionIds.join()} ${files.length}`));
	const deps: DeleteSessionDeps = {
		savedOf: sessionId => roster.find(file => file.id === sessionId) ?? null,
		endLive: async sessionId => {
			calls.push(`end ${sessionId}`);
			return running;
		},
		lists: {
			apply: (name, change) => calls.push(`${name} ${JSON.stringify(change)}`) > 0,
			applyModule: (name, change) => calls.push(`${name} ${JSON.stringify(change)}`) > 0,
		},
		refresh: async () => {
			roster = roster.filter(file => existsSync(file.path));
		},
	};
	return { deps, calls, roster: () => roster.map(file => file.id) };
}

describe("deleteSession", () => {
	test("removes the conversation's file, artifacts, and subagents, drops it from every list, and leaves the roster", async () => {
		const { file, artifacts } = sessionDir();
		const { deps, calls, roster } = server([{ id: "s1", path: file, source: "omp" } as SavedSession]);
		await deleteSession(deps, "s1");
		expect([existsSync(file), existsSync(artifacts)]).toEqual([false, false]);
		expect(roster()).toEqual([]);
		expect(calls).toEqual([
			"end s1",
			"forget s1,sub1 2",
			'pins {"op":"unpin","sessionIds":["s1"]}',
			'archived {"op":"unarchive","sessionIds":["s1"]}',
			'projects {"op":"leave","sessionId":"s1"}',
		]);
	});

	test("also removes each earlier file the conversation continues", async () => {
		const { file } = sessionDir();
		const earlier = join(dirs[0] ?? "", "2025_s0.jsonl");
		writeFileSync(earlier, `${JSON.stringify({ type: "session", id: "s0", cwd: "/work" })}\n`);
		const { deps, roster } = server([{ id: "s1", path: file, source: "omp", continuationOf: "s0" } as SavedSession, { id: "s0", path: earlier, source: "omp" } as SavedSession]);
		await deleteSession(deps, "s1");
		expect([existsSync(file), existsSync(earlier), roster()]).toEqual([false, false, []]);
	});

	test("refuses Claude Code's and Codex's conversations and leaves their files", async () => {
		const { file } = sessionDir();
		const { deps, calls } = server([{ id: "s1", path: file, source: "codex" } as SavedSession]);
		await expect(deleteSession(deps, "s1")).rejects.toThrow("Only omp conversations can be deleted here.");
		expect([existsSync(file), calls]).toEqual([true, []]);
	});

	test("a conversation with no file left is refused, unless its omp was still running", async () => {
		await expect(deleteSession(server([]).deps, "s1")).rejects.toThrow("This conversation's file is gone.");
		const { deps, calls } = server([], true);
		await deleteSession(deps, "s1");
		expect(calls.slice(0, 2)).toEqual(["end s1", "forget  0"]);
	});
});
