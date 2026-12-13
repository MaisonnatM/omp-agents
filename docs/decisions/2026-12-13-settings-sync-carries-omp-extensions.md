---
status: accepted
date: 2026-12-13
decision-makers: Maxence Maisonnat
governs:
  - src/shared/settings-sync.ts
  - src/settings-sync.ts
supersedes:
  - 2026-12-07-settings-sync-carries-routines-and-projects
coexists:
  - 2026-10-28-sync-creates-only-a-private-repository-of-your-own
  - 2026-10-28-sync-reads-a-missing-repository-from-gits-words
---

# Settings sync carries omp's extensions directory

In the context of Settings sync, facing a computer synced from another that still lacks the `land`, `ship`, and `worktree-guard` tools, so it cannot land work in a repository that commits `.omp/land.json`, we chose to add `~/.omp/agent/extensions` to `SYNC_ITEMS` in `src/shared/settings-sync.ts`, on by default, over leaving extensions to `bun run omp-template` alone.
Extensions now follow the user to every machine with the same rules as skills, accepting that code from the sync remote runs in every omp session there, and that a session already open must restart to load it.

- `SYNC_ITEMS` holds omp's user config, `AGENTS.md`, appended system prompt, skills, rules, agents, commands, and extensions, and the dashboard's source control settings, preferences, Workspaces, routines without their runs, and projects without their sessions or log.
- Extensions sync with their subdirectories; links, binaries, files over 1 MB, text shaped like a token, `node_modules`, and lock files stay on the machine, as in every synced directory.
  The starter kit's extensions write nothing else into their directory, so no extension file needs a rule of its own.
- omp plugins, such as pstack, still do not sync; the starter kit installs them on each computer.
- `NEVER_SYNCED` and the entry-by-entry merge of lists are unchanged from the superseded record.

## Confirmation

`src/settings-sync.test.ts` syncs `extensions/land.ts` and `extensions/land/lander.ts` from one machine's omp directory to another's.

## Revisit when

The sync remote stops being a private repository only the user can write, or an extension starts keeping machine state, such as a cache or a database, inside its own directory.
