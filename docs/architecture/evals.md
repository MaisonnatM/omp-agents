# Evals

A fixed set of 20 landed omp-agents changes that tells whether a harness change, such as a new extension, a skill edit, or a model swap, makes agents better or worse at real work.
Each task is a prompt, the base commit it started from, and a hidden check: the tests its landing brought, which must pass after the agent's run.

## The set

`scripts/evals/tasks.json` holds the 20 tasks; `scripts/evals/candidates.ts` builds it from git history.

1. Every `Land <branch>` merge on `main` is a candidate: the base is its first parent, the landed commit is the merge.
2. The hidden tests are the root `bun test` files the landing added or changed, at most 3; the check is `bun test` on them.
3. A landing is left out when it touches `desktop/`, `package.json`, or `bun.lock`, changes more than 300 lines outside tests and docs, or its commit messages run past 4000 characters.
4. The prompt is the branch's commit messages, without their `Omp-Session`, `test-change`, and other trailers.
   When a hidden test imports a name the base does not export, the prompt lists that import, so a run is not failed for naming a new function differently.
   It also lists, word for word, every other name and quoted text a hidden test uses that the landing adds outside tests and docs and the base never has, such as a setting's key, a tool parameter, or an error message.
   Without that list, 2 of the pilot's first 5 runs failed on a setting key or a tool parameter the commit messages never named, as [the pilot](evals-pilot-2026-11-23.md) records.
   Last come the task's hand-written notes from `scripts/evals/task-notes.json`, keyed by task id: what its tests pin that no name list catches, such as a dependency's method, a fixture's fields, an exact error message, or an output's order.
   The 2026-11-24 run failed 11 of 20 tasks on the same tests in all 3 runs, each time on such a detail; the notes state the interface, never the implementation, the hidden tests' names, or their paths.

## A set from merged pull requests

A repository with no `Land` merges, such as yampa, gets its set from its merged pull requests through `scripts/evals/pull-candidates.ts`.
A ticket that more than one merged pull request names is left out, since its text asks for more than any one of them did.
The base is the merge commit's first parent, which is `main` before the change for a squash merge and for a merge commit; a rebase merge, whose subject lacks `(#<number>)`, has no single base and is left out.
The prompt is the Linear ticket's title and description, then the pull request's description under `## What the change did`.
The ticket alone under-specifies the change: the set built on 2026-11-23 ran whole landed test files against ticket-only prompts and scored 0%, with runs such as 64 of 65 and 82 of 88 tests passing, because the tests also checked behaviour only the pull request described, such as a second route's permission or a per-period row cap.
The description loses its code blocks, images, HTML comments, checkboxes, and the review bot's markup, and drops every line that names a hidden test, a hidden file, or the pull request's number; a prompt that still names one, or holds a code block, is dropped.
`--verify` keeps as `testIds` only the pytest node ids that fail at the base and pass at the merge commit, so a test that already passed at the base, or one the merge commit fails, never decides a run.

yampa's tests need Postgres with pgvector.
The default check starts the main checkout's `db` service with `docker compose -f ~/code/yampa/compose.yml up -d db`, which leaves a running container alone; a clone's own `compose.yml` at an old base could differ and recreate it.
It then creates the empty `envs/local.env` and `envs/shared-secrets.env` that yampa's CI creates, and runs `uv run --group dev pytest -rfEp --continue-on-collection-errors` on the hidden tests with `DB_HOST=localhost` and `TEST_GROUP=${TEST_GROUP:-evals}`, so the tests' `postgres_test_db` fixture creates and drops its own `test_db_<group>` database beside a developer's.
Each run sets its own `TEST_GROUP`, for the agent inside the sandbox and for its hidden check: parallel `--jobs` runs that shared `test_db_evals` dropped it under each other's tests and scored the model 0 on `ObjectInUse` errors.
`-rfEp` prints each test's outcome by node id, which `--verify` and a run's test share read; `--continue-on-collection-errors` keeps a module that fails to import at the base from stopping the others.
`--check` replaces that command for another repository; `{tests}` becomes the hidden test modules, then the fail-to-pass node ids, and the command must print pytest's `-rp` lines.
The first check in a clone builds its virtual environment from uv's cache, about two minutes, so a check may run 15 minutes before it times out.
The sandbox does not block docker, but the check runs after omp exits and outside the sandbox anyway, and needs no model.

