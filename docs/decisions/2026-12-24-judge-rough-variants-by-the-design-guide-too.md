---
status: accepted
date: 2026-12-24
decision-makers: Maxence
governs:
  - templates/omp/agent/skills/design-workflow/SKILL.md
  - templates/omp/agent/agents/design-critic.md
  - templates/omp/agent/agents/taste-judge.md
  - templates/omp/agent/extensions/taste-judge.ts
  - templates/omp/agent/extensions/taste-judge/references.ts
  - templates/omp/agent/scripts/design-guide.ts
  - templates/omp/agent/scripts/near-misses.ts
supersedes: 2026-12-23-judge-an-open-visual-ask-by-the-projects-design-guide
coexists:
  - 2026-12-07-subagents-drop-the-main-sessions-tools-when-they-start
---

# Judge rough variants by the design guide too

In the context of the taste judge, facing two series of website drafts the user rejected on 2026-12-24 without any judge having seen them, we chose to send rough variants to one judge together before the user sees them, over keeping their exemption.
The user no longer sees drafts his guide already rules out, accepting a few more minutes on each round of variants.

## Context

The session's log shows no judge ran on either series, five security drafts and ten customer-result drafts; its first one started after the second rejection.
Its notes gave the reason each time, in the skill's own words: rough variants skip the judge.
Most open asks start with rough variants, so the exemption covered the rounds the judge exists for.
Replayed with the guide as it was before the rejections, the judge failed three of the five security drafts, and also the panel the user later picked, so its verdict informs the user and never hides a draft.

## Decision

- Each project keeps `.omp/design/guide.md`, its sources, and the screens the user accepted and rejected, with his words. Two projects never share a guide.
  It is committed where the repository commits `.omp`, and stays out of git elsewhere.
- `taste-judge` gives a verdict on every open ask, rough variants included, twice at most per round. Only a settled ask skips it.
- One judge sees all the variants of a round. One that fails is replaced by another structure; what still fails after the second verdict is shown with the judge's reason.
- The judge starts only once the session looked at a reference its assignment names.
- A source is recorded once per address, and a lesson or a like the user did not say is marked as a guess.
- Every screenshot lists the edges that miss each other by a few pixels.
- `design-critic` still looks for bugs once, when the user approves the direction.

## Options considered

- Keep the exemption and only add the rejections to the guide: nothing would read them against the drafts.
- One judge per variant: five times the cost, and none compares the variants.

## Confirmation

`templates/omp/taste-judge.test.ts` covers the reference the judge waits for, the near misses, a guide shared by a repository's worktrees, and a source kept once.

## Revisit when

Revisit when the judge passes rounds the user then rejects, or fails ones he accepts, in more than a few sessions, or when a round takes over 10 minutes longer.
