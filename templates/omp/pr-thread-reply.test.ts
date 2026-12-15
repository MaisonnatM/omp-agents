import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(import.meta.dir, "agent", "scripts", "pr-thread-reply.py");
// Windows has no real `python3`, only a Microsoft Store placeholder, as heavy.test.ts's PYTHON says.
const PYTHON = process.platform === "win32" ? "python" : "python3";

function run(args: string[], stdin = ""): { code: number; payloads: { query: string; variables: Record<string, string> }[] } {
	const result = Bun.spawnSync([PYTHON, SCRIPT, ...args, "--dry-run"], { stdin: Buffer.from(stdin) });
	return { code: result.exitCode, payloads: result.stdout.toString().trim().split("\n").filter(Boolean).map(line => JSON.parse(line)) };
}

test("a body with shell metacharacters reaches GraphQL verbatim, then the thread is resolved", () => {
	const body = "Fixed in `a1b2` — $HOME's \"quotes\"\nsecond line";
	const { code, payloads } = run(["acme/app", "PRRT_1", "--resolve"], body);
	expect(code).toBe(0);
	expect(payloads[0]!.variables).toEqual({ thread: "PRRT_1", body });
	expect(payloads[1]!.query).toContain("resolveReviewThread");
});

test("a batch file replies to each thread", () => {
	const dir = mkdtempSync(join(tmpdir(), "omp-thread-reply-"));
	try {
		writeFileSync(join(dir, "r.json"), JSON.stringify({ PRRT_1: "one", PRRT_2: "two" }));
		const { code, payloads } = run(["acme/app", "--batch", join(dir, "r.json")]);
		expect(code).toBe(0);
		expect(payloads.map(p => p.variables)).toEqual([{ thread: "PRRT_1", body: "one" }, { thread: "PRRT_2", body: "two" }]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("an empty reply is refused", () => {
	expect(run(["acme/app", "PRRT_1", "--body", "  "]).code).not.toBe(0);
});
