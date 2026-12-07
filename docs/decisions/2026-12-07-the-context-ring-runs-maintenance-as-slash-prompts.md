---
status: accepted
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - src/shared/session-controls.ts
  - web/components/context-ring.tsx
supersedes:
  - 2026-11-02-context-actions-run-as-slash-prompts-so-stop-stays-responsive
  - 2026-11-02-context-ring-opens-session-maintenance
---

# The context ring opens maintenance, which runs as slash prompts

In the context of context maintenance for a live dashboard session, facing two records that gave the same reasoning for one feature, we chose a dropdown on the context ring with Compact, Shake out, Hand off, and Auto-compact, over an inline toolbar and a second composer button, and to send each action as omp's native `/compact`, `/shake`, or `/handoff` prompt, over the long `compact` and `handoff` RPC commands, which hold omp's serial queue ahead of Stop, so maintenance sits beside the usage it changes and Stop stays responsive, accepting nested menus and results that arrive as command output rather than as the request's answer.

## Consequences

- `contextCommand` in `src/shared/session-controls.ts` maps each action to its slash prompt; Auto-compact stays a short RPC setter.
- Maintenance waits until the turn ends; compaction disables the actions but not Auto-compact.
- Terminal sessions keep the read-only ring.

## Confirmation

The session-control tests cover the command mapping, and the dashboard-session tests check that maintenance calls `prompt` while Auto-compact calls its setter.

## Revisit when

omp lets abort overtake its maintenance commands, or the modes outgrow a small menu.
