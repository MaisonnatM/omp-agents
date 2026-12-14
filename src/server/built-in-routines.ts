/**
 * The routines the dashboard adds by itself, in the dashboard's own Workspace, disabled until you turn one on. Each is
 * added once: one you delete stays deleted.
 */
import { join } from "node:path";
import { BODY_MAX, LINE_MAX } from "../../templates/omp/agent/extensions/project-memory/contract";
import { JsonFile } from "../fs";
import { isTexts } from "../json";
import { configDir, mergesFile, routinesFile } from "../paths";
import type { RoutineSpec } from "../routines";
import { sourceDir } from "./resources";

/** Where the weekly harness review keeps its replay tasks, its reports, and their replays: outside every checkout, as `model-replay.ts run` needs. */
export const HARNESS_REVIEW_DIR = "~/.cache/omp-harness-review";

const replay = "bun scripts/token-audit/model-replay.ts";

/**
 * What the weekly harness review reads, judges, groups, proposes, and saves for replay. It changes no repository: it
 * writes only under {@link HARNESS_REVIEW_DIR}.
 */
export const HARNESS_REVIEW_PROMPT = [
	"Review how the agent harness failed this past week, judge whether last week's proposed change fixed what it was meant to, and propose one change.",
	`Do not edit, commit, or push anything in any repository, and do not run \`${replay} run\` or \`judge\`, which cost money: the only files you may write are under \`${HARNESS_REVIEW_DIR}/\`.`,
	"Below, `<today>` is today's date as YYYY-MM-DD.",
	"",
	"First, last week's verdict:",
	`- Find the newest \`${HARNESS_REVIEW_DIR}/<date>-review.md\` dated before today, the review that proposed last week's change and named its failures to replay, and its replay folder \`${HARNESS_REVIEW_DIR}/<date>/\`.`,
	"- If there is no such review, skip this part.",
	"- If the folder holds no `result.json`, say in one line that last week's replay was never run, and repeat the command that review ended with.",
	`- Otherwise run \`${replay} summary --by-task --out ${HARNESS_REVIEW_DIR}/<date>\` and, for each replayed failure, say whether the change fixed it: whether the replay kept the checks that passed at its base, whether the checks that failed there now pass, and, from its \`change.diff\`, whether it did what the review said should happen instead.`,
	"",
	"Then read this past week:",
	`- The last 7 days of \`${join(configDir, "ship-trace.jsonl")}\`, one JSON line per ship stage of every repository, yampa-ai/yampa included: its refusals (\`refusal\`), fix rounds (\`round\`), checks, and cost.`,
	"  Count as escalated a pull request whose fix hit its round budget (a refusal saying the fix has run its rounds) or stalled (a refusal saying the same failing check or bot thread survived two rounds in a row), since both need me to approve more rounds with `moreRounds`, and say when a fix round was recorded after one, which means I did.",
	"- `LEARNINGS.md` in this workspace, the omp-agents checkout: the lessons already written down.",
	`- The failed lands: the merges whose \`state.kind\` is \`failed\` in \`${mergesFile}\`.`,
	`- The failed sessions: the routine runs with \`errors\` or a \`failed\` outcome in \`${routinesFile}\`, and the dashboard's "routine runs errored" and "stopped mid-turn" notifications.`,
	"",
	"Then reply with:",
	"1. Last week's verdict, as above.",
	"2. The failures and escalations, grouped by cause, each group with its count, its repositories and pull requests, and one example.",
	"3. Exactly one harness change, as a decision for me: the problem it fixes, the change (a skill, an extension, a check, or a rule), and what it costs. Do not make it.",
	"   A replay loads no extension but `cache-tail.ts`, so it tests a skill, a rule, or a repository check, not an extension; when the change is an extension, say so and name instead the `bun scripts/evals/run.ts` run that would measure it with the full harness, such as its `--disable-extensions <name>` arm, as `docs/architecture/evals.md` says, without running it.",
	"4. Five past failures to replay to test that change: for each, its session id, repository, and pull request, what failed, and what the change should make happen instead.",
	"   Pick sessions whose first request states the work, without pointing at `local://` or `agent://` files.",
	"",
	"Then save the replay:",
	`- Run \`mkdir -p ${HARNESS_REVIEW_DIR}\` and \`${replay} candidates --sessions <the five session ids, comma-separated> > ${HARNESS_REVIEW_DIR}/<today>-tasks.json\`, which turns each session into a replay task from the commit it started at, and say which sessions it left out and why.`,
	`- Write your whole reply to \`${HARNESS_REVIEW_DIR}/<today>-review.md\`, so next week's review can judge it.`,
	`- End your reply with the command to run once the change lands: \`${replay} run --tasks ${HARNESS_REVIEW_DIR}/<today>-tasks.json --models <worker model> --out ${HARNESS_REVIEW_DIR}/<today>\`, where the worker model is the \`task\` role in \`modelRoles\` of \`~/.omp/agent/config.yml\`.`,
	"",
	"If the week holds no failures, say so in one line, after last week's verdict.",
].join("\n");

