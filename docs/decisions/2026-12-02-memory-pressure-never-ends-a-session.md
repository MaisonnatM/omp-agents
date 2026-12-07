---
status: superseded
superseded-by: 2026-12-07-a-session-ends-on-its-own-only-at-the-idle-hours-or-a-discard
date: 2026-12-02
decision-makers: Maxence Maisonnat, agent
---

# Memory pressure never ends a session

In the context of the memory policy ending settled sessions under memory pressure, facing a user who lost track of work when a session he meant to come back to left the live list with "ended on low memory", we chose to keep sessions off the pressure ladder, over ending the longest-settled ones first, to keep every session the user started where he left it, accepting that under pressure the Mac swaps instead of getting back a settled session's omp memory.

## Context

The ladder in `src/server/memory-policy.ts` ended a dashboard session settled 20 minutes under warn, 2 under critical, and a private session settled an hour under critical, which deleted it.
An ended session moves to Past, so it leaves the list the user works from, and a private one is gone.

## Options considered

- Keep ending settled sessions, with longer settle times: still drops a session the user meant to come back to. Rejected.
- End them and resume them on open: the session still leaves the live list. Rejected.
- Take sessions off the ladder; pressure still stops strays and the jobs and services of idle sessions, and holds unattended work. Chosen.

## Consequences

- `decide` never answers a session stop under pressure; the idle session stop on the settings' hours is the only automatic end.
- The ladder has rungs 0 to 2, and the Resources page lists no sessions on it.
- The `memory` end cause stays readable for sessions it ended before.
- The last line of [A private session ends at the idle hours after a notice](2026-11-27-a-private-session-ends-at-the-idle-hours-after-a-notice.md)'s consequences no longer holds.
- [An idle session is discarded and stays in its workspace](2026-12-04-discard-idle-sessions.md) takes up the rejected "end them and resume them on open", since a discarded session keeps its row in its workspace.

## Confirmation

`src/server/memory-policy.test.ts` checks that warn and critical stop no session, private or not.

## Revisit when

Jetsam kills omps under pressure, or omp can suspend a session without ending it.
