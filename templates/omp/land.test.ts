import { afterAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bypass } from "./agent/extensions/land/gate";
import { describe as report, land } from "./agent/extensions/land/lander";
import { unseenClaim } from "./agent/extensions/ship/screen";

const dirs: string[] = [];
afterAll(() => {
	for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const git = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** A bare remote, a clone of it on `main`, and a linked worktree on `feature` with one commit. */
function repo(config: object | null) {
	const root = mkdtempSync(join(tmpdir(), "land-test-"));
	dirs.push(root);
	const remote = join(root, "remote.git");
	const clone = join(root, "clone");
	execFileSync("git", ["init", "-q", "--bare", "-b", "main", remote]);
	execFileSync("git", ["clone", "-q", remote, clone], { stdio: "ignore" });
	git(clone, "switch", "-q", "-c", "main");
	git(clone, "config", "user.name", "t");
	git(clone, "config", "user.email", "t@t");
	writeFileSync(join(clone, "a.txt"), "one\n");
	if (config) {
		mkdirSync(join(clone, ".omp"));
		writeFileSync(join(clone, ".omp/land.json"), JSON.stringify(config));
	}
	git(clone, "add", "-A");
	git(clone, "commit", "-qm", "base");
	git(clone, "push", "-q", "origin", "main");
	const feature = join(root, "feature");
	git(clone, "worktree", "add", "-q", "-b", "feature", feature);
	writeFileSync(join(feature, "b.txt"), "feature\n");
	git(feature, "add", "-A");
	git(feature, "commit", "-qm", "feature work");
	return { root, remote, clone, feature, tip: git(feature, "rev-parse", "HEAD") };
}

describe("land", () => {
	test("pushes a merge commit of the branch on the remote target, records the divergence, and fast-forwards the clean local target", async () => {
		const r = repo({ checks: ["test -f b.txt", ["true", "test -f a.txt"]] });
		const result = await land({ cwd: r.feature, divergence: "None" });
		expect(result).toMatchObject({ kind: "landed", checks: ["test -f b.txt", "true", "test -f a.txt"] });
		const remoteMain = git(r.remote, "rev-parse", "main");
		expect(result.kind === "landed" && result.sha).toBe(remoteMain);
		expect(git(r.remote, "rev-parse", "main^2")).toBe(r.tip);
		expect(git(r.remote, "log", "-1", "--format=%B", "main")).toBe("Land feature\n\nDivergence: None");
		expect(git(r.clone, "rev-parse", "main")).toBe(remoteMain);
		expect(git(r.clone, "worktree", "list").split("\n")).toHaveLength(2);
	});

	test("a check that fails twice keeps the target where it was and returns the check's output", async () => {
		const r = repo({ checks: ["echo broken-on-merge; exit 3"] });
		const before = git(r.remote, "rev-parse", "main");
		const result = await land({ cwd: r.feature, divergence: "None" });
		expect(result).toMatchObject({ kind: "failed", command: "echo broken-on-merge; exit 3", why: "it exited with code 3 twice", tail: "broken-on-merge" });
		expect(git(r.remote, "rev-parse", "main")).toBe(before);
	});

	test("a failed test named long before the output ends is still named in the report", async () => {
		const r = repo({ checks: ["printf '(fail) suite > breaks on merge\\n'; i=0; while [ $i -lt 2000 ]; do echo passing output line $i; i=$((i+1)); done; exit 1"] });
		const result = await land({ cwd: r.feature, divergence: "None" });
		expect(result).toMatchObject({ kind: "failed", failures: ["(fail) suite > breaks on merge"] });
		expect(result.kind === "failed" && result.tail).not.toContain("(fail)");
		expect(report(result)).toContain("Failing:\n- (fail) suite > breaks on merge");
	});

	test("a check that passes only when run again lands and is named flaky", async () => {
		const r = repo({ checks: ["[ -f ran ] || { touch ran; exit 1; }"] });
		const result = await land({ cwd: r.feature, divergence: "None" });
		expect(result).toMatchObject({ kind: "landed", flaky: ["[ -f ran ] || { touch ran; exit 1; }"] });
	});

	test("a check that falls silent is stopped and fails", async () => {
		const r = repo({ checks: ["sleep 30"] });
		const started = Date.now();
		const result = await land({ cwd: r.feature, divergence: "None", silenceMs: 200 });
		expect(result).toMatchObject({ kind: "failed", why: "it was stopped: no output for 0.2 s" });
		expect(Date.now() - started).toBeLessThan(10_000);
	});

	test("a check running past the repository's checkMinutes is stopped and fails", async () => {
		const r = repo({ checks: ["while true; do echo tick; sleep 0.05; done"], checkMinutes: 0.005 });
		const result = await land({ cwd: r.feature, divergence: "None" });
		expect(result).toMatchObject({ kind: "failed", why: "it was stopped: still running after 0.3 s" });
	});

	test("a conflict with the target names the conflicting files and pushes nothing", async () => {
		const r = repo({ checks: ["true"] });
		writeFileSync(join(r.clone, "b.txt"), "main\n");
		git(r.clone, "add", "-A");
		git(r.clone, "commit", "-qm", "main side");
		git(r.clone, "push", "-q", "origin", "main");
		const before = git(r.remote, "rev-parse", "main");
		expect(await land({ cwd: r.feature, divergence: "None" })).toEqual({ kind: "conflict", paths: ["b.txt"] });
		expect(git(r.remote, "rev-parse", "main")).toBe(before);
	});

	test("a target that moves during the checks lands again on the new tip", async () => {
		const root = mkdtempSync(join(tmpdir(), "land-race-"));
		dirs.push(root);
		const other = join(root, "other");
		const mark = join(root, "raced");
		const r = repo({ checks: ["true"] });
		const check = `[ -f ${mark} ] || { touch ${mark}; git clone -q ${r.remote} ${other} && git -C ${other} -c user.name=t -c user.email=t@t commit -q --allow-empty -m other && git -C ${other} push -q origin HEAD:main; }`;
		writeFileSync(join(r.feature, ".omp/land.json"), JSON.stringify({ checks: [check] }));
		git(r.feature, "commit", "-qam", "race check");
		const result = await land({ cwd: r.feature, divergence: "None" });
		expect(result.kind).toBe("landed");
		const otherTip = git(other, "rev-parse", "HEAD");
		expect(result.kind === "landed" && result.base).toBe(otherTip);
		expect(git(r.remote, "rev-parse", "main^1")).toBe(otherTip);
	});

	test("with queue on the target, landings started together run one after the other and neither starts again", async () => {
		const root = mkdtempSync(join(tmpdir(), "land-queue-"));
		dirs.push(root);
		const order = join(root, "order");
		const r = repo({ checks: [`echo start >> ${order}; sleep 0.5; echo end >> ${order}`], queue: true });
		const second = join(r.root, "second");
		git(r.clone, "worktree", "add", "-q", "-b", "second", second, "main");
		writeFileSync(join(second, "c.txt"), "second\n");
		git(second, "add", "-A");
		git(second, "commit", "-qm", "second work");
		const results = await Promise.all([land({ cwd: r.feature, divergence: "None" }), land({ cwd: second, divergence: "None" })]);
		expect(results.map(result => result.kind)).toEqual(["landed", "landed"]);
		expect(readFileSync(order, "utf8")).toBe("start\nend\nstart\nend\n");
		const shas = results.map(result => (result.kind === "landed" ? result.sha : ""));
		expect(results.map(result => (result.kind === "landed" ? result.base : "")).filter(base => shas.includes(base))).toHaveLength(1);
	});

	test("refuses a repository without a config and a checkout with uncommitted changes", async () => {
		const bare = repo(null);
		expect((await land({ cwd: bare.feature, divergence: "None" })).kind).toBe("refused");
		const r = repo({ checks: ["true"] });
		writeFileSync(join(r.feature, "a.txt"), "changed\n");
		expect(await land({ cwd: r.feature, divergence: "None" })).toMatchObject({ kind: "refused", reason: expect.stringContaining("uncommitted") });
	});

	test("nothing lands when the branch is already on the target", async () => {
		const r = repo({ checks: ["true"] });
		expect(await land({ cwd: r.clone, divergence: "None" })).toMatchObject({ kind: "nothing", target: "origin/main", branch: "main" });
	});

	describe("a branch whose last reply says its UI change was not seen on screen", () => {
		const reply = (text: string) => ({ type: "message", message: { role: "assistant", content: [{ type: "text", text }] } });
		const screenshot = [
			{ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: "s", name: "read", arguments: { path: "tmp/after.png" } }] } },
			{ type: "message", message: { role: "toolResult", toolCallId: "s", isError: false } },
		];
		const unseen = reply("**Not verified:** I didn't open the Settings page in a browser.");
		/** A repository whose feature branch also commits `.omp/ui-paths` matching `web/**` and, with `ui`, a file under `web/`. */
		function uiRepo(ui: boolean) {
			const r = repo({ checks: ["true"] });
			mkdirSync(join(r.feature, "web"));
			writeFileSync(join(r.feature, ".omp/ui-paths"), "web/**\n");
			if (ui) writeFileSync(join(r.feature, "web/settings.tsx"), "export {};\n");
			git(r.feature, "add", "-A");
			git(r.feature, "commit", "-qm", "ui");
			return r;
		}

		test("is refused when it changes a UI file, naming the file and the reply's line, and pushes nothing", async () => {
			const r = uiRepo(true);
			const before = git(r.remote, "rev-parse", "main");
			const result = await land({ cwd: r.feature, divergence: "None", unseen: unseenClaim([unseen]) });
			expect(report(result)).toContain("I didn't open the Settings page in a browser.");
			expect(result).toMatchObject({ kind: "refused", reason: expect.stringContaining("`web/settings.tsx`") });
			expect(git(r.remote, "rev-parse", "main")).toBe(before);
		});

		test("lands once a later screenshot looked at it", async () => {
			const r = uiRepo(true);
			expect(await land({ cwd: r.feature, divergence: "None", unseen: unseenClaim([unseen, ...screenshot]) })).toMatchObject({ kind: "landed" });
		});

		test("lands when it changes no UI file", async () => {
			const r = uiRepo(false);
			expect(await land({ cwd: r.feature, divergence: "None", unseen: unseenClaim([unseen]) })).toMatchObject({ kind: "landed" });
		});
	});
});

