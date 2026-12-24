import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fingerprintDir, verificationRefusal } from "./agent/extensions/ship/checks";
import { ProofTracker } from "./agent/extensions/ship/proof";
import { toolRuns } from "./agent/extensions/ship/runs";

/** The directory `cd /b` moves into: Git Bash reads `/b` as drive B. */
const B = process.platform === "win32" ? "B:\\" : "/b";

function checkout() {
	const dir = mkdtempSync(join(tmpdir(), "ship-background-test-"));
	execFileSync("git", ["init", "-q", dir]);
	writeFileSync(join(dir, "a.ts"), "export const a = 1;\n");
	return { dir, [Symbol.dispose]: () => rmSync(dir, { recursive: true, force: true }) };
}

test("a heavy.py setting, a silent npm run, a list of paths in braces, and a quoted glob keep the fingerprint, and forms that could leave the checkout do not", () => {
	for (const command of ["cd /b && OMP_HEAVY_PRIORITY=foreground npm run typecheck", "cd /b && export OMP_HEAVY_QOS=default OMP_HEAVY_PRIORITY=foreground && npm run --silent lint", 'cd /b && npx eslint src/{a.ts,b.ts} "tmp/**"']) {
		expect(fingerprintDir({ command }, [], "/a"), command).toBe(B);
	}
	for (const command of [
		"export OMP_HEAVY_PRIORITY=$X && bun test",
		"export OMP_HEAVY_PRIORITY=x NODE_ENV=y && bun test",
		"npx eslint tmp/**",
		"npx eslint 'x '*.ts' y'",
		"npx eslint '../*'",
		"npx eslint '.*/a.ts'",
		"npx eslint src/{a,../../b}",
		"npx eslint {a,/etc/b}",
		"npx eslint '.'{a,./b}",
		"npx eslint {a,{b,c}}",
		"python3 heavy.py 'npx eslint *.ts'",
		"npm run -s fix",
	]) {
		expect(fingerprintDir({ command }, [], "/a"), command).toBeUndefined();
	}
});

test("a check omp moved to the background counts once its job completes, from its place before that end", () => {
	const call = (id: string, name: string, args: object, details?: object) => [
		{ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id, name, arguments: args }] } },
		{ type: "message", message: { role: "toolResult", toolCallId: id, toolName: name, isError: false, details } },
	];
	const check = call("c", "bash", { command: "bun test" }, { async: { state: "running", jobId: "j", type: "bash" } });
	const ended = (state: string) => ({ type: "custom", customType: "job_result", data: { toolCallId: "c", toolName: "bash", result: { details: { async: { state } } } } });
	const gate = (...entries: Parameters<typeof toolRuns>[0][number][]) => verificationRefusal("draft_pr", toolRuns(entries), []);
	expect(gate(...check, ended("completed"))).toBeUndefined();
	expect(gate(...check)).toBeDefined();
	for (const state of ["failed", "cancelled"]) expect(gate(...check, ended(state)), state).toBeDefined();
	expect(gate(...check, ...call("e", "edit", { path: "a.ts" }), ended("completed"))).toContain("since the last `edit` call");
});

test("a background check's proof waits for its job to complete with no other call beside it", async () => {
	using repo = checkout();
	const ended = (state: string) => () => [{ type: "custom", customType: "job_result", data: { toolCallId: "c", result: { details: { async: { state } } } } }];
	const started = async () => {
		const tracker = new ProofTracker();
		await tracker.called("c", "bun test", repo.dir);
		await tracker.answered({ toolCallId: "c", toolName: "bash", input: { command: "bun test" }, details: { async: { state: "running" } } });
		return tracker;
	};
	const alone = await started();
	await alone.settle(() => []);
	expect(alone.proofs.has("c")).toBe(false);
	await alone.settle(ended("completed"));
	expect(alone.proofs.get("c")?.checkout).toBe(repo.dir);
	const failed = await started();
	await failed.settle(ended("failed"));
	expect(failed.proofs.has("c")).toBe(false);
	const overlapped = await started();
	await overlapped.called("x");
	await overlapped.settle(ended("completed"));
	expect(overlapped.proofs.has("c")).toBe(false);
	const beside = new ProofTracker();
	const moved = { async: { state: "running" } };
	await beside.called("r");
	await beside.answered({ toolCallId: "r", toolName: "bash", input: { command: "./refresh.sh" }, details: moved });
	await beside.settle(() => []);
	await beside.called("c", "bun test", repo.dir);
	await beside.answered({ toolCallId: "c", toolName: "bash", input: { command: "bun test" }, details: moved });
	await beside.settle(ended("completed"));
	expect(beside.proofs.has("c")).toBe(false);
});
