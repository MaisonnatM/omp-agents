---
status: accepted
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - templates/omp/agent/extensions/github/owner-lock.ts
  - src/server/dashboard.ts
supersedes:
  - 2026-10-20-one-server-owns-the-unattended-work
---

# One server owns the unattended work and the file inboxes

In the context of servers on different ports that share `~/.config/omp-agents`, facing a record that still named the todo and note inboxes, which left with their features, we chose to keep one owner, the server holding `server.lock`, and to name what it runs now: routines, scheduled sends, the pull request watches, the file inboxes through which agents' tools change the dashboard's files, automatic pulls, the daily removal of omp's isolation sandboxes, the idle stop of sessions' processes, and the activity store's writes.
Two servers never start a routine or apply an inbox twice, accepting that the other servers wait until the owner exits.

- `OwnerLock` takes `server.lock` when it is free; another server takes over when the owner exits.
- A server an omp session started, such as a smoke run, never takes the lock, so it never runs routines or the file inboxes.

## Confirmation

`src/owner-lock.test.ts` checks that one server holds the lock and another takes it over.
