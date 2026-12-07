---
status: accepted
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - src/server/routine-runner.ts
supersedes: 2026-11-26-bots-retire-into-workspace-routines-that-post-board-tasks
---

# Bots retire into Workspace routines that each start a session per run

In the context of routines after Bots retired, facing a record that sent each run to a Board task while the Board of tasks was deleted on 2026-11-30 and runs start a plain session, we chose to keep Bots deleted and each routine in one Workspace, with each run starting a fresh session there, over bringing back Board tasks for runs, so a run's work shows where every other session does, accepting a session per run and no thread that joins one routine's runs.

## Context

[Remove the Board](2026-11-24-remove-the-board-keep-projects-on-their-own-store.md) deleted the first Board; a second Board of tasks came back on 2026-11-25 and was deleted on 2026-11-30, when the dashboard became session-only.
The Board page since 2026-12-05 shows every running session in columns by its state and holds no tasks; the Board that [Remove the Todo page](2026-11-26-remove-the-todo-page-the-user-todo-tool-and-the-todo-store.md) says stays is the Board of tasks that later went.

## Consequences

- `RoutineRunner` in `src/server/routine-runner.ts` starts each run's session in the routine's Workspace, named by the run's time so a restart never starts it twice; a command routine starts one on its report only when its `post` rule allows.
- A run that cannot start records why on the routine.
- Routines have their own Routines page; the Bots gallery, Bot types, the Bot designer, the PR shepherd, and Bot messages stay gone, and Bot conversations stay as past sessions.
- Every dashboard session gets `save_routine` and `delete_routine`, limited to its own Workspace's routines.

## Confirmation

`src/server/routine-runner.test.ts` checks that a run starts a session in its routine's Workspace.

## Revisit when

Runs of one routine need what an earlier run learned beyond what its prompt carries.
