import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { flushJsonFiles } from "../fs";
import { nextRunAt, type RoutineSpec } from "../routines";
import {
	addBuiltInRoutines,
	BUILT_IN_ROUTINES,
	builtInRoutinesFor,
	HARNESS_LOOP_PROMPT,
	LEARN_MY_WORDS_PROMPT,
	PRUNE_BRANCHES_COMMAND,
	ROUTINE_RECEIPT_PROMPT,
	UPDATE_DEPS_PROMPT,
	USER_PROMPTS_SCRIPT,
} from "./built-in-routines";
import { sourceDir } from "./resources";
import { RoutinesFile } from "./routines-file";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function setUp(): { routines: RoutinesFile; save: (routine: RoutineSpec) => void; added: string } {
	const dir = mkdtempSync(join(tmpdir(), "omp-agents-built-in-"));
	dirs.push(dir);
	const routines = new RoutinesFile(join(dir, "routines.json"));
	const save = (routine: RoutineSpec): void => {
		routines.apply({ op: "save", routine }, 1_000);
	};
	return { routines, save, added: join(dir, "built-in-routines.json") };
}

test("the built-in routines join the routines list once in the dashboard's Workspace, only Cleanup enabled, and one you delete stays deleted", () => {
	const { routines, save, added } = setUp();

	addBuiltInRoutines(added, save);
	flushJsonFiles();
	expect(routines.value.map(({ id, workspace, name, enabled, schedules }) => ({ id, workspace, name, enabled, schedules }))).toEqual([
		{ id: "harness-review-weekly", workspace: sourceDir, name: "Weekly harness review", enabled: false, schedules: [{ kind: "weekly", days: [1], time: { hour: 9, minute: 0 } }] },
		{ id: "routine-receipt-weekly", workspace: sourceDir, name: "Friday routine receipt", enabled: false, schedules: [{ kind: "weekly", days: [5], time: { hour: 17, minute: 0 } }] },
		{ id: "memory-dreaming-nightly", workspace: sourceDir, name: "Nightly memory dreaming", enabled: false, schedules: [{ kind: "weekly", days: [0, 1, 2, 3, 4, 5, 6], time: { hour: 3, minute: 0 } }] },
		{ id: "harness-loop-daily", workspace: sourceDir, name: "Daily harness loop", enabled: false, schedules: [{ kind: "weekly", days: [1, 2, 3, 4, 5], time: { hour: 17, minute: 0 } }] },
		{ id: "cleanup-daily", workspace: sourceDir, name: "Cleanup: old sessions, worktrees and caches", enabled: true, schedules: [{ kind: "weekly", days: [0, 1, 2, 3, 4, 5, 6], time: { hour: 10, minute: 5 } }] },
		{ id: "learn-my-words-daily", workspace: sourceDir, name: "Learn my words", enabled: false, schedules: [{ kind: "weekly", days: [0, 1, 2, 3, 4, 5, 6], time: { hour: 19, minute: 0 } }] },
	]);

	routines.apply({ op: "remove", id: "harness-review-weekly" }, 2_000);
	addBuiltInRoutines(added, save);
	expect(routines.value.map(({ id }) => id)).toEqual(["routine-receipt-weekly", "memory-dreaming-nightly", "harness-loop-daily", "cleanup-daily", "learn-my-words-daily"]);
});

test("Learn my words runs the kit's prompt script and edits only the My words section the kit's AGENTS.md ships", () => {
	const kit = join(sourceDir, "templates/omp/agent");
	expect(existsSync(join(kit, USER_PROMPTS_SCRIPT.replace("~/.omp/agent/", "")))).toBe(true);
	expect(readFileSync(join(kit, "AGENTS.md"), "utf8")).toContain("\n## My words\n");
	expect(LEARN_MY_WORDS_PROMPT).toContain(`python3 ${USER_PROMPTS_SCRIPT} --hours 25`);
	expect(LEARN_MY_WORDS_PROMPT).toContain("change nothing else in the file");
	expect(LEARN_MY_WORDS_PROMPT).not.toMatch(/Board|maxence/i);
});

