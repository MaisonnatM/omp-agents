---
status: superseded
superseded-by: 2026-12-13-settings-sync-carries-omp-extensions
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - src/shared/settings-sync.ts
  - src/settings-sync.ts
supersedes:
  - 2026-10-21-settings-sync-syncs-a-registry-of-portable-items-through-a-git-remote
---

# Settings sync carries routines and projects through a Git remote

In the context of Settings sync, facing routines that now belong to a Workspace rather than to one machine's Bot, and projects whose goal and plan the user wants on every machine, while notes, todos, and hidden calendars left the dashboard with their features, we chose to add routines and projects to `SYNC_ITEMS` in `src/shared/settings-sync.ts`, over keeping routines out as machine-bound.
The user's routines and projects follow them to every machine, accepting that each routine must name the computer that runs it so two machines do not both run it.

- `SYNC_ITEMS` holds omp's user config, `AGENTS.md`, appended system prompt, skills, rules, agents, and commands, and the dashboard's source control settings, preferences, Workspaces, routines without their runs, and projects without their sessions or log.
- `NEVER_SYNCED` still keeps out databases, credentials and key files, omp's MCP servers and secrets, session files, lock files, the access token, and `server.lock`, whatever the remote holds.
- A list both machines changed still merges entry by entry, so two machines that each add a routine keep both.
- A Git remote of the user's own still carries the items, for the reasons the superseded record gives: no service of ours, every version kept, and the machine's own git credentials.

## Confirmation

`src/settings-sync.test.ts` lists the stores every sync reads and sends, routines and projects included.
