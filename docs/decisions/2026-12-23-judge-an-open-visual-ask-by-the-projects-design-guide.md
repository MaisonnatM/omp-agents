---
status: superseded
superseded-by: 2026-12-24-judge-rough-variants-by-the-design-guide-too
date: 2026-12-23
decision-makers: Maxence
governs:
  - templates/omp/agent/skills/design-workflow/SKILL.md
  - templates/omp/agent/agents/design-critic.md
  - templates/omp/agent/agents/taste-judge.md
  - templates/omp/agent/extensions/taste-judge.ts
  - templates/omp/agent/extensions/taste-judge/references.ts
  - templates/omp/agent/scripts/design-guide.ts
  - templates/omp/agent/scripts/near-misses.ts
supersedes: 2026-11-13-run-the-design-critic-once-the-direction-is-approved
coexists:
  - 2026-12-07-subagents-drop-the-main-sessions-tools-when-they-start
---

# Judge an open visual ask by the project's design guide

In the context of the design workflow, facing 35 rejections of a look in 16 sessions that had almost all followed it, we chose a design guide per project and a pass or fail judge that compares each open round with it before the user sees it, over a better general skill and over the bug critic on every round.
The user stops being the first one to judge the taste of a round, accepting a few more minutes on each open round and a guide to keep up to date.

## Context

Session logs from 2026-12-02 to 2026-12-22 showed that 31 of the 35 rejected looks had been screenshotted by their builder first, 21 followed no outside reference in that turn, and 1 had been seen by a critic.
Layout remarks came in 23 sessions, and the measuring script ran in 2 of them, which meets the superseded record's condition to revisit.

## Decision

- Each project keeps `.omp/design/guide.md`: its look, its own inspirations, and the screens the user accepted and rejected, with his words.
  Two projects never share a guide.
  It is committed where the repository commits `.omp`, and stays out of git elsewhere.
- `taste-judge` gives a verdict on an ask that leaves the look open, twice at most per round. Tweaks and rough variants skip it.
- The judge starts only once the session looked at a reference its assignment names.
- Every screenshot lists the edges that miss each other by a few pixels.
- `design-critic` still looks for bugs once, when the user approves the direction.

## Options considered

- The bug critic on every round: it took about 25 minutes per request in November, and it calls a matter of taste a `NIT`.
- One taste guide for every project: the website, the app, and this dashboard take inspiration from different products.

## Confirmation

`templates/omp/taste-judge.test.ts` covers the reference the judge waits for, the near misses, and a guide shared by a repository's worktrees.

## Revisit when

Revisit when the judge passes rounds the user then rejects, or fails ones he accepts, in more than a few sessions, or when an open round takes over 10 minutes longer.
