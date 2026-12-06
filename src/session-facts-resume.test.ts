import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Conversations } from "./conversation-search";
import { FoldCheckpoints } from "./fold-checkpoints";
import type { CheckoutReads } from "./git";
import { type ListedSession, SessionFactsIndex } from "./session-facts";
import { parseArenaRecord, parseShipEntry } from "./session-facts-scan";

/** No checkout anywhere, for tests that need no git. */
const NO_GIT: CheckoutReads = { worktreeAt: async () => null, headHistory: async () => null, defaultBranchOf: async () => null };

const toolCall = (id: string, name: string, args: object) =>
	JSON.stringify({
		type: "message",
		message: { role: "assistant", content: [{ type: "toolCall", id, name, arguments: args }] },
	});
const bashCall = (id: string, command: string) => toolCall(id, "bash", { command });
const result = (toolCallId: string, text: string, details?: object) =>
	JSON.stringify({
		type: "message",
		message: { role: "toolResult", toolCallId, toolName: "bash", content: [{ type: "text", text }], details },
	});
const prCreated = (id: string, number: number) => [bashCall(id, "gh pr create --fill"), result(id, `https://github.com/o/r/pull/${number}`)];
const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const sessionDir = () => {
	const dir = mkdtempSync(join(tmpdir(), "omp-agents-prs-"));
	dirs.push(dir);
	return dir;
};

describe("parseShipEntry", () => {
	test("keeps a known stage with the work, issue, and PR it names", () => {
		expect(parseShipEntry({ stage: "live", work: "fix_ci", issue: "ENG-1", pr: 7 })).toEqual({ stage: "live", work: "fix_ci", issue: "ENG-1", pr: 7 });
		expect(parseShipEntry({ stage: "ticket" })).toEqual({ stage: "ticket" });
	});

	test("takes no returns from an entry, which only the scan records", () => {
		expect(parseShipEntry({ stage: "live", returns: [{ from: "live", to: "implement", count: 2, work: "fix_ci" }] })).toEqual({ stage: "live" });
	});

	test("drops a work, issue, or PR of the wrong kind but keeps the stage", () => {
		expect(parseShipEntry({ stage: "implement", work: "bogus", issue: 4, pr: 0 })).toEqual({ stage: "implement" });
		expect(parseShipEntry({ stage: "implement", pr: 1.5 })).toEqual({ stage: "implement" });
		expect(parseShipEntry({ stage: "implement", pr: -3 })).toEqual({ stage: "implement" });
	});

	test("is null without a known stage", () => {
		expect(parseShipEntry({ stage: "unknown" })).toBeNull();
		expect(parseShipEntry({ work: "rebase" })).toBeNull();
		expect(parseShipEntry("live")).toBeNull();
		expect(parseShipEntry(null)).toBeNull();
	});
});

describe("parseArenaRecord", () => {
	test("keeps a base among the runners and the grafts that name a runner and what it gave", () => {
		expect(parseArenaRecord({ task: "T", runners: ["A", "B"], judge: "J", base: "B", grafts: [{ from: "A", what: "Copy" }, { from: "A" }, "x"] })).toEqual({
			task: "T", runners: ["A", "B"], judge: "J", base: "B", grafts: [{ from: "A", what: "Copy" }],
		});
		expect(parseArenaRecord({ task: "T", runners: ["A", "B"], base: "Z" })?.base).toBeNull();
	});

	test("is null without a task or two named runners", () => {
		expect(parseArenaRecord({ task: "T", runners: ["A"] })).toBeNull();
		expect(parseArenaRecord({ task: "", runners: ["A", "B"] })).toBeNull();
		expect(parseArenaRecord({ task: "T", runners: ["A", 2] })).toBeNull();
		expect(parseArenaRecord({ task: "T", runners: ["A", "A"] })).toBeNull();
		expect(parseArenaRecord({ task: "T", runners: ["A", "B"], judge: "A" })?.judge).toBeNull();
		expect(parseArenaRecord(null)).toBeNull();
	});
});

