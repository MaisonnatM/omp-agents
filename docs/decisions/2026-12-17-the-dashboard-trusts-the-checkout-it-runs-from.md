---
status: accepted
date: 2026-12-17
decision-makers: Maxence Maisonnat
supersedes:
  - 2026-10-31-the-dashboard-asks-before-omp-runs-a-projects-own-code
governs:
  - src/server/project-code.ts
  - src/server/project-trust-file.ts
  - web/components/project-trust-dialog.tsx
---

# The dashboard asks before omp runs a project's own code, except in the checkout it runs from

In the context of repositories that commit their own `.omp/` extensions, tools, MCP servers, and settings, which omp runs in-process the moment a session starts, the dashboard takes a census of the project's code through omp's own discovery before every start and refuses the start until the user trusts each piece by its SHA-256 hash, kept per main checkout.
Facing routines that run unattended in the dashboard's own checkout and failed for days each time a landing edited its `.omp/land.json`, we chose to admit that one checkout without asking, over keeping every edit behind a new trust and over holding refused runs until someone trusts, accepting that an edit to that checkout's agent code runs without a review.

## Context

The 2026-10-31 record made every added or edited piece ask again, so a pulled branch or a checked-out pull request runs no new code unasked.
The built-in routines and the user's own routines run in `sourceDir`, the checkout the dashboard's server runs from.
Landings on `main` edited `.omp/land.json` on 2026-12-07, 12-10 and 12-14; after each, every routine run there failed with "not trusted yet" until the user started a session from the page and trusted it again (Daily memory review on 12-11 and 12-14, Friday routine receipt on 12-11).

## Options considered

- Ask again for every edit, as before: each landing that touches agent code stops every routine in the dashboard's checkout until the user notices.
- Keep a refused run queued until the user trusts: no failure shows, but the runs still wait on a person after each landing.
- Admit the checkout the dashboard runs from: chosen. Whoever can edit that checkout's agent code can edit the server code the dashboard runs from it, so trusting the server already trusts that code. Its linked worktrees, where branches and pull requests get checked out, still ask.

## Consequences

Routines in the dashboard's checkout run after a landing that edits its agent code.
A session started in that checkout runs its agent code as it is, unasked; every other checkout, including that repository's other worktrees, still asks.

## Confirmation

`src/server/project-trust-file.test.ts` shows the dashboard's checkout admitted after its code changed while a worktree of it still asks.

## Revisit when

omp gains its own project trust or a flag that loads only the user's code, or the dashboard runs from a build that no longer reads its checkout.