/** What the Friday receipt reads from `routines.json`, and the verdict it gives each routine. It changes nothing. */
export const ROUTINE_RECEIPT_PROMPT = [
	"Write this week's receipt for my routines. Read only: do not edit, enable, disable, or delete any routine, file, or repository.",
	"",
	`Read \`${routinesFile}\`. Each routine has its \`name\`, \`workspace\`, \`enabled\`, \`schedules\`, and \`runs\`, newest first; each run has \`at\` (milliseconds), its \`outcome\`, its \`errors\`, and, once the session it started finished its first turn, \`usage\` with \`tokens\` and \`cost\` in dollars.`,
	"A run that started a session has `outcome.sessionId`, that session's id; a command run whose report started no session has none.",
	"Count only the runs of the last 7 days. A run is useful when it started a session: it has an `outcome.sessionId` and no errors. One that started no session and one that failed are not.",
	"",
	"Reply with one table, one row per routine with at least one run this week, most costly first: routine, runs, useful runs, tokens, cost, and a verdict.",
	"The verdict is keep (most runs are useful), slow down (it runs much more often than it has news; say to what schedule), or retire (no useful run this week, or every run failed), with a reason of a few words.",
	"Then one line with the week's total cost and run count, and one line naming the enabled routines that did not run at all.",
	"If no routine ran this week, say so in one line.",
].join("\n");

/**
 * What the nightly memory dreaming reads, the Workspace repository's project memory and its last day of sessions, and
 * the numbered proposal it posts. It changes no memory until the user picks items, then applies them in one batch.
 */
export const MEMORY_DREAMING_PROMPT = [
	"Tidy this Workspace repository's project memory: propose merges, deletions, rewrites, and new memories from the last day of work, and change nothing until I pick what to apply.",
	"Until I answer, do not call `project_memory` with `ops`, and do not edit, commit, or push anything in any repository.",
	"",
	"First read the memory:",
	"- Call `project_memory` with no arguments for the index, then `read` the body of every memory whose line alone does not tell whether it is still true.",
	"",
	"Then read the last day of this repository's sessions, through eval's `archive`:",
	"- `archive.sessions(project=\"*\", since=\"24h\", limit=500)`, keeping the sessions whose `project` is this repository's main checkout, a path `git worktree list` prints, or a path in the folder those worktrees share, since a landed worktree is often removed by now.",
	"- For each, its `recap`, then `archive.transcript(id)` where the recap does not say what was decided or learned; zoom with `turns` and a larger `budget` only on the turns that matter.",
	"- Look for decisions I stated, facts the code does not show, mistakes that cost a retry, and anything that contradicts a memory.",
	"",
	"Then find what to propose:",
	"- Merges: memories that say the same thing; name the slugs, the one to keep, and its new line and body.",
	"- Deletions and rewrites: memories that are stale or that the code, a commit, or a session contradicts; give that evidence, by file, commit, or session id, and for a rewrite the new line and body.",
	"- New memories: decisions, facts, and lessons from the day that no memory holds yet, each with its kind (decision, fact, or lesson), slug, line, and body, and the session it came from.",
	`- Keep each line self-contained and at most ${LINE_MAX} characters, and each body at most ${BODY_MAX}. Leave out what one session alone needs, and what the code or the docs already say.`,
	"",
	"Then reply with one numbered proposal, one item per change, numbered from 1 across merges, deletions, rewrites, and new memories.",
	"End the reply with a Suggestions block that uses the items' real numbers, such as:",
	"",
	"Suggestions:",
	"1. Go all",
	"2. Do 1 and 3",
	"",
	"If nothing is worth proposing, reply with one line saying so.",
	"",
	"When I answer with the items to apply, call `project_memory` once with every picked item in one `ops` batch, which applies all or nothing, after reading the index again: if a picked memory changed since the proposal, leave that item out and say so.",
	"Then reply with what was applied and what was not.",
].join("\n");

