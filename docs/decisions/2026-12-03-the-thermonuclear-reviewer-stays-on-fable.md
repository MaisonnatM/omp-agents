---
status: accepted
date: 2026-12-03
decision-makers: Maxence Maisonnat
governs:
  - templates/omp/config.yml
  - templates/omp/agent/agents/thermonuclear-reviewer.md
  - templates/omp/agent/docs/model-routing.md
coexists:
  - 2026-11-06-pin-council-members-with-per-call-models
---

# The thermonuclear reviewer stays on Fable

In the context of the thermonuclear code-quality review that ship runs on every pull request, facing Opus 5.5 high costing 2.4 times less per review, we chose to keep the `plan` and `thermo_review` roles on Fable 5.2 over moving them to Opus 5.5 high, to keep the review that finds more of the real problems, accepting $0.87 a review against Opus high's $0.36.

## Context

On 2026-12-03 19 past pull request reviews were replayed at the commit each original review saw, once with each model, through the `thermonuclear-reviewer` agent.
Two blind judges, one Opus high and one Fable medium, compared each pair in shuffled order.
Round 1 used 9 pull requests from yampa and website; round 2 used 10 from yampa.
The reference findings come from reviews Fable wrote, which may favor Fable.
Raw data sits in `~/.cache/omp-review-replay/results*.json`.

## Options considered

- Keep Fable 5.2 on both roles: the judges picked it on 13 (Opus judge) and 14 (Fable judge) of 19 pull requests, and it covered more reference findings and more unique valid ones. Chosen.
- Move both roles to Opus 5.5 high: 2.4 times cheaper, and it won two small pull requests and one large one, but lost the rest. Rejected.
- Split the roles between the two models: the two thermonuclear agents would then grade alike no longer. Rejected.

## Consequences

- Each thermonuclear review costs about $0.51 more than it would on Opus high.
- `thermonuclear-reviewer` and `thermo-nuclear-code-quality-review` keep grading with the same model.

## Confirmation

Review: `templates/omp/config.yml` maps `plan` and `thermo_review` to `anthropic/claude-fable-5-2:medium`, and `templates/omp/agent/docs/model-routing.md` keeps the replay results beside the roles.

## Revisit when

A new Opus or Fable release ships, or Fable's price changes; rerun the blind replay before moving either role.
