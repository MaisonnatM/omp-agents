---
status: accepted
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - src/omp/sport-extension.ts
  - src/modules.ts
supersedes: 2026-11-13-remove-the-personal-and-work-spaces
---

# One space, and sessions load Sport while its module is on

In the context of the dashboard after the Personal and Work spaces were removed, facing a record that had every session load the Sport extension and Bots keep their memory, while Settings › Modules turns Sport off and Bots are gone, we chose one space with no personal sessions, personal memory, or personal `remember` tool, and the Sport extension only in sessions started while the Sport module is on, over keeping the two spaces, so no item carries a space and a turned-off module costs no session a tool, accepting that a personal fact a session once remembered is no longer read.

## Consequences

- Every page shows every workspace, account, and session; the sidebar's **Workspaces** label still filters by workspace.
- `moduleJoins` in `src/modules.ts` leaves out the extension of each module turned off in Settings › Modules, as [a module turns off in Settings › Modules](2026-11-16-a-module-turns-off-in-settings-modules.md) says; running sessions keep what they started with.
- A file an older version wrote drops its `personal` lists and `space` fields when it loads.
- `personal-memory.md` and the personal directory stay on disk, unread.
- Keyboard shortcuts live in Settings › Keyboard, which `?` opens.

## Revisit when

The user wants work and personal sessions kept apart again.