The set holds yampa's ticket text, security findings included, so it stays out of this repository, in `~/.cache/omp-evalset/yampa-20.json`.

## A run

Each run replays the task the way [Worker model replay](token-cost.md#worker-model-replay) does, through the helpers in `scripts/evals/replay.ts` that both scripts share:

- A new repository holds the base's history and nothing after it, after the repository's `.omp/land.json` setup.
- `omp -p` runs the prompt in it under macOS's `sandbox-exec`, which hides the real repository, its worktrees, and their session folders, with no way to a remote, so a run cannot copy the landed change.
- The sandbox also hides `--out` and every `~/.cache/omp-evals*` folder except the run's own, so a run cannot copy another run's change or a dry run's landed one; the pilot's first try did exactly that.
  The folders above the run's own stay visible as entries, though not listable: git and uv stat each of them, and without that the 2026-11-24 smoke run could not run git status, uv, or pytest in its clone.
- The run's environment drops the `PI_*` and `OMPCODE` variables an omp session sets, so a set started from inside a session starts clean.
- Unlike a model replay, a run keeps the full harness: every extension and skill the user's omp loads.
- It turns off every MCP server in `~/.omp/agent/mcp.json` through `disabledExtensions`, so a run cannot post to Slack or Linear and does not wait 30 seconds each on their startup.
- A config overlay pins every model role to `--model`, Opus by default, with no fallback.
- `XDG_CONFIG_HOME` points at the run's folder, so the kit's extensions, such as `/ship`'s trace, write there and not to the user's own files.
- After the run, the hidden tests are written from the landed commit over whatever the agent wrote, and the check runs outside the sandbox.

A run already recorded is skipped, so a stopped run resumes.
A run whose model could not answer, such as on a usage limit, is recorded with its `error`, left out of the summary, and retried next time; a run another model answered part of is left out of the summary too.

## The decay check

Run it on every model upgrade: a skill or review a weaker model needed can stop earning its tokens on a stronger one, or start getting in its way.
It drops one component at a time and keeps only what moves the pass rate.
An arm turns that one component off through omp's `disabledExtensions` setting, `extension-module:<name>` for an extension and `skill:<name>` for a skill, added to the user's own list.
`--decay` fills either list you leave out with `DECAY_COMPONENTS` in `scripts/evals/run.ts`.

The summary prints, per arm, pass@1, pass@k for k = `--runs`, the mean share of each run's `testIds` that passed, the change in pass@1 points against the full harness with its 95% band, the cost per task run and its change, minutes per task run, and a verdict.
The test share tells a run that missed one test from one that missed them all; pass@1 counts both as failures.
pass@k is the unbiased estimate 1 - C(n-c, k) / C(n, k) for a task with n scored runs of which c passed, averaged over the tasks with at least k runs; with 3 runs, pass@3 is the share of tasks that passed at least once.
The band is the Agresti-Caffo interval on the difference of two pass rates: add one pass and one failure to each arm, then take the smoothed difference ± 1.96 standard errors, so an arm at 0% or 100% still gets a band.
The verdict reads the band:

- keep: the whole band is below zero, so dropping the component lowers the pass rate beyond noise.
- drop candidate: the band holds zero, so dropping it has no measurable effect; drop it when its arm also costs less.
- harmful: the whole band is above zero, so the harness passes more often without it.

With 18 tasks and 3 runs, 54 runs per arm, the band is about ±18 points at a 50% pass rate, so only a large effect earns keep or harmful; raise `--runs` to narrow it.
The band treats runs as independent and ignores that both arms ran the same tasks, which makes it wider than a paired test, never narrower.

`--plan` prints the arms, how many runs each still has to record, and the cost, and runs nothing.
That mean comes from the set's own past runs when it has any, else from every past run of the model in `~/.cache/omp-evals*/results.jsonl` and one folder below, and the plan says which.
