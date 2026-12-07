---
status: accepted
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - src/routine-health.ts
supersedes:
  - 2026-11-23-routines-get-a-daily-heartbeat-and-built-in-routines-added-once
---

# The routine heartbeat lists only errored runs, and built-in routines are added once

In the context of the routines' daily `routine-health` notice, facing notices for runs that ended without a reply, ended sooner than usual, or missed their slot, which were mostly intentional hand-offs and a sleeping Mac rather than broken routines, we chose, at Maxence's request, to list only runs that errored, over tuning the short, missed, and no-reply thresholds.
The notice names only runs someone must fix, accepting that a routine that silently does nothing no longer raises one.

- A run errored when it hit an error, its command stopped, failed to start, or exited non-zero, or a provider's error ended its session's first turn; a command whose routine posts only failures hands off by exiting non-zero, so that exit is no error.
- `erroredRuns` in `src/routine-health.ts` judges each run once: those claimed in the day before the last 30 minutes, so a run still under way waits for the next heartbeat.
- The notice stays a `HEALTH_KINDS` kind whose id names every run it lists, as the superseded record chose.
- Built-in routines are still added once, disabled, in the dashboard's own Workspace, and `built-in-routines.json` records which were added, so a routine you delete stays deleted; the **Weekly harness review** is one of them and edits nothing.

## Confirmation

`src/routine-health.test.ts` and `src/server/notices.test.ts` check which runs count as errored and the notice they raise.
