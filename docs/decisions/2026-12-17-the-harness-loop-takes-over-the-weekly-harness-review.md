---
status: accepted
date: 2026-12-17
decision-makers: Maxence Maisonnat
governs:
  - src/server/built-in-routines.ts
  - src/server/unattended-work.ts
  - scripts/token-audit/model-replay.ts
coexists:
  - 2026-12-16-the-harness-loop-applies-fixes-by-an-autonomy-ladder
supersedes:
  - 2026-11-23-the-harness-review-replays-its-failures-and-upgrades-unedited-prompts
---

# The harness loop takes over the weekly harness review

In the context of three built-in routines that each read the harness's failures, the Weekly harness review, the weekly retro, and the Daily harness loop, facing two runs that read the same week twice and an added-ids list that still named retired routines, we chose one Daily harness loop on weekdays with a wider pass on Mondays, over keeping the weekly review beside the loop, accepting that the Monday run is longer and that the dashboard now removes routines it once added.

## Context

The weekly retro (`harness-retro-weekly`) became the Daily harness loop (`harness-loop-daily`) on 2026-12-16, but its id stayed in `built-in-routines.json`.
The Weekly harness review (`harness-review-weekly`) still ran on Mondays: it grouped the week's failures, proposed one change, and saved five past failures as `model-replay.ts` tasks, while the loop read its newest report.
Two routines read the same sessions and ship trace, and a user saw two harness routines to switch on.

## Options considered

- Keep the weekly review beside the loop: each prompt stays short, but the week is read twice and the review proposes a change the loop may already have applied.
- Fold the review into the loop as a Monday pass: chosen.
- Drop the replay with the review: shorter, but no fix is ever checked against the failures it should fix.

## Decision

- One built-in routine, **Daily harness loop**, id `harness-loop-daily`, weekdays at 17:00; `scripts/harness-ladder.ts` reads its runs by that id.
- On Mondays it also takes a weekly pass over the last 7 days: last week's replay, whether the week's fixes held, the week's failures by cause with their escalations and each gate's false-rejection rate, and five past failures of the week's main cause saved with `model-replay.ts candidates` under `~/.cache/omp-harness-retro/<today>-tasks.json`.
- It never runs `model-replay.ts run` or `judge`, which cost money: it ends with the `run` command, and the next Monday reads that replay's `summary --by-task` first.
- `harness-review-weekly` and `harness-retro-weekly` are retired: as it starts, the dashboard removes a stored routine with either id and drops both ids from `built-in-routines.json`; if one was stored and the loop was not, it adds the loop, paused.
- A built-in lists the hash of every prompt an earlier version saved; a stored routine holding one of them gets the current prompt as the dashboard starts, keeping its switch, schedule, and runs, and any other prompt is the user's edit and stays.

## Consequences

- Good: one routine to switch on, one read of the week, and the Monday replay checks the fix the loop itself applied.
- Bad: the Monday run reads more and its prompt is longer; it must stay under 20,000 characters.
- Bad: a user who kept only the review gets the loop back, paused, though they had deleted it.

## Confirmation

`src/server/built-in-routines.test.ts` checks that the retired routines leave, the loop keeps its switch and runs and takes the merged prompt, an edited prompt stays, and the Monday pass saves replay tasks without running them.

## Revisit when

The Monday pass stops fitting one run, or the replay stays unrun for a month.

See Harness loop and Autonomy ladder.