/** Where the weekly retro keeps its reports, so the next one can check whether the fixes it proposed held. */
export const RETRO_DIR = "~/.cache/omp-harness-retro";

/**
 * What the weekly blameless retro reads, the week's sessions and ship trace, how it assigns each failure to a harness
 * layer, and the numbered fixes it proposes, each a memory, a lint rule, or a gate with its gate-eval regression case.
 * It changes nothing until the user picks fixes; it writes only under {@link RETRO_DIR} before that.
 */
export const HARNESS_RETRO_PROMPT = [
	"Run this week's blameless retro of the agent harness: find each failure of the past 7 days, assign it to the layer of the harness that caused it, and propose one fix per cause, each with its regression case. Change nothing until I pick what to apply.",
	"Blameless means a failure is evidence about the harness, never about a model, an agent, or me: name the layer that let it happen, and blame the model only when every other layer held.",
	`Until I answer, do not edit, commit, or push anything in any repository, and do not call \`project_memory\` with \`ops\`: the only files you may write are under \`${RETRO_DIR}/\`.`,
	"Below, `<today>` is today's date as YYYY-MM-DD.",
	"",
	"First, last week's fixes:",
	`- Read the newest \`${RETRO_DIR}/<date>-retro.md\` dated before today, if any, and for each fix it says I applied, say whether its failure came back this week: the same defect, refusal, or mistake in a session of this week.`,
	"",
	"Then collect this week's failures, in every repository:",
	`- The last 7 days of \`${join(configDir, "ship-trace.jsonl")}\`, one JSON line per \`ship_stage\` call: each refused call (\`recorded: false\` and its \`refusal\`), each fix round (\`round\`) with the \`defects\` it started with, each stall or budget refusal, and each fix round recorded after one, which means I approved \`moreRounds\`.`,
	"- The sessions, through eval's `archive`: `archive.sessions(project=\"*\", since=\"7d\", limit=500)` and each one's `recap`, then `archive.transcript(id)` for a session that failed, retried, or that I corrected (\"no\", \"wrong\", \"I said\", \"again\"); `archive.grep` for refusals, blocked commands, failed checks, and stalls finds the rest.",
	`- The failed lands, the merges whose \`state.kind\` is \`failed\` in \`${mergesFile}\`, and the routine runs with \`errors\` or a \`failed\` outcome in \`${routinesFile}\`.`,
	"- What already exists, so no fix repeats one: `scripts/gate-eval/cases.json`, the rules `scripts/lint/rules.ts` lists, and `project_memory` with no arguments.",
	"",
	"Then, for each failure:",
	"- Assign it exactly one layer: contract (the request, skill, or system prompt the agent worked from was wrong, vague, or missing), context (a fact or lesson it needed was not in memory, the docs, or the glossary), tool (a tool or command misbehaved or misled it), gate (a gate let a defect through, or refused a right call), loop (the stages, fix rounds, or retries wasted work or hid a stall), orchestration (subagents, sessions, worktrees, or landings got in each other's way), or model (only when every other layer held).",
	"- Give its evidence: the session id, the trace line or command, and what should have happened instead.",
	"- Group the failures with the same cause, one layer and one mechanism.",
	"- Label each refusal of the week, from the trace and from bash-guard's blocks in the sessions, as a true rejection (the call was wrong) or a false rejection (a right call the gate stopped), and give each gate's false-rejection rate this week: its false rejections over its refusals, with both counts.",
	"",
	"Then propose one fix per cause, of exactly one kind:",
	`- memory: a Reflexion lesson, what went wrong and what to do next time, in the words the next agent needs: its kind (lesson or fact), slug, a self-contained line of at most ${LINE_MAX} characters, and a body of at most ${BODY_MAX}, for the repository it belongs to. Use it for a judgment call no check can test.`,
	"- lint rule: a rule in `scripts/lint/rules/<id>.ts` of the repository the mistake was made in, with its canary, as the mistakes-to-lint-rules skill says, for a mistake a file shows.",
	"- gate: a new or changed rule of an extension under `templates/omp/agent/extensions/`, such as bash-guard, ship, or untrusted-reader, for a mistake a tool call shows.",
	"- Prefer the kind that stops the failure without the agent remembering it, a gate or a lint rule, unless it would refuse right calls; a false rejection's fix narrows the gate that made it.",
	"- Each fix comes with its regression case: entries for `scripts/gate-eval/cases.json` in its format (`id`, `gate`, `rule`, `tool`, `input`, `expected`, `why`, and `source` with the date and session), taken from the real call with secrets and personal paths redacted.",
	"  A lint rule gets a `lint` case with the file's `path` and `content`; a gate gets a case for that gate; a false rejection gets the refused call labeled `allow`; a memory gets the call the lesson should change, labeled with the gate that sees that call, which stays a known miss under that gate's floor in `scripts/gate-eval/run.test.ts` until a gate catches it.",
	"  Add the `allow` twin, a right call the fix must not refuse, whenever the fix could over-reach.",
	"",
	"Then reply with:",
	"1. Last week's fixes, as above.",
	"2. One table of the week's failures by cause: layer, cause, count, sessions or pull requests, and one example.",
	"3. Each gate's false-rejection rate this week.",
	"4. One numbered proposal, one item per fix: its kind, the change, the cause it fixes, and its regression cases in full.",
	"End the reply with a Suggestions block that uses the items' real numbers, such as:",
	"",
	"Suggestions:",
	"1. Go all",
	"2. Do 1 and 3",
	"",
	"If the week holds no failures, say so in one line, after last week's fixes.",
	`Run \`mkdir -p ${RETRO_DIR}\` and write your whole reply to \`${RETRO_DIR}/<today>-retro.md\`, so next week's retro can check it.`,
	"",
	"When I answer with the items to apply, apply them following this Workspace's rules for editing and landing: the memories in one `project_memory` call with every picked memory in one `ops` batch (with `repo` for another repository's), each lint rule or gate with its code and tests, and every picked item's cases added to `scripts/gate-eval/cases.json`, with the case count in `scripts/gate-eval/run.test.ts` raised and each floor raised by the new cases its gate gets right.",
	"Then run `bun test scripts/gate-eval/run.test.ts` and the changed rules' tests, land the change, and add to the retro file which items were applied.",
].join("\n");

