import { expect, test } from "bun:test";
import { CommandError } from "./agent/extensions/github/command";
import { type Exec, GhRunner } from "./agent/extensions/github/runner";

/** A fake gh that sleeps far past the timeout and the test's own limit, so waiting on it fails the test, and an exec that kills it on abort the way pi.exec does, or never reports when `hang` is set. */
function sleepingGh(hang: boolean): Exec {
	return async (_command, _args, { signal }) => {
		const child = Bun.spawn(["sleep", "600"], { stdout: "pipe", stderr: "pipe" });
		signal.addEventListener("abort", () => child.kill("SIGKILL"), { once: true });
		await child.exited;
		if (hang) await new Promise(() => {});
		return { code: -1, stdout: "", stderr: "", killed: true };
	};
}

test("a session folder that is gone is named, while a missing gh keeps its own error", async () => {
	const missing = async (): Promise<never> => {
		throw new Error("ENOENT: no such file or directory, posix_spawn 'gh'");
	};
	const failure = (cwd: string) => new GhRunner(missing).text(["pr", "view", "12"], cwd).catch(e => e.message);
	expect(await failure("/gone/worktree")).toContain("folder /gone/worktree no longer exists");
	expect(await failure("/")).toBe("ENOENT: no such file or directory, posix_spawn 'gh'");
});

for (const hang of [false, true]) {
	test(`a gh that outlives the timeout fails promptly with a timed-out message${hang ? " even when exec never reports" : ""}`, async () => {
		const error = await new GhRunner(sleepingGh(hang), 500).text(["pr", "view", "12", "--json", "body"], "/").catch(e => e);
		expect(error).toBeInstanceOf(CommandError);
		expect(error.message).toBe("gh pr view timed out after 1s");
	});
}
