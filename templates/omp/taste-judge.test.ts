import { afterAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { judgeRefusal } from "./agent/extensions/taste-judge/references";
import { type Box, nearMisses } from "./agent/scripts/near-misses";

// Imported by path, so the typecheck, which leaves omp's extension types out, stays off the extension's own file.
const { default: tasteJudge } = await import(join(import.meta.dir, "agent/extensions/taste-judge.ts"));

const NOTE = "Reference: https://linear.app /tmp/x/linear.png\nBorrow: the split\nAdapt: our type";
const spawn = (task: string, agent = "taste-judge") => ({ context: "", tasks: [{ agent, task }] });
const read = (path: string, ok = true) => ({ name: "read", input: { path }, ok });

describe("the reference the taste judge needs", () => {
	test("lets a judge through once the named image was read", () => {
		expect(judgeRefusal(spawn(NOTE), [read("/tmp/x/linear.png")])).toBeUndefined();
		expect(judgeRefusal({ context: NOTE, tasks: [{ agent: "taste-judge", task: "Judge it" }] }, [read("/tmp/x/linear.png")])).toBeUndefined();
	});

	test("lets a judge through after a design library answered", () => {
		expect(judgeRefusal(spawn(NOTE.replace("/tmp/x/linear.png", "")), [{ name: "mcp__mobbin_search_screens", input: {}, ok: true }])).toBeUndefined();
	});

	test("refuses a reference nobody opened, or whose read failed", () => {
		expect(judgeRefusal(spawn(NOTE), [read("/tmp/x/mine.png")])).toContain("looked at");
		expect(judgeRefusal(spawn(NOTE), [read("/tmp/x/linear.png", false)])).toContain("looked at");
	});

	test("names each missing or empty line", () => {
		expect(judgeRefusal(spawn("Reference: /tmp/x/linear.png\nBorrow:"), [read("/tmp/x/linear.png")])).toContain("a `Borrow:` line and a `Adapt:` line");
	});

	test("leaves every other agent alone", () => {
		expect(judgeRefusal(spawn("Fix the header", "design-critic"), [])).toBeUndefined();
		expect(judgeRefusal({}, [])).toBeUndefined();
	});

	test("counts a read an eval cell made, which the session branch lacks", () => {
		const handlers: Record<string, (event: object, ctx: object) => { block?: boolean } | undefined> = {};
		tasteJudge({ on: (name: string, handler: (typeof handlers)[string]) => { handlers[name] = handler; } });
		const ctx = { sessionManager: { getBranch: () => [] } };
		const call = { toolName: "task", input: spawn(NOTE) };
		expect(handlers.tool_call!(call, ctx)?.block).toBe(true);
		handlers.tool_result!({ toolName: "read", input: { path: "/tmp/x/linear.png" }, isError: false }, ctx);
		expect(handlers.tool_call!(call, ctx)).toBeUndefined();
	});
});

describe("near misses", () => {
	const box = (name: string, left: number, top: number, width: number, height: number): Box => ({ name, left, top, right: left + width, bottom: top + height });

	test("reports a stacked edge and a row that miss by a few pixels", () => {
		expect(nearMisses([box("title", 20, 0, 200, 20), box("text", 24, 30, 300, 20)])).toEqual(["text sits 4px right of title"]);
		expect(nearMisses([box("icon", 0, 0, 16, 16), box("label", 24, 3, 80, 16)])).toEqual(["label sits 3px below icon"]);
	});

	test("says nothing of shared edges, shared centers, or a clear indent", () => {
		expect(nearMisses([box("title", 20, 0, 200, 20), box("text", 20, 30, 300, 20)])).toEqual([]);
		expect(nearMisses([box("icon", 0, 2, 16, 16), box("label", 24, 0, 80, 20)])).toEqual([]);
		expect(nearMisses([box("title", 20, 0, 200, 20), box("text", 44, 30, 300, 20)])).toEqual([]);
	});
});

describe("design-guide", () => {
	const dir = mkdtempSync(join(tmpdir(), "design-guide-"));
	afterAll(() => rmSync(dir, { recursive: true, force: true }));
	const run = (cwd: string, ...args: string[]) => Bun.spawnSync([process.execPath, join(import.meta.dir, "agent/scripts/design-guide.ts"), ...args], { cwd, stdout: "pipe", stderr: "pipe" });

	test("a worktree reads and extends the main checkout's untracked guide", () => {
		const [main, linked] = [join(dir, "main"), join(dir, "linked")];
		mkdirSync(main);
		const git = (...args: string[]) => execFileSync("git", ["-C", main, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { stdio: "ignore" });
		git("init", "-q");
		git("commit", "-q", "--allow-empty", "-m", "base");
		git("worktree", "add", "-q", "--detach", linked);
		expect(run(linked, "show").exitCode).toBe(1);

		mkdirSync(join(main, ".omp/design"), { recursive: true });
		writeFileSync(join(main, ".omp/design/guide.md"), "# Look\nQuiet.\n");
		writeFileSync(join(dir, "shot.png"), "png");
		const add = (quote: string) => run(linked, "add", "--verdict", "rejected", "--image", join(dir, "shot.png"), "--surface", "Home hero", "--quote", quote, "--lesson", "Show the product");
		expect(add("cheap").exitCode).toBe(0);
		expect(add("still cheap").exitCode).toBe(0);

		const shown = run(linked, "show").stdout.toString();
		expect(shown).toContain("Quiet.");
		expect(shown).toContain('He said: "cheap"');
		expect(shown).toContain(".omp/design/examples/rejected-home-hero-shot-2.png)");
	});

	test("keeps each source once, whatever the form of its address, and marks a guess", () => {
		const project = join(dir, "sources");
		mkdirSync(join(project, ".omp/design"), { recursive: true });
		execFileSync("git", ["init", "-q", project]);
		writeFileSync(join(project, ".omp/design/guide.md"), "# Look\nQuiet.\n");
		const source = (url: string, ...rest: string[]) => run(project, "source", "--url", url, "--name", "Linear", "--likes", "the hero", ...rest);
		expect(source("https://linear.app/", "--guess").exitCode).toBe(0);
		expect(source("http://www.linear.app?ref=x").stdout.toString()).toContain("Already there");
		expect(source("https://linear.app/customers").exitCode).toBe(0);
		expect(source("https://figma.com/design/a?node-id=1").stdout.toString()).not.toContain("Already there");
		expect(source("https://figma.com/design/a/?utm_source=x&node-id=2").stdout.toString()).not.toContain("Already there");
		expect(source("https://figma.com/design/a?node-id=2").stdout.toString()).toContain("Already there");

		const shown = run(project, "show").stdout.toString();
		expect(shown.match(/^- Linear .*$/gm)).toEqual(["- Linear <https://linear.app/>: the hero (guess)", "- Linear <https://linear.app/customers>: the hero",
			"- Linear <https://figma.com/design/a?node-id=1>: the hero", "- Linear <https://figma.com/design/a/?utm_source=x&node-id=2>: the hero"]);
	});
});
