---
status: accepted
date: 2026-11-30
decision-makers: Maxence Maisonnat
governs:
  - src/routines.ts
  - web/components/routines/**
supersedes: 2026-11-27-a-copied-routine-follows-its-template-until-detached
---

# Each routine stays in its own Workspace

In the context of routines that each belong to one Workspace, facing routines that could be moved to another Workspace from the editor and templates copied into every Workspace, we chose routines locked to the Workspace whose **Routines** tab made them, with no templates or copies, over keeping the Workspace picker and the linked copies.

## Context

Maxence asked for every routine to be scoped to its Workspace (Board task 156).
The editor's Workspace picker and **Add to every new Workspace** were the two ways a routine reached past its own Workspace.

## Options considered

- Keep the picker and the linked copies, as decided on 2026-11-27.
- Lock each routine to its Workspace and remove templates and copies: chosen.

## Consequences

- `everyWorkspace`, `copyOf`, and `linked` leave `RoutineSpec`; `routines.json` and Settings sync drop them when they read a routine, so each former template or copy becomes an ordinary routine in its own Workspace.
- `routine-copies.json` is no longer read or written.
- A routine for another Workspace is made on that Workspace's **Routines** tab, or by a session working there with `save_routine`.