describe("land gate", () => {
	const r = repo({ checks: ["true"] });
	const plain = repo(null);
	const blocked = (line: string[], dir: string | null) => bypass(line, dir) !== undefined;

	test("blocks every way a bash command reaches the target", () => {
		expect(blocked(["git", "push", "origin", "main"], r.feature)).toBe(true);
		expect(blocked(["git", "push", "--no-verify", "origin", "feature:refs/heads/main"], r.feature)).toBe(true);
		expect(blocked(["git", "-C", r.feature, "push", "origin", "+HEAD:main"], "/")).toBe(true);
		expect(blocked(["git", "push"], r.clone)).toBe(true);
		expect(blocked(["git", "push", "origin", "HEAD"], r.clone)).toBe(true);
		expect(blocked(["git", "push", "--all"], r.feature)).toBe(true);
		expect(blocked(["git", "merge", "feature"], r.clone)).toBe(true);
		expect(blocked(["gh", "pr", "merge", "7", "--squash"], r.feature)).toBe(true);
		expect(blocked(["git", "push", "origin", "main"], null)).toBe(true);
	});

	test("lets branch pushes, catching up the target, and repositories without a config through", () => {
		expect(blocked(["git", "push", "-u", "origin", "feature"], r.feature)).toBe(false);
		expect(blocked(["git", "push"], r.feature)).toBe(false);
		expect(blocked(["git", "merge", "--ff-only", "origin/main"], r.clone)).toBe(false);
		expect(blocked(["git", "merge", "--abort"], r.clone)).toBe(false);
		expect(blocked(["git", "merge", "main"], r.feature)).toBe(false);
		expect(blocked(["git", "push", "origin", "main"], plain.clone)).toBe(false);
		expect(blocked(["gh", "pr", "merge", "7"], plain.clone)).toBe(false);
	});
});
