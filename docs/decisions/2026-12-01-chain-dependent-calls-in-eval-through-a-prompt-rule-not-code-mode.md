---
status: accepted
date: 2026-12-01
decision-makers: Maxence Maisonnat
governs:
  - templates/omp/agent/APPEND_SYSTEM.md
coexists:
  - 2026-11-11-agents-make-artifacts-on-their-own
  - 2026-11-26-context-files-keep-only-undiscoverable-global-lines
  - 2026-12-07-ship-starts-itself-plans-through-a-grill-and-an-arena-and-runs-both-reviews-at-once
---

# Chain dependent calls in eval through a prompt rule, not Code Mode

In the context of agents spending one model turn per tool call, facing chains of dependent calls that each wait a full round trip, we chose a rule in `APPEND_SYSTEM.md` that runs three or more dependent calls in one `eval` cell through `await tool.<name>(args)`, over a full Code Mode migration where `eval` is the only tool, to cut those round trips while keeping every other tool, accepting that agents follow the rule only as well as they follow the prompt.

## Context

Tool schemas take about 9k tokens, and they sit in the cached prompt prefix, so removing them saves little.
The dashboard reads tool names to draw a session: the changed-files section, routing, pane navigation and editable reads all depend on direct `edit`, `read` and `write` calls.

## Options considered

- Full Code Mode, with `eval` as the only tool: one cell per chain, but it hides tool names from the dashboard and saves little cached context. Rejected.
- A prompt rule: three or more dependent calls go in one `eval` cell, single and independent calls stay direct tool calls. Chosen.

## Consequences

- Dependent chains take one turn; single and parallel calls still show as tool calls in the dashboard.
- Calls made inside an `eval` cell may not show as separate tool calls in the session transcript.

## Confirmation

Review: the Tool calls section of `templates/omp/agent/APPEND_SYSTEM.md` keeps the rule; `templates/omp/stable-prefix.test.ts` checks the file stays in the stable prompt prefix.

## Revisit when

Before reopening Code Mode, check whether `tool.<name>` calls inside `eval` cells are logged as separate tool calls in the session JSONL, and whether the dashboard can read them from there.
