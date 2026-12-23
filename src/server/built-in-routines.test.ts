import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { flushJsonFiles } from "../fs";
import { configDir, routinesFile } from "../paths";
import { nextRunAt, type RoutineSpec } from "../routines";
import {
	addBuiltInRoutines,
	BUILT_IN_ROUTINES,
	type BuiltInRoutineStore,
	builtInRoutinesFor,
	HARNESS_LOOP_PROMPT,
	LEARN_MY_WORDS_PROMPT,
	MEMORY_DREAMING_PROMPT,
	PRUNE_BRANCHES_COMMAND,
	promptHash,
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

function setUp(): { routines: RoutinesFile; store: BuiltInRoutineStore; added: string } {
	const dir = mkdtempSync(join(tmpdir(), "omp-agents-built-in-"));
	dirs.push(dir);
	const routines = new RoutinesFile(join(dir, "routines.json"));
	const store: BuiltInRoutineStore = {
		routine: id => routines.value.find(routine => routine.id === id),
		save: routine => {
			routines.apply({ op: "save", routine }, 2_000);
		},
		remove: id => {
			routines.apply({ op: "remove", id }, 2_000);
		},
	};
	return { routines, store, added: join(dir, "built-in-routines.json") };
}

const loop = BUILT_IN_ROUTINES.find(({ id }) => id === "harness-loop-daily")!;

/** A routine as an earlier dashboard saved it: switched on, holding `prompt`. */
function earlier(id: string, prompt: string): RoutineSpec {
	return { ...loop, id, task: { kind: "prompt", prompt }, enabled: true };
}

function addedIds(added: string): unknown {
	flushJsonFiles();
	return JSON.parse(readFileSync(added, "utf8"));
}

test("the built-in routines join the routines list once in the dashboard's Workspace, only Cleanup enabled, and one you delete stays deleted", () => {
	const { routines, store, added } = setUp();

	addBuiltInRoutines(added, store);
	flushJsonFiles();
	expect(routines.value.map(({ id, workspace, name, enabled, schedules }) => ({ id, workspace, name, enabled, schedules }))).toEqual([
		{ id: "routine-receipt-weekly", workspace: sourceDir, name: "Friday routine receipt", enabled: false, schedules: [{ kind: "weekly", days: [5], time: { hour: 17, minute: 0 } }] },
		{ id: "memory-dreaming-nightly", workspace: sourceDir, name: "Nightly memory dreaming", enabled: false, schedules: [{ kind: "weekly", days: [0, 1, 2, 3, 4, 5, 6], time: { hour: 3, minute: 0 } }] },
		{ id: "harness-loop-daily", workspace: sourceDir, name: "Daily harness loop", enabled: false, schedules: [{ kind: "weekly", days: [1, 2, 3, 4, 5], time: { hour: 17, minute: 0 } }] },
		{ id: "cleanup-daily", workspace: sourceDir, name: "Cleanup: old sessions, worktrees and caches", enabled: true, schedules: [{ kind: "weekly", days: [0, 1, 2, 3, 4, 5, 6], time: { hour: 10, minute: 5 } }] },
		{ id: "learn-my-words-daily", workspace: sourceDir, name: "Learn my words", enabled: false, schedules: [{ kind: "weekly", days: [0, 1, 2, 3, 4, 5, 6], time: { hour: 19, minute: 0 } }] },
	]);

	routines.apply({ op: "remove", id: "routine-receipt-weekly" }, 2_000);
	addBuiltInRoutines(added, store);
	expect(routines.value.map(({ id }) => id)).toEqual(["memory-dreaming-nightly", "harness-loop-daily", "cleanup-daily", "learn-my-words-daily"]);
});

test("Learn my words runs the kit's prompt script, edits only the My words section the kit's AGENTS.md ships, and keeps a repository's words in its memory", () => {
	const kit = join(sourceDir, "templates/omp/agent");
	expect(existsSync(join(kit, USER_PROMPTS_SCRIPT.replace("~/.omp/agent/", "")))).toBe(true);
	expect(readFileSync(join(kit, "AGENTS.md"), "utf8")).toContain("\n## My words\n");
	expect(LEARN_MY_WORDS_PROMPT).toContain(`python3 ${USER_PROMPTS_SCRIPT} --hours 25`);
	expect(LEARN_MY_WORDS_PROMPT).toContain("change nothing else in the file");
	expect(LEARN_MY_WORDS_PROMPT).toContain("call `project_memory` with `repo` set to its main checkout");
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
	const { routines, store, added } = setUp();
	writeFileSync(added, JSON.stringify(["harness-review-weekly", "routine-receipt-weekly"]));

	addBuiltInRoutines(added, store);
	expect(routines.value.map(({ id, enabled }) => ({ id, enabled }))).toEqual([
		{ id: "memory-dreaming-nightly", enabled: false },
		{ id: "harness-loop-daily", enabled: false },
		{ id: "cleanup-daily", enabled: true },
		{ id: "learn-my-words-daily", enabled: false },
	]);
	expect(addedIds(added)).toEqual(["routine-receipt-weekly", "memory-dreaming-nightly", "harness-loop-daily", "cleanup-daily", "learn-my-words-daily"]);

	const [schedule] = routines.value[0]!.schedules;
	const saturdayEvening = new Date(2026, 10, 28, 23, 30).getTime();
	const sunday = nextRunAt(schedule!, saturdayEvening);
	expect(new Date(sunday)).toEqual(new Date(2026, 10, 29, 3, 0));
	expect(new Date(nextRunAt(schedule!, sunday))).toEqual(new Date(2026, 10, 30, 3, 0));
});

test("the weekly harness review and retro leave, and the Daily harness loop keeps its switch and history and takes the merged prompt", () => {
	const { routines, store, added } = setUp();
	writeFileSync(added, JSON.stringify(["harness-review-weekly", "routine-receipt-weekly", "memory-dreaming-nightly", "harness-retro-weekly", "harness-loop-daily", "cleanup-daily", "learn-my-words-daily"]));
	for (const routine of [earlier("harness-review-weekly", "review"), earlier("harness-retro-weekly", "retro"), earlier("harness-loop-daily", "loop v1")]) routines.apply({ op: "save", routine }, 1_000);
	const past = { "harness-loop-daily": [promptHash("loop v0"), promptHash("loop v1")] };

	addBuiltInRoutines(added, store, BUILT_IN_ROUTINES, past);
	const merged = [{ id: "harness-loop-daily", enabled: true, createdAt: 1_000, task: loop.task }];
	expect(routines.value.map(({ id, enabled, createdAt, task }) => ({ id, enabled, createdAt, task }))).toEqual(merged);
	expect(addedIds(added)).toEqual(["routine-receipt-weekly", "memory-dreaming-nightly", "harness-loop-daily", "cleanup-daily", "learn-my-words-daily"]);

	addBuiltInRoutines(added, store, BUILT_IN_ROUTINES, past);
	expect(routines.value.map(({ id, enabled, createdAt, task }) => ({ id, enabled, createdAt, task }))).toEqual(merged);
	expect(addedIds(added)).toEqual(["routine-receipt-weekly", "memory-dreaming-nightly", "harness-loop-daily", "cleanup-daily", "learn-my-words-daily"]);
});

test("a user who kept the weekly harness review but deleted the loop gets the loop back, paused", () => {
	const { routines, store, added } = setUp();
	writeFileSync(added, JSON.stringify(["harness-review-weekly", "routine-receipt-weekly", "memory-dreaming-nightly", "harness-loop-daily", "cleanup-daily", "learn-my-words-daily"]));
	routines.apply({ op: "save", routine: earlier("harness-review-weekly", "review") }, 1_000);

	addBuiltInRoutines(added, store);
	expect(routines.value.map(({ id, enabled, task }) => ({ id, enabled, task }))).toEqual([{ id: "harness-loop-daily", enabled: false, task: loop.task }]);
	expect(addedIds(added)).toEqual(["routine-receipt-weekly", "memory-dreaming-nightly", "harness-loop-daily", "cleanup-daily", "learn-my-words-daily"]);
});

test("a loop prompt you edited stays yours", () => {
	const { routines, store, added } = setUp();
	writeFileSync(added, JSON.stringify(["routine-receipt-weekly", "memory-dreaming-nightly", "harness-loop-daily", "cleanup-daily", "learn-my-words-daily"]));
	routines.apply({ op: "save", routine: earlier("harness-loop-daily", "my own loop") }, 1_000);

	addBuiltInRoutines(added, store);
	expect(routines.value.map(({ id, task }) => ({ id, task }))).toEqual([{ id: "harness-loop-daily", task: { kind: "prompt", prompt: "my own loop" } }]);
});

test("the routine receipt reads a run's session from its outcome, and names no Bot or Board", () => {
	for (const part of ["outcome.sessionId", "usage"]) expect(ROUTINE_RECEIPT_PROMPT).toContain(part);
	for (const gone of ["Bot", "stay_quiet", "Board", "quiet"]) expect(ROUTINE_RECEIPT_PROMPT).not.toContain(gone);
});

test("a Friday receipt still holding the prompt shipped with the Board takes the current one, and keeps its schedule and switch", () => {
	const { routines, store, added } = setUp();
	writeFileSync(added, JSON.stringify(BUILT_IN_ROUTINES.map(({ id }) => id)));
	const receipt = BUILT_IN_ROUTINES.find(({ id }) => id === "routine-receipt-weekly")!;
	const boardEra = [
		"Write this week's receipt for my routines. Read only: do not edit, enable, disable, or delete any routine, file, or repository.",
		"",
		`Read \`${routinesFile}\`. Each routine has its \`name\`, \`workspace\`, \`enabled\`, \`schedules\`, and \`runs\`, newest first; each run has \`at\` (milliseconds), its \`outcome\`, its \`errors\`, and, once the session on its Board task finished it, \`usage\` with \`tokens\` and \`cost\` in dollars.`,
		"A run that posted has `outcome.task`, the number of the Board task it posted or replied on; a command run whose report was not posted has none.",
		"Count only the runs of the last 7 days. A run is useful when it posted something worth reading: it has an `outcome.task`, no errors, and its session did not mark that Board task done quietly. A quiet run, one that posted nothing, and one that failed are not.",
		`To tell a quiet run, read \`${join(configDir, "board-events.jsonl")}\`, one JSON event per line: the run was quiet when the first line with \`"op":"done"\`, its \`task\`, and an \`at\` after the run's has \`"quiet":true\`.`,
		"",
		"Reply with one table, one row per routine with at least one run this week, most costly first: routine, runs, useful runs, tokens, cost, and a verdict.",
		"The verdict is keep (most runs are useful), slow down (it runs much more often than it has news; say to what schedule), or retire (no useful run this week, or every run failed), with a reason of a few words.",
		"Then one line with the week's total cost and run count, and one line naming the enabled routines that did not run at all.",
		"If no routine ran this week, say so in one line.",
	].join("\n");
	const fridayAt16: RoutineSpec["schedules"] = [{ kind: "weekly", days: [5], time: { hour: 16, minute: 0 } }];
	routines.apply({ op: "save", routine: { ...receipt, schedules: fridayAt16, enabled: true, task: { kind: "prompt", prompt: boardEra } } }, 1_000);

	addBuiltInRoutines(added, store);
	expect(routines.value.map(({ id, enabled, schedules, task }) => ({ id, enabled, schedules, task }))).toEqual([{ id: "routine-receipt-weekly", enabled: true, schedules: fridayAt16, task: receipt.task }]);
});

test("memory dreaming reads every repository's sessions since its last run, applies each repository's picks with its repo, and sends decisions to a decision record", () => {
	for (const part of ['project="*"', "newest run of `memory-dreaming-nightly`", "on Mondays of every repository", "`repo` set to its main checkout", "docs/decisions", "decision-records", ".omp/land.json"]) {
		expect(MEMORY_DREAMING_PROMPT).toContain(part);
	}
	expect(MEMORY_DREAMING_PROMPT).not.toMatch(/kind \(decision/);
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

test("on Mondays the harness loop judges last week's replay and saves five of the week's failures as replay tasks, without running them", () => {
	for (const part of [
		"On Mondays, then take the weekly pass:",
		"model-replay.ts candidates --sessions",
		"> ~/.cache/omp-harness-retro/<today>-tasks.json",
		"Never run `bun scripts/token-audit/model-replay.ts run` or `judge`",
		"model-replay.ts run --tasks ~/.cache/omp-harness-retro/<today>-tasks.json --models <worker model> --out ~/.cache/omp-harness-retro/<today>",
		"model-replay.ts summary --by-task --out ~/.cache/omp-harness-retro/<date>",
		"last week's replay was never run",
		"moreRounds",
		"LEARNINGS.md",
	])
		expect(HARNESS_LOOP_PROMPT).toContain(part);
	expect(HARNESS_LOOP_PROMPT).not.toContain("omp-harness-review");
});

test("the harness loop records each run's failures and landed fixes in the failure ledger through its script, and reports the recurrence rate", () => {
	for (const part of [
		"harness-ledger.json",
		"bun scripts/harness-ledger.ts --date <today> --update ~/.cache/omp-harness-retro/<today>-ledger.json",
		"the ledger's own `id` when it already records that cause",
		"git log -1 --format=%cs <sha>",
		"never edit the ledger by hand",
		"7. The failure ledger: the recurrence rate after fix against the previous run's",
	])
		expect(HARNESS_LOOP_PROMPT).toContain(part);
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
