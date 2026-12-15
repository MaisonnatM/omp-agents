import { afterEach, describe, expect, mock, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DashboardSession } from "./dashboard-session";
import { FakeClient, fakeOmp, LAUNCH } from "./dashboard-session-fakes";

afterEach(() => {
	mock.restore();
});

describe("DashboardSession.fork", () => {
	test("a fork of a session another omp still runs opens only the fork's own new file, so one fork is one new session", async () => {
		const dir = mkdtempSync(join(tmpdir(), "omp-agents-fork-"));
		try {
			const source = join(dir, "source.jsonl");
			const at = "2026-12-15T09:35:29.953Z";
			const entries = [
				{ type: "session", version: 3, id: "source-1", timestamp: at, cwd: dir, title: "Weekly check", titleSource: "user" },
				{ type: "message", id: "u1", parentId: null, timestamp: at, message: { role: "user", content: "run the weekly check", timestamp: 1 } },
				{ type: "message", id: "a1", parentId: "u1", timestamp: at, message: { role: "assistant", content: [{ type: "text", text: "done" }], stopReason: "stop", timestamp: 2 } },
				{ type: "message", id: "u2", parentId: "a1", timestamp: at, message: { role: "user", content: [{ type: "text", text: "add more examples" }], timestamp: 3 } },
			];
			writeFileSync(source, entries.map(entry => `${JSON.stringify(entry)}\n`).join(""));
			const client = new FakeClient();
			fakeOmp(client);
			const opened: string[] = [];
			client.switchSession = async ({ sessionPath }) => {
				opened.push(sessionPath);
				return { cancelled: false };
			};
			client.branch = async entryId => {
				opened.push(`branch ${entryId}`);
				return { text: "", cancelled: false };
			};

			const { prompt } = await DashboardSession.fork("inst-1", source, "u2", LAUNCH, () => {});

			const created = readdirSync(dir).filter(name => name !== "source.jsonl");
			expect(created).toHaveLength(1);
			expect(opened).toEqual([join(dir, created[0]!)]);
			expect(prompt).toBe("add more examples");
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
