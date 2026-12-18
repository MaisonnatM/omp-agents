---
status: accepted
date: 2026-12-05
decision-makers: Maxence
governs:
  - src/server/project-pilot.ts
  - src/server/pilot-ends.ts
---

# Run a project to done with a Pilot session

In the context of Projects, facing a plan that today advances only when the user starts each session and approves each step, we chose a Pilot: one Pilot session per project that starts step sessions on its own and is woken whenever a step is done. We chose it over keeping Keep going beside it and over a pilot that asks before each start. It lets a project finish without the user, at the cost of sessions starting without a confirmation card and of an unattended loop the user must be able to stop.

## Context

Keep going hands a session its next step only when one of its pull requests goes from draft to ready, so it never fires in a repository that lands locally. `start_sessions` asks the user before each start. The user's rules stop every session before tests and reviews until the user approves the direction. Quota is not a constraint for now; machine load is.

## Options considered

- **Pilot replaces Keep going (chosen).** One switch; the Pilot covers handing on steps and also starts sessions and reacts to local lands.
- **Keep both switches.** Two overlapping ways to advance a plan, which would confuse which one acted.
- **Pilot asks before each start.** Keeps the user in the loop, but the project then waits on the user at every step, which defeats the goal.

## Consequences

- A **Start Pilot** button on the project page starts a new Pilot session; it asks its questions once, and those answers count as the user's approval of the direction, so step sessions add tests and run reviews without waiting.
- The Pilot starts at most 4 step sessions at once by default, adjustable on the page, without a confirmation card, in any repository the plan names.
- The Pilot may add, split, or remove plan steps; every change is logged in the project.
- A step is done when its work lands on the default branch: a local land, or a merged pull request in a repository that ships through pull requests, where the Pilot waits for human review.
- The dashboard wakes the Pilot session whenever a step is done.
- A blocked step session asks the Pilot first; the Pilot passes on to the user, through the bell, only what it cannot settle.
- A step session ends itself once its step is done, freeing its worktree.
- A step session whose steps are all done but that sits idle, with its work landed or its branch merged and nothing uncommitted, the dashboard ends itself and logs on the project, instead of waking the Pilot to end it.
- When every step is done, the Pilot sends the project's done notice, logs a summary, and ends.
- **Stop Pilot** pauses it: no new starts, while running step sessions finish.
- The ship workflow's own "autopilot" keeps its name; this mode is called Pilot to avoid the clash.

## Revisit when

Quota becomes a constraint again, or Pilots routinely start more sessions than the machine handles.
