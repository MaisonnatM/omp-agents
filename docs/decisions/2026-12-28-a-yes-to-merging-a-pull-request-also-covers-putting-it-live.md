---
status: accepted
date: 2026-12-28
decision-makers: Maxence Maisonnat
governs:
  - templates/omp/agent/extensions/ship/approval.ts
coexists:
  - 2026-11-23-ship-stages-hand-typed-outputs-forward-and-check-before-creating
  - 2026-12-07-ship-starts-itself-plans-through-a-grill-and-an-arena-and-runs-both-reviews-at-once
---

# A yes to merging a pull request also covers putting it live

In the context of `gh pr ready`, facing a run that waited hours on a second question after the user had approved the merge, we chose to let the user's own yes to merging a pull request also put that pull request live, over asking each time and over trusting an agent's message, to ask once per pull request, accepting that a question which does not name the pull request leaves the second question in place.

## Context

On 2026-12-24 the user approved merging a pull request, and "Put PR live for review?" then waited about five hours.
A merge needs a pull request that is no longer a draft, so the first yes already implied the second.

## Decision

- The proof is an answer omp recorded for `ask`, or the dashboard for `ask_for_session`, in the shipping session or in its project's Pilot.
- A message proves nothing, whatever it says: another session's text arrives as a user message too.
- The question must name that pull request and no other. One that gives only the number counts when it was asked in or for the shipping session.
- The last answer decides, and a yes with a condition or a typed remark does not count.
- Every other check of the ready gate stays.

## Options considered

- Ask each time: the user answers the same thing twice.
- Trust a Pilot's message that the user approved: any agent can write it.

## Confirmation

`templates/omp/ship-approval.test.ts` covers what counts, and the `live-question` cases of `scripts/gate-eval/cases.json` hold the call that started it.
