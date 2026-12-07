---
status: accepted
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - templates/omp/agent/extensions/worktree-guard.ts
supersedes:
  - 2026-10-30-the-worktree-guard-decides-where-isolated-subagent-changes-may-apply
  - 2026-11-06-editing-subagents-name-the-worktree-by-absolute-path
---

# Editing subagents name the worktree by absolute path, and the guard answers applies where omp asks

In the context of sessions on `main` that spawn editing subagents for a linked worktree, facing one record that assumed omp names a destination checkout on every isolated spawn and another that found omp has no such field, we chose to spawn editing subagents without `isolated`, naming the worktree's absolute path for every read, edit, and command, and to keep the worktree guard's `before_subagent_apply` answer for an omp that fires the event, over patching omp's task tool to add a per-task cwd, so the steering matches the installed runtime, accepting that each subagent carries the path itself and that competing attempts need a worktree each.

## Context

The installed omp, 19.4.8, has no `checkout` spawn field and fires no `before_subagent_apply`, so an isolated subagent's changes apply where omp puts them.
The guard still rejects any relative path that lands in the main checkout on its default branch.

## Consequences

- `templates/omp/agent/extensions/worktree-guard.ts` answers `before_subagent_apply` with the same rules as an edit, and its refusal names this recovery: apply the kept patch by hand and spawn later editing subagents without `isolated`, by absolute path.
- No runtime patch carries a per-task cwd across omp upgrades.

## Confirmation

`templates/omp/extensions.test.ts` checks the guard's refusal of an apply into the main checkout on `main` and its wording.

## Revisit when

omp ships a per-task cwd or a `checkout` spawn field.