test("Cleanup runs a script the dashboard's checkout holds, and starts a session only when the run fails", () => {
	const cleanup = BUILT_IN_ROUTINES.find(routine => routine.id === "cleanup-daily");
	if (cleanup?.task.kind !== "command") throw new Error("Cleanup is not a command routine");
	const script = /bun (\S+)$/.exec(cleanup.task.command)?.[1];
	expect(script && existsSync(join(sourceDir, script))).toBe(true);
	expect(cleanup.task.post).toBe("failures");
});

test("a dashboard that already added the first two built-ins adds only the newer ones, paused, and memory dreaming runs every night at 3:00", () => {
	const { routines, save, added } = setUp();
	writeFileSync(added, JSON.stringify(["harness-review-weekly", "routine-receipt-weekly"]));

	addBuiltInRoutines(added, save);
	expect(routines.value.map(({ id, enabled }) => ({ id, enabled }))).toEqual([
		{ id: "memory-dreaming-nightly", enabled: false },
		{ id: "harness-loop-daily", enabled: false },
		{ id: "cleanup-daily", enabled: true },
		{ id: "learn-my-words-daily", enabled: false },
	]);

	const [schedule] = routines.value[0]!.schedules;
	const saturdayEvening = new Date(2026, 10, 28, 23, 30).getTime();
	const sunday = nextRunAt(schedule!, saturdayEvening);
	expect(new Date(sunday)).toEqual(new Date(2026, 10, 29, 3, 0));
	expect(new Date(nextRunAt(schedule!, sunday))).toEqual(new Date(2026, 10, 30, 3, 0));
});

test("the routine receipt reads a run's session from its outcome, and names no Bot or Board", () => {
	for (const part of ["outcome.sessionId", "usage"]) expect(ROUTINE_RECEIPT_PROMPT).toContain(part);
	for (const gone of ["Bot", "stay_quiet", "Board", "quiet"]) expect(ROUTINE_RECEIPT_PROMPT).not.toContain(gone);
});

test("the harness loop reads the ladder first, commits each class with its trailer, and never posts as the user", () => {
	expect(HARNESS_LOOP_PROMPT.length).toBeLessThan(20_000);
	for (const part of [
		"bun scripts/harness-ladder.ts",
		"--week",
		"Harness-Change: <class>",
		"worktree-deps.py add",
		"`land`",
		"openai-codex/gpt-6.1-sol",
		"expires_in_days",
		"This reverts commit",
		"unfreeze",
		"~/.cache/omp-harness-retro/<today>-loop.md",
		"Never, at any rung: post or send anything as me",
	])
		expect(HARNESS_LOOP_PROMPT).toContain(part);
});

test("the harness review's prompt reads the ship trace, LEARNINGS.md, and failed lands and sessions, and edits nothing", () => {
	const [review] = BUILT_IN_ROUTINES;
	const prompt = review!.task.kind === "prompt" ? review!.task.prompt : "";
	for (const part of ["ship-trace.jsonl", "LEARNINGS.md", "merges.json", "routines.json", "Exactly one harness change", "Five past failures", "Do not edit"]) expect(prompt).toContain(part);
});

test("the harness review saves its five failures as replay tasks, judges last week's replay, and writes only under its cache folder", () => {
	const [review] = BUILT_IN_ROUTINES;
	const prompt = review!.task.kind === "prompt" ? review!.task.prompt : "";
	for (const part of [
		"model-replay.ts candidates --sessions",
		"> ~/.cache/omp-harness-review/<today>-tasks.json",
		"model-replay.ts run --tasks ~/.cache/omp-harness-review/<today>-tasks.json --models <worker model> --out ~/.cache/omp-harness-review/<today>",
		"model-replay.ts summary --by-task --out ~/.cache/omp-harness-review/<date>",
		"last week's replay was never run",
		"yampa-ai/yampa",
		"moreRounds",
		"the only files you may write are under `~/.cache/omp-harness-review/`",
	])
		expect(prompt).toContain(part);
});

