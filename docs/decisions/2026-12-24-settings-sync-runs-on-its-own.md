---
status: accepted
date: 2026-12-24
decision-makers: Maxence Maisonnat
governs:
  - src/settings-sync.ts
  - src/shared/settings-sync.ts
coexists:
  - 2026-10-28-sync-creates-only-a-private-repository-of-your-own
  - 2026-10-28-sync-reads-a-missing-repository-from-gits-words
  - 2026-12-13-settings-sync-carries-omp-extensions
---

# Settings sync runs on its own

In the context of Settings sync between several computers, facing settings that drift apart until someone presses **Sync**, we chose to have the dashboard sync by itself, over keeping sync a button only, so every computer works by the same instructions, skills, and project plans.
We accept that a change made on one computer, a mistake included, reaches the others without anyone looking at it.

- Only the server that owns the unattended work syncs on its own, and only once the user ran a first sync on that remote, so naming a remote sends nothing by itself.
- A sync on its own never picks a side: a conflict changes nothing on either side, and one notice asks the user to choose.

How often it runs, how many deletions make it stop and ask, and how many failures become a notice are constants in the code, not part of this decision.

## Confirmation

`src/settings-sync.test.ts` covers the first sync, the interval, a conflict, a held deletion, and lasting failures; `src/server/notices.test.ts` covers the single notice.

## Revisit when

Conflicts come often enough to be a chore, or a half-finished edit of an extension on one computer breaks sessions on another.
