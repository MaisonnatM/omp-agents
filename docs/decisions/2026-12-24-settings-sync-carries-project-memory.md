---
status: accepted
date: 2026-12-24
decision-makers: Maxence Maisonnat
governs:
  - src/memory-sync.ts
  - src/settings-sync.ts
  - src/shared/settings-sync.ts
  - templates/omp/agent/extensions/project-memory/memory.ts
coexists:
  - 2026-10-28-sync-creates-only-a-private-repository-of-your-own
  - 2026-10-28-sync-reads-a-missing-repository-from-gits-words
  - 2026-10-31-project-memory-lives-on-a-git-ref
  - 2026-12-13-settings-sync-carries-omp-extensions
  - 2026-12-24-settings-sync-runs-on-its-own
---

# Settings sync carries project memory

In the context of project memory, which stayed on the computer that wrote it, facing one user whose sessions work on the same repositories from several computers, we chose to carry it through Settings sync's private repository, over pushing `refs/omp/memory` to each repository's own remote.
Every computer's agents then remember the same things, and teammates never receive one person's notes, accepting that notes about a team's repository are also kept in the user's private one.

- Each GitHub repository has one file on the sync remote, named after its `origin`, so differently named folders share it; a repository without a GitHub `origin` keeps its memory on its computer.
- Memory stays on `refs/omp/memory`, as before; sync reads and writes it there.
- Memories merge one by one and never wait on the user: of two changes to one memory the latest stays, and the other remains in git history.

## Confirmation

`src/memory-sync.test.ts` syncs two machines: additions, edits, deletes, two changes to one memory, and a repository that one machine lacks.

## Revisit when

Several people need to share one repository's memory, or a kept latest change often loses something that mattered.
