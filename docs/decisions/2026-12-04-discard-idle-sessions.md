---
status: superseded
superseded-by: 2026-12-15-the-interface-shows-conversations-and-hides-the-omp-process
date: 2026-12-04
decision-makers: Maxence Maisonnat, agent
governs:
  - src/server/memory-policy.ts
  - src/server/session-processes.ts
---

# An idle session is discarded and stays in its workspace

In the context of running two to ten times more sessions on one Mac, facing omps of 130 to 375 MB each that sit idle for hours and push the Mac into swap, we chose to discard a dashboard session idle for 20 minutes, ending its omp but keeping its row in its workspace's folder until opening it resumes it, over keeping every idle omp running, to give back their memory without the user losing track of them, accepting that opening a discarded session waits a few seconds for omp to resume it.

## Context

[Memory pressure never ends a session](2026-12-02-memory-pressure-never-ends-a-session.md) rejected "end them and resume them on open" because the session left the live list.
A discard keeps the session where the user works from: its row stays in its workspace's folder with a moon icon, and opening it shows its transcript with **Resume**, as any past session does.
On 2026-12-04 the Mac ran a load average of 39 to 44 on 12 cores with 3.9 of 5.1 GB of swap in use.

## Options considered

- Keep every idle omp running: the memory stays held and the Mac swaps. Rejected.
- End idle sessions to Past after minutes instead of hours: the session leaves the list the user works from. Rejected.
- Discard idle sessions and keep their rows in their workspace. Chosen.

## Consequences

- `discardIdleAfterMinutes` in `processes.json` sets the minutes, `null` for off, 10, 20, 30, or 60, 20 by default.
- Only a session that is idle, waits on no subagent or scheduled check, serves no job or service, and is not private is discarded; a question it waits on keeps it busy.
- A new session first discards the oldest idle sessions while sessions hold over 80% of memory or memory is under pressure, then waits, listed under Waiting in Settings › Resources, while they still do not fit.
- The discard records the `discard` end cause, which the next start of the session forgets.
- This supersedes the "end them and resume them on open" rejection of the 2026-12-02 decision; pressure's ladder still ends no session.

## Confirmation

`src/server/memory-policy.test.ts` checks which sessions a discard takes and when a new session waits; `src/server/session-processes.test.ts` checks the discard and the room a new session makes through the watch; `web/sessions.test.ts` checks that a discarded session stays in its workspace's folder.

## Revisit when

omp can suspend a session without ending its process, or resuming a session takes long enough that discarding after 20 minutes costs more than it saves.
