---
status: accepted
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - src/server/memory-policy.ts
  - src/server/session-processes.ts
supersedes:
  - 2026-11-16-an-idle-session-stops-its-omp-and-keeps-its-worktree
  - 2026-11-27-a-private-session-ends-at-the-idle-hours-after-a-notice
  - 2026-12-02-memory-pressure-never-ends-a-session
---

# A session ends on its own only at the idle hours or a discard

In the context of sessions the server ends without the user, facing three records that disagreed on whether memory pressure ends a session, on whether the idle hours are the only automatic end, and that still named Bots, we chose two automatic ends, the idle stop after the setting's hours and the discard after the setting's minutes, and none under memory pressure, over ending settled sessions under pressure, so every session stays where the user left it, accepting that under pressure the Mac swaps rather than getting back a settled session's memory.

## Context

Bots are gone since [Bots retire into Workspace routines](2026-12-07-routines-start-a-session-per-run-in-their-workspace.md).
[An idle session is discarded and stays in its workspace](2026-12-04-discard-idle-sessions.md) added the discard after the pressure record called the idle stop the only automatic end; it stays in force.
[A session waiting only on a background job reads idle](2026-11-03-a-session-waiting-only-on-a-background-job-reads-idle.md) defines idle for both ends.

## Decisions

- **Idle stop.** A dashboard session this server started ends through the keeper once it has been settled for `stopIdleSessionsAfterHours` in `processes.json`, 12 by default; its worktree stays, and **Resume** brings it back. Settled means idle and waiting on no question, subagent, or scheduled check; a session waiting only on a background job is idle, so its clock runs.
- **Private sessions.** A private session takes the same idle stop, which deletes it, and the bell names it with a `private-deleting` notice from five minutes before; any use resets its clock.
- **Discard.** A session settled for `discardIdleAfterMinutes`, 20 by default, ends with the `discard` cause and keeps its row in its workspace, unless it is private or serves a job or service; a session waiting on its background job therefore stays until the idle stop.
- **Memory pressure.** `decide` in `src/server/memory-policy.ts` answers no session stop under warn or critical; pressure stops strays and idle jobs and services, holds unattended work, and makes a new session discard before it starts.

## Consequences

The `memory` end cause stays readable for sessions it ended before.
Terminal sessions never end on their own.

## Confirmation

`src/server/memory-policy.test.ts` checks that pressure stops no session, private or not, and which sessions a discard takes; `src/server/session-processes.test.ts` ends a settled session at the setting's hours, a private one with its notice, and never one that works or waits on a subagent.

## Revisit when

omp can suspend a session without ending its process, or Jetsam kills omps under pressure.