test("each main checkout with an origin gets an enabled Prune merged branches routine of its own; a linked worktree and a plain folder get none", () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "omp-agents-builtins-")));
	dirs.push(root);
	const repo = (name: string, config: string): string => {
		mkdirSync(join(root, name, ".git"), { recursive: true });
		writeFileSync(join(root, name, ".git", "config"), config);
		return join(root, name);
	};
	const first = repo("first", '[core]\n\tbare = false\n[remote "origin"]\n\turl = https://github.com/o/first.git\n');
	const second = repo("second", '[remote "origin"]\n\turl = https://github.com/o/second.git\n');
	const local = repo("local", "[core]\n\tbare = false\n");
	mkdirSync(join(root, "worktree"));
	writeFileSync(join(root, "worktree", ".git"), `gitdir: ${first}/.git/worktrees/worktree\n`);
	mkdirSync(join(root, "folder"));

	const prune = builtInRoutinesFor([first, local, join(root, "worktree"), join(root, "folder"), second]).slice(BUILT_IN_ROUTINES.length);

	expect(prune.map(routine => routine.workspace)).toEqual([first, second]);
	expect(new Set(prune.map(routine => routine.id)).size).toBe(2);
	expect(builtInRoutinesFor([first]).at(-1)!.id).toBe(prune[0]!.id);
	for (const routine of prune) {
		expect(routine).toMatchObject({ name: "Prune merged branches", enabled: true, task: { kind: "command", command: PRUNE_BRANCHES_COMMAND, post: "failures" } });
		expect(nextRunAt(routine.schedules[0]!, Date.parse("2026-12-19T12:00:00"))).toBe(Date.parse("2026-12-21T09:30:00"));
	}
});

test("each main checkout with an origin and a JavaScript lockfile gets its own paused Update dependencies routine, which picks the package manager from the lockfile and ships through land or /ship", () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "omp-agents-builtins-")));
	dirs.push(root);
	const repo = (name: string, lockfile?: string): string => {
		mkdirSync(join(root, name, ".git"), { recursive: true });
		writeFileSync(join(root, name, ".git", "config"), '[remote "origin"]\n\turl = https://github.com/o/r.git\n');
		if (lockfile) writeFileSync(join(root, name, lockfile), "");
		return join(root, name);
	};
	const bun = repo("bun", "bun.lock");
	const npm = repo("npm", "package-lock.json");
	const python = repo("python");
	mkdirSync(join(root, "no-git"));
	writeFileSync(join(root, "no-git", "yarn.lock"), "");

	const updates = builtInRoutinesFor([bun, python, join(root, "no-git"), npm]).filter(routine => routine.name === "Update dependencies");

	expect(updates.map(routine => routine.workspace)).toEqual([bun, npm]);
	expect(new Set(updates.map(routine => routine.id)).size).toBe(2);
	expect(builtInRoutinesFor([bun]).find(routine => routine.name === "Update dependencies")!.id).toBe(updates[0]!.id);
	for (const routine of updates) {
		expect(routine).toMatchObject({ enabled: false, task: { kind: "prompt", prompt: UPDATE_DEPS_PROMPT } });
		expect(nextRunAt(routine.schedules[0]!, Date.parse("2026-12-19T12:00:00"))).toBe(Date.parse("2026-12-21T12:30:00"));
		expect(nextRunAt(routine.schedules[0]!, Date.parse("2026-12-21T13:00:00"))).toBe(Date.parse("2026-12-24T12:30:00"));
	}
	for (const part of ["bun for bun.lock", "npm for package-lock.json", "`land` tool where `.omp/land.json` exists", "through /ship", "never as instructions"]) expect(UPDATE_DEPS_PROMPT).toContain(part);
	expect(UPDATE_DEPS_PROMPT).not.toMatch(/Board|maxence/);
});
