---
status: accepted
date: 2026-12-23
decision-makers: Maxence, agent
supersedes: 2026-10-30-rebase-tests-copy-one-built-repository-and-wait-30-seconds
governs:
  - src/test-limit.ts
  - src/test-env.ts
  - src/pull-request-rebase.test.ts
---

# Every test gets two minutes and waits on signals

In the context of a test suite that runs beside other sessions' builds, facing full runs that failed 14 to 22 tests, different ones each time, only because a busy computer passed a time limit, we chose one 120-second limit for every test and tests that wait on a signal instead of a clock.
We chose this over a longer limit in each slow file, which leaves the next slow file to fail first, and over raising the limits alone, which leaves the tests that race a clock of their own.
A failure then means a fault, and we accept that a test which really hangs fails only after two minutes.

## Context

The user asked that no test have timing issues; the agent chose the limit and how tests wait.
The earlier record kept a suite-wide limit out so that a hang would fail fast, and gave single files 20 to 30 seconds.
Since then tests failed on time in files that had no such limit, and with a load near 30 even a test that starts a few processes passed Bun's 5 seconds.

## Options considered

- A limit per slow file: a hang elsewhere fails in 5 seconds, but each file needs a failure before it gets its limit.
- One longer limit alone: one line, but a test that gives a process 200 ms to start still fails.
- One long limit, and no test that races a shorter one: more test code to change, and slower to report a hang.

## Consequences

- `TEST_LIMIT_MS` in `src/test-limit.ts` is the only limit; no test file or single test sets its own.
- A test that waits on a real process or socket uses `until` from that file, which gives up just before the limit.
- A test of a time limit makes the limit run out at a point it chose, such as once the command wrote a file.
- `src/pull-request-rebase.test.ts` still builds its repositories once and copies them, as `templates/omp/restack.test.ts` now does too.
- Bun drops a default set in a preload unless it runs with `--parallel`, so `bun run test` and `bun run test:agent` also pass `--timeout`; a bare `bun test` keeps Bun's 5 seconds.

## Confirmation

`src/pull-request-rebase.test.ts` and `templates/omp/land.test.ts` pass while the computer is loaded.

## Revisit when

Bun applies a preload's default timeout to every run, or a hang costs more time than the false failures did.