/** The built-in routines, in the order they are added. */
export const BUILT_IN_ROUTINES: readonly RoutineSpec[] = [
	{
		id: "harness-review-weekly",
		workspace: sourceDir,
		name: "Weekly harness review",
		schedules: [{ kind: "weekly", days: [1], time: { hour: 9, minute: 0 } }],
		triggers: [],
		task: { kind: "prompt", prompt: HARNESS_REVIEW_PROMPT },
		enabled: false,
	},
	{
		id: "routine-receipt-weekly",
		workspace: sourceDir,
		name: "Friday routine receipt",
		schedules: [{ kind: "weekly", days: [5], time: { hour: 17, minute: 0 } }],
		triggers: [],
		task: { kind: "prompt", prompt: ROUTINE_RECEIPT_PROMPT },
		enabled: false,
	},
	{
		id: "memory-dreaming-nightly",
		workspace: sourceDir,
		name: "Nightly memory dreaming",
		schedules: [{ kind: "weekly", days: [0, 1, 2, 3, 4, 5, 6], time: { hour: 3, minute: 0 } }],
		triggers: [],
		task: { kind: "prompt", prompt: MEMORY_DREAMING_PROMPT },
		enabled: false,
	},
	{
		id: "harness-retro-weekly",
		workspace: sourceDir,
		name: "Weekly blameless retro",
		schedules: [{ kind: "weekly", days: [5], time: { hour: 16, minute: 0 } }],
		triggers: [],
		task: { kind: "prompt", prompt: HARNESS_RETRO_PROMPT },
		enabled: false,
	},
];

/**
 * Adds each of `builtIns` that the file at `addedPath` does not list yet through `save`, and lists it there. A second
 * call adds nothing, and a routine you delete is not added again.
 */
export function addBuiltInRoutines(addedPath: string, save: (routine: RoutineSpec) => void, builtIns: readonly RoutineSpec[] = BUILT_IN_ROUTINES): void {
	const added = new JsonFile<string[]>(addedPath, { parse: value => (isTexts(value) ? value : null), holds: "a list of routine ids", onInvalid: "ignore" });
	const before = added.load() ?? [];
	const fresh = builtIns.filter(routine => !before.includes(routine.id));
	if (fresh.length === 0) return;
	for (const routine of fresh) save(routine);
	added.save([...before, ...fresh.map(routine => routine.id)]);
}
