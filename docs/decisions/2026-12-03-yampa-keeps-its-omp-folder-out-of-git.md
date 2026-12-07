---
status: accepted
date: 2026-12-03
decision-makers: Maxence Maisonnat, agent
governs:
  - templates/omp/agent/extensions/ship/publish.ts
  - templates/omp/agent/extensions/land.ts
---

# yampa keeps its `.omp/` folder out of git

In the context of the ship and land gates reading `.omp/ui-paths`, `.omp/ci-local.json` and `.omp/review-paths` from the checkout they run in, facing yampa worktrees that lacked those files because yampa's `.omp/` is listed in `.git/info/exclude`, we chose to leave the folder untracked and read it from the main checkout, over committing it to yampa, to keep omp's harness files out of a repository other people work in, accepting that each machine sets up its own copy.

## Context

The user chose not to commit `.omp/ci-local.json` to yampa on 2026-12-03.
A linked worktree has no untracked files of its main checkout, so its screen, review and fix-CI gates ran as if the repository listed nothing.

## Options considered

- Commit `.omp/` to yampa: puts omp's harness files in a shared repository. Rejected by the user.
- Copy the files into every new worktree: copies go stale. Rejected.
- Read a missing file from the main checkout, the parent of git's common directory. Chosen.

## Consequences

- `checkoutReader` in `templates/omp/agent/extensions/ship/publish.ts` falls back to the main checkout for each of these files that a worktree lacks; a worktree's own copy still wins.
- `land` reads the same files the same way.
- A new machine needs its own `~/code/yampa/.omp/` before the gates apply there.

## Confirmation

`templates/omp/land.test.ts` and `templates/omp/extensions.test.ts` check the fallback to the main checkout.

## Revisit when

yampa's team wants the omp gates in its own repository, or another repository needs the same files shared between people.
