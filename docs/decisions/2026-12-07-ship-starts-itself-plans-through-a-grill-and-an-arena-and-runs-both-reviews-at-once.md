---
status: accepted
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - templates/omp/agent/skills/ship/**
  - templates/omp/agent/extensions/ship/**
  - templates/omp/agent/APPEND_SYSTEM.md
supersedes:
  - 2026-10-28-ship-gates-ui-changes-on-an-interface-review-before-thermonuclear
  - 2026-11-02-agents-start-ship-themselves-and-ship-without-a-ticket
  - 2026-11-02-ship-plans-through-an-arena-before-implementing
---

# /ship starts itself, plans through a grill and an arena, and runs both reviews at once

In the context of the starter kit's `/ship` workflow, facing three records that still described a Ship card the dashboard removed, a plan stage without the grill, fast path, and critic the skill now runs, and an interface review placed before the thermonuclear one, we chose to state the workflow as `templates/omp/agent/skills/ship/SKILL.md` runs it, over keeping the three records with their stale parts, so a reader finds one current account of when ship starts, how it plans, and how its reviews gate a pull request, accepting a longer record than any of the three.

## Context

The Ship card left the transcript with [the Session card change](2026-11-11-the-todos-card-drops-the-todo-list-and-ship-steps.md); a run's stages now show on the terminal widget and the Pipeline page.
[Independent checks and reviews run at the same time](2026-11-23-independent-checks-and-reviews-run-at-the-same-time.md) turned down the interface review's place before thermonuclear, and [ship_stage checks a finished review's box](2026-11-10-ship-stage-checks-a-finished-reviews-box.md) replaced the refusal of an unticked box.
Both of those records stay in force.

## Decisions

- **Start.** A rule in `templates/omp/agent/APPEND_SYSTEM.md` has the agent start ship itself for a request that will end in a pull request and say so in one line; "no ship" calls `ship_stage({stop: true})`. A repository that merges locally without pull requests, such as omp-agents, never starts it.
- **Ticket.** Ship links the Linear issue the user named, or one a search clearly matches, and creates one only when asked. Without an issue, the plan goes under `## Plan` in the PR body; an issue found by search gets `Refs <ID>`, not `Fixes <ID>`.
- **Plan.** The agent grills the user with `grill-with-docs` until nothing is left to settle, then runs the `arena` skill with one runner per sound approach, up to three, each plan written with the `technical-writing` skill. A blind critic and a thermonuclear review of the plan run in one `task` call before Implement. A change of at most 50 lines in at most 3 files, none a schema, a public interface, or a file `.omp/review-paths` lists, takes the fast path: no arena, no critic, one plan.
- **Reviews.** The interface review runs only when `.omp/ui-paths` exists and a changed file matches it; the thermonuclear review runs unless `.omp/review-paths` exists and no changed file matches it. Both start in one `task` call on the same PR head, and their findings apply in one fix agent. The fast path skips both.
- **Gates.** `REVIEWS` in `templates/omp/agent/extensions/ship/stages.ts` lists both reviews and their boxes; recording the stage after a review ticks its box, and the publish gate blocks `gh pr ready` while a needed box is missing.
- **Progress.** The server keeps each session's run in `SessionFacts.ship` for the Pipeline page and the terminal widget; a stopped run drops from both.

## Consequences

Small changes reach a PR with one plan and no review rounds; larger ones pay for up to three plan runners, a critic, and two reviews.
The interface review still waits for the user's go on the direction, and the `interface-reviewer` agent still stops when the `interface-review` or `better-interface` skill is missing.

## Confirmation

`templates/omp/ship.test.ts` and `templates/omp/extensions.test.ts` check when each review is needed, the fast path, and the gates; `src/session-facts.test.ts` drops a stopped run.

## Revisit when

The kit ships its own interface review skills, or plans picked by the arena prove no better than the first approach.