describe("SessionFactsIndex resumed from saved checkpoints", () => {
	const said = (role: "user" | "assistant", text: string, at: number) =>
		JSON.stringify({ type: "message", id: `e${at}`, timestamp: new Date(at).toISOString(), message: { role, timestamp: at, content: [{ type: "text", text }] } });
	const wrote = (id: string, path: string) =>
		JSON.stringify({ type: "message", message: { role: "toolResult", toolCallId: id, toolName: "write", content: [{ type: "text", text: "ok" }], details: { resolvedPath: path } } });
	const shipAt = (stage: string) => JSON.stringify({ type: "custom", customType: "omp-ship.state", data: { stage } });
	const file = (lines: string[]) => `${lines.join("\n")}\n`;

	interface Started {
		index: SessionFactsIndex;
		conversations: Conversations;
	}

	/** A server that starts: a fresh index over `listed`, with the checkpoints in `db` when given, after its first refresh. */
	async function started(listed: ListedSession[], db: string | null): Promise<Started> {
		const conversations = new Conversations();
		const index = new SessionFactsIndex(async () => ({ owner: "o", repo: "r" }), NO_GIT, [conversations], async () => null, db === null ? null : new FoldCheckpoints(db, () => "v1"));
		await index.refresh(listed);
		return { index, conversations };
	}

	/** Everything the server shows of `listed`, from the index and the conversation search. */
	function shown({ index, conversations }: Started, listed: ListedSession[]) {
		return Promise.all(
			listed.map(async ({ path }) => ({
				facts: index.factsOf(path),
				headless: index.headless(path),
				dirs: index.fileDirsOf(path),
				changed: await index.changedPathsOf(path),
				found: conversations.search([{ id: path, path }], "login"),
			})),
		);
	}

	test("shows what a full read shows, after transcripts were appended, truncated, or replaced while no server ran, and with a corrupt saved file", async () => {
		const dir = sessionDir();
		const db = join(dir, "data", "fold-checkpoints.db");
		const appended = join(dir, "2026-10-01T00-00-00-000Z_a.jsonl");
		const truncated = join(dir, "2026-10-01T00-00-00-000Z_t.jsonl");
		const replaced = join(dir, "2026-10-01T00-00-00-000Z_r.jsonl");
		const child = join(dir, "2026-10-01T00-00-00-000Z_a", "Child.jsonl");
		writeFileSync(appended, file([said("user", "Fix the login redirect, PR #7", 1), toolCall("c", "bash", { command: "ls", cwd: "/w/app" }), shipAt("implement"), bashCall("create", "gh pr create --fill"), toolCall("w", "write", { path: "/w/app/a.ts" }), wrote("w", "/w/app/a.ts")]));
		writeFileSync(truncated, file([said("user", "login one", 1), ...prCreated("p", 3), said("assistant", "login two", 2)]));
		writeFileSync(replaced, file([said("user", "login first", 1), ...prCreated("q", 4)]));
		mkdirSync(join(dir, "2026-10-01T00-00-00-000Z_a"));
		writeFileSync(child, file(prCreated("k", 5)));
		const listed = [appended, truncated, replaced].map(path => ({ path, cwd: dir, modifiedAt: 1 }));

		const first = await started(listed, db);
		await first.index.saveCheckpoints();

		appendFileSync(appended, file([result("create", "https://github.com/o/r/pull/12"), said("assistant", "login fixed", 3), shipAt("draft_pr")]));
		appendFileSync(child, file(prCreated("k2", 6)));
		writeFileSync(truncated, file([said("user", "login one", 1)]));
		writeFileSync(replaced, file([said("user", "a different login prompt", 1), ...prCreated("q", 8), said("assistant", "and more", 2)]));

		const full = await shown(await started(listed, null), listed);
		const resumed = await started(listed, db);
		expect(await shown(resumed, listed)).toEqual(full);
		expect(full[0]!.facts.pullRequests.map(pr => pr.number)).toEqual([12, 5, 6]);
		expect(full[0]!.facts.ship).toEqual({ stage: "draft_pr", returns: [] });

		await resumed.index.saveCheckpoints();
		writeFileSync(db, "not a database ".repeat(500));
		for (const suffix of ["-wal", "-shm"]) rmSync(`${db}${suffix}`, { force: true });
		const warn = spyOn(console, "warn").mockImplementation(() => {});
		try {
			expect(await shown(await started(listed, db), listed)).toEqual(full);
		} finally {
			warn.mockRestore();
		}
	});
});
