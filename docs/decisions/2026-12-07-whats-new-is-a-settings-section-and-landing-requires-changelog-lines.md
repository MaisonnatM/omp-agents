---
status: accepted
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - .omp/land.json
  - web/components/whats-new.tsx
supersedes:
  - 2026-10-28-whats-new-reads-a-hand-written-changelog
---

# What's new is a Settings section, and landing on `main` requires new `CHANGELOG.md` lines

In the context of What's new, which reads one hand-written `CHANGELOG.md` merged with git's union driver, facing agents that reach `main` through the `land` tool rather than a push from a checkout, and a header that no longer has room for a What's new button, we chose to show What's new as the Settings › General section `whats-new`, and to make the `land` check in `.omp/land.json` refuse a landing whose merged result leaves `CHANGELOG.md` unchanged, over the pre-push hook alone.
The check runs where changes now reach `main`, accepting a second copy of the same check to keep in step.

- `CHANGELOG.md` stays hand-written in everyday words, with `merge=union` in `.gitattributes`, as the superseded record chose.
- `.githooks/pre-push` still refuses a push to `main` whose commits leave `CHANGELOG.md` unchanged, for a push made outside `land`.
- What's new lists the lines a build lacks under **Not loaded yet**, as before.

## Confirmation

`.omp/land.json` and `.githooks/pre-push` each refuse a change to `main` without new `CHANGELOG.md` lines; the changelog test in `src/server/self-update.test.ts` checks the lines What's new reads.
