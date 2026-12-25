import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { comparisonBase } from "./agent/extensions/ship/base";
import { packageDir } from "../../src/omp/install";

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "ship-checkout-")));
process.env.XDG_CONFIG_HOME = scratch;
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

// Imported by path, not statically: a static import pulls the extension into `tsc`, where its `@oh-my-pi/pi-coding-agent` import does not resolve.
const extension: { default(pi: object): void } = await import(join(import.meta.dir, "agent/extensions/ship.ts"));
// The zod omp hands extensions as `pi.zod`, so the tool's schema is built as omp builds it.
const zod: unknown = await import(createRequire(join(packageDir, "package.json")).resolve("@oh-my-pi/omptype/zod"));

type Result = { content: { text: string }[]; isError?: boolean; details?: { state?: { stage: string } } };

function git(cwd: string, ...args: string[]) {
	const done = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd });
	if (done.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${done.stderr.toString()}`);
}

/** Commits `files` on the branch checked out in `dir`. */
function commit(dir: string, files: string[]) {
	for (const file of files) {
		mkdirSync(join(dir, file, ".."), { recursive: true });
		writeFileSync(join(dir, file), "x\n");
	}
	git(dir, "add", ".");
	git(dir, "commit", "-q", "-m", "change");
}

/** A repository whose branch `feat` left `main` and adds `files`, as a worktree a session never moved into. */
function checkout(name: string, files: string[]): string {
	const dir = join(scratch, name);
	mkdirSync(dir);
	git(dir, "init", "-q", "-b", "main");
	git(dir, "commit", "-q", "--allow-empty", "-m", "base");
	git(dir, "checkout", "-q", "-b", "feat");
	commit(dir, files);
	return dir;
}

/** An open PR as GitHub lists it. */
type Pr = { number: number; headRefName: string; baseRefName: string; isCrossRepository: boolean; headRefOid?: string };

/** What gh answers in `cwd` while `prs` are open, each at the commit last pushed unless it names one: `gh pr view` without a branch follows the one the current branch tracks, as gh does. */
function github(prs: Pr[], args: string[], cwd: string | undefined) {
	const read = (...command: string[]) => Bun.spawnSync(["git", ...command], { cwd }).stdout.toString().trim();
	const branch = read("branch", "--show-current");
	const tracked = read("config", `branch.${branch}.merge`).replace("refs/heads/", "") || branch;
	const listed = prs.map(pr => ({ headRefOid: read("rev-parse", "--verify", "--quiet", `refs/remotes/origin/${pr.headRefName}`), ...pr }));
	const selector = args[2]?.startsWith("--") ? tracked : args[2];
	const viewed = listed.find(pr => pr.headRefName === selector || String(pr.number) === selector);
	if (args[1] === "view" && viewed) return { code: 0, stdout: JSON.stringify(viewed), stderr: "" };
	if (args[1] === "list" && prs.length > 0) return { code: 0, stdout: JSON.stringify(args.includes("--head") ? listed.filter(pr => pr.headRefName === branch) : listed), stderr: "" };
	return { code: 1, stdout: "", stderr: "offline" };
}

/** Runs git for real, and gh as `github` answers while `prs` are open. */
const execWith = (prs: Pr[]) => async (command: string, args: string[], options?: { cwd?: string }) => {
	if (command !== "git") return github(prs, args, options?.cwd);
	const done = Bun.spawnSync(["git", ...args], { cwd: options?.cwd });
	return { code: done.exitCode, stdout: done.stdout.toString(), stderr: done.stderr.toString() };
};

/** A main session in `cwd`, which is no repository, whose last tool call is the passing bash check `input`; git runs for real and gh knows the open `prs`, or is offline without any. */
function session(cwd: string, input: Record<string, unknown>, prs: Pr[] = []) {
	let tool: { execute(id: string, params: unknown, signal: undefined, onUpdate: undefined, ctx: object): Promise<Result> } | undefined;
	const branch: object[] = [];
	extension.default({
		zod,
		on: () => undefined,
		registerTool: (registered: typeof tool) => {
			tool = registered;
		},
		appendEntry: (customType: string, data: unknown) => branch.push({ type: "custom", customType, data }),
		sendMessage: () => undefined,
		exec: execWith(prs),
	});
	const ctx = {
		cwd,
		hasUI: false,
		agent: { kind: "main" },
		isIdle: () => true,
		sessionManager: { getBranch: () => branch, getSessionId: () => "s", getUsageStatistics: () => ({ totalTokens: 0, cost: 0 }) },
	};
	const call = async (params: object) => {
		const result = await tool?.execute("call", params, undefined, undefined, ctx);
		if (!result) throw new Error("ship_stage is not registered");
		return { text: result.content.map(part => part.text).join(""), isError: result.isError ?? false, stage: result.details?.state?.stage };
	};
	return {
		call,
		/** Records draft_pr after `reply`, the session's earlier messages, such as its last reply and the tool calls since. */
		async draftPr(reply: object[] = []) {
			await call({ stage: "plan" });
			await call({ stage: "implement", contract: { goal: "Ship it.", files_to_change: ["src/a.ts", "web/**"], done_when: ["bun test passes"] } });
			branch.push(
				...reply,
				{ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: "check", arguments: input }] } },
				{ type: "message", message: { role: "toolResult", toolName: "bash", toolCallId: "check" } },
			);
			return call({ stage: "draft_pr", output: { implement: { files_changed: ["src/a.ts"], checks_run: [{ command: "bun test", result: "1 pass" }], logic_review: { verdicts: [] } } } });
		},
	};
}

describe("draft_pr's branch checks", () => {
	const home = join(scratch, "home");
	mkdirSync(home);

	test.each([
		["cd", (dir: string) => ({ command: `cd '${dir}' && bun test` })],
		["cwd", (dir: string) => ({ command: "bun test", cwd: dir })],
	])("read the worktree the check ran in through its bash %s, not the session's directory", async (how, input) => {
		const strayed = checkout(`stray-${how}`, ["src/a.ts", "docs/stray.md"]);
		const refused = await session(home, input(strayed)).draftPr();
		expect(refused.isError).toBe(true);
		expect(refused.text).toContain("`docs/stray.md`");

		const scoped = checkout(`scoped-${how}`, ["src/a.ts"]);
		const recorded = await session(home, input(scoped)).draftPr();
		expect(recorded.isError).toBe(false);
		expect(recorded.stage).toBe("draft_pr");
	});

	test("name the removed worktree the last passing check ran in", async () => {
		const gone = join(scratch, "gone");
		const refused = await session(home, { command: `cd '${gone}' && bun test` }).draftPr();
		expect(refused.isError).toBe(true);
		expect(refused.text).toContain(`ran in ${gone}, which no longer exists`);
	});

	test("name the directory they read when it has no default branch", async () => {
		const refused = await session(home, { command: "bun test" }).draftPr();
		expect(refused.isError).toBe(true);
		expect(refused.text).toContain(`${home}, where the last check ran, has no main or master branch`);
	});
});

describe("draft_pr on a branch stacked on another", () => {
	const home = join(scratch, "home-stacked");
	mkdirSync(home);
	const pr = (number: number, headRefName: string, baseRefName: string): Pr => ({ number, headRefName, baseRefName, isCrossRepository: false });
	const PARENT = pr(158, "parent", "main");

	/** Marks `commitish` as the tip of `branch` on GitHub, as the last fetch or push left it. */
	const push = (dir: string, branch: string, commitish = "HEAD") => git(dir, "update-ref", `refs/remotes/origin/${branch}`, commitish);

	/** A repository whose `feat` adds `files` on top of `parents`, each a pushed branch stacked on the one before it that adds `docs/<parent>.md`. */
	function stacked(name: string, files: string[], parents = ["parent"]): string {
		const dir = checkout(name, ["docs/first.md"]);
		push(dir, "main", "main");
		git(dir, "checkout", "-q", "main");
		git(dir, "branch", "-q", "-D", "feat");
		for (const parent of parents) {
			git(dir, "checkout", "-q", "-b", parent);
			commit(dir, [`docs/${parent}.md`]);
			push(dir, parent);
		}
		git(dir, "checkout", "-q", "-b", "feat");
		commit(dir, files);
		return dir;
	}
	const draftPr = (dir: string, prs: Pr[]) => session(home, { command: `cd '${dir}' && bun test` }, prs).draftPr();

	test("leaves out its parent's files before it has a PR of its own", async () => {
		const recorded = await draftPr(stacked("stacked", ["src/a.ts"]), [PARENT]);
		expect(recorded.text).not.toContain("is not recorded");
		expect(recorded.stage).toBe("draft_pr");
	});

	test("leaves out the files of every PR under it", async () => {
		const dir = stacked("stacked-twice", ["src/a.ts"], ["parent", "nearer"]);
		expect((await draftPr(dir, [PARENT, pr(159, "nearer", "parent")])).stage).toBe("draft_pr");
	});

	test("leaves out its parent's files when the parent gained commits since", async () => {
		const dir = stacked("stacked-moved", ["src/a.ts"]);
		git(dir, "checkout", "-q", "parent");
		commit(dir, ["docs/later.md"]);
		push(dir, "parent");
		git(dir, "checkout", "-q", "feat");
		expect((await draftPr(dir, [PARENT])).stage).toBe("draft_pr");
	});

	test("leaves out its parent's files when the parent was first pushed after it moved on", async () => {
		const dir = stacked("stacked-pushed-late", ["src/a.ts"]);
		git(dir, "update-ref", "-d", "refs/remotes/origin/parent");
		git(dir, "checkout", "-q", "parent");
		commit(dir, ["docs/later.md"]);
		push(dir, "parent");
		git(dir, "checkout", "-q", "feat");
		expect((await draftPr(dir, [PARENT])).stage).toBe("draft_pr");
	});

	test("leaves out its parent's files while it tracks the parent, where gh answers with the parent's PR", async () => {
		const dir = stacked("stacked-tracking", ["src/a.ts"]);
		git(dir, "config", "branch.feat.remote", "origin");
		git(dir, "config", "branch.feat.merge", "refs/heads/parent");
		expect((await draftPr(dir, [PARENT])).stage).toBe("draft_pr");
		expect((await draftPr(dir, [PARENT, pr(160, "feat", "parent")])).text).not.toContain("is not recorded");
	});

	test("leaves out its parent's files when the session shipped the parent before", async () => {
		const run = session(home, { command: `cd '${stacked("stacked-same-session", ["src/a.ts"])}' && bun test` }, [PARENT]);
		await run.call({ stage: "plan", pr: 158, repo: "acme/site" });
		expect((await run.draftPr()).stage).toBe("draft_pr");
		expect((await run.call({ stage: "draft_pr" })).text).not.toContain("is not recorded");
	});

	test("is compared with main when its parent's PR targets a branch no open PR reviews", async () => {
		const dir = stacked("stacked-unreviewed", ["src/a.ts"], ["integration", "parent"]);
		expect((await draftPr(dir, [pr(158, "parent", "integration")])).text).toContain("the branch changes `docs/integration.md`");
	});

	test("is compared with the base of the PR the run names, even one pushed under another name", async () => {
		const dir = stacked("stacked-renamed", ["src/a.ts"]);
		git(dir, "config", "branch.feat.remote", "origin");
		git(dir, "config", "branch.feat.merge", "refs/heads/parent");
		push(dir, "published");
		const at = (ref: string) => Bun.spawnSync(["git", "rev-parse", ref], { cwd: dir }).stdout.toString().slice(0, 12);
		const exec = execWith([PARENT, pr(160, "published", "main")]);
		expect(await comparisonBase(exec, dir, 160)).toBe(at("main"));
		expect(await comparisonBase(exec, dir, undefined)).toBe(at("parent"));
		expect(await comparisonBase(execWith([PARENT, pr(161, "feat", "main"), pr(162, "feat", "parent")]), dir, 162)).toBe(at("parent"));
	});

	test("leaves out its parent's files while another PR is stacked on it", async () => {
		const dir = stacked("stacked-between", ["src/a.ts"]);
		push(dir, "child");
		expect((await draftPr(dir, [PARENT, pr(161, "child", "feat")])).stage).toBe("draft_pr");
	});

	/** A stacked branch whose parent moved on GitHub to what `move` commits, unseen by the checkout until it fetches. */
	function movedOnGitHub(name: string, move: (dir: string) => void): { dir: string; prs: Pr[] } {
		const dir = stacked(name, ["src/a.ts"]);
		git(dir, "checkout", "-q", "parent");
		move(dir);
		const headRefOid = Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd: dir }).stdout.toString().trim();
		git(dir, "checkout", "-q", "feat");
		git(dir, "clone", "-q", "--bare", dir, `${dir}-origin`);
		git(dir, "remote", "add", "origin", `${dir}-origin`);
		return { dir, prs: [{ ...PARENT, headRefOid }] };
	}

	test("leaves out its parent's files when the parent gained commits the checkout has not fetched", async () => {
		const { dir, prs } = movedOnGitHub("stacked-unfetched", at => commit(at, ["docs/later.md"]));
		expect((await draftPr(dir, prs)).stage).toBe("draft_pr");
	});

	test("is compared with main when its parent's PR no longer holds the commits under it, fetched or not", async () => {
		const { dir, prs } = movedOnGitHub("stacked-rewritten", at => {
			git(at, "reset", "-q", "--hard", "main");
			commit(at, ["docs/other.md"]);
		});
		expect((await draftPr(dir, prs)).text).toContain("the branch changes `docs/parent.md` against");
		const unreachable = stacked("stacked-unreachable", ["src/a.ts"]);
		expect((await draftPr(unreachable, [{ ...PARENT, headRefOid: "0".repeat(40) }])).text).toContain("the branch changes `docs/parent.md` against");
	});

	test("counts no PR that left the branch itself and was pushed with commits of its own", async () => {
		const dir = checkout("sibling", ["docs/stray.md"]);
		push(dir, "main", "main");
		git(dir, "checkout", "-q", "-b", "next");
		commit(dir, ["docs/next.md"]);
		push(dir, "next");
		git(dir, "checkout", "-q", "feat");
		commit(dir, ["src/a.ts"]);
		expect((await draftPr(dir, [pr(6, "next", "main")])).text).toContain("the branch changes `docs/stray.md` against");
	});

	test("is still refused for its own file outside the contract, naming only that file", async () => {
		const refused = await draftPr(stacked("stacked-stray", ["src/a.ts", "docs/stray.md"]), [PARENT]);
		expect(refused.isError).toBe(true);
		expect(refused.text).toContain("the branch changes `docs/stray.md` against");
	});

	test("is compared with main when no open PR holds the commits under it", async () => {
		const refused = await draftPr(stacked("stacked-no-pr", ["src/a.ts"]), [pr(7, "unrelated", "main")]);
		expect(refused.isError).toBe(true);
		expect(refused.text).toContain("the branch changes `docs/parent.md` against");
	});

	test("counts neither its own pushed commits nor a PR that holds all of its commits as a parent", async () => {
		const own = checkout("own-pushed", ["docs/stray.md"]);
		push(own, "main", "main");
		push(own, "feat");
		commit(own, ["src/a.ts"]);
		for (const prs of [[pr(5, "feat", "main")], [pr(6, "next", "feat")]]) {
			const refused = await draftPr(own, prs);
			expect(refused.text).toContain("the branch changes `docs/stray.md` against");
		}
		push(own, "next");
		expect((await draftPr(own, [pr(6, "next", "main")])).text).toContain("the branch changes `docs/stray.md` against");
	});
});

describe("draft_pr's not-seen-on-screen check", () => {
	const home = join(scratch, "home-ui");
	mkdirSync(home);
	const step = (id: string, name: string, input: object) => [
		{ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id, name, arguments: input }] } },
		{ type: "message", message: { role: "toolResult", toolName: name, toolCallId: id } },
	];
	const uiEdit = step("edit", "edit", { input: "[web/settings.tsx#1A2B]\nPUT 3.=3:\n+<Row />" });
	const browsed = step("browse", "bash", { command: "bun scripts/browse.ts http://localhost:24816/settings" });

	test.each([
		["a UI change with no look on screen is refused", "refused", ["web/settings.tsx"], uiEdit, true],
		["a UI change looked at headless after its last edit is recorded", "browsed", ["web/settings.tsx"], [...uiEdit, ...browsed], false],
		["a UI change edited again after the look is refused", "edited", ["web/settings.tsx"], [...browsed, ...uiEdit], true],
		["a change with no UI file is recorded with no look", "no-ui", ["src/a.ts"], uiEdit, false],
	])("%s", async (_, name, files, earlier, refused) => {
		const dir = checkout(`ui-${name}`, files);
		mkdirSync(join(dir, ".omp"));
		writeFileSync(join(dir, ".omp/ui-paths"), "web/**/*.tsx\n");
		const result = await session(home, { command: `cd '${dir}' && bun test` }).draftPr(earlier);
		expect(result.isError).toBe(refused);
		if (refused) expect(result.text).toContain("bun scripts/browse.ts <url>");
		else expect(result.stage).toBe("draft_pr");
	});
});
