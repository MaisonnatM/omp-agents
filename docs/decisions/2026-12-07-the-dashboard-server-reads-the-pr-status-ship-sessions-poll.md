---
status: accepted
date: 2026-12-07
decision-makers: Maxence
governs:
  - src/ship-status.ts
  - src/server/ship-status-routes.ts
  - templates/omp/agent/extensions/ship/status-source.ts
coexists:
  - 2026-11-23-ship-refuses-unverified-stages-and-a-bug-fix-without-its-test-first
  - 2026-11-23-ship-stages-hand-typed-outputs-forward-and-check-before-creating
  - 2026-12-07-ship-starts-itself-plans-through-a-grill-and-an-arena-and-runs-both-reviews-at-once
---

# The dashboard server reads the PR status ship sessions poll

In the context of the ship extension polling its PR's status every minute and after every turn, facing about twenty ship sessions that spent GitHub's GraphQL quota on 2026-12-07 and then refused `ship_stage` nine times with stale status, we chose to have the dashboard server read that status for every session, keeping each PR's answer for a minute and reading GitHub again only when a session asks for a fresh read at a stage that needs the current status, over each session reading GitHub itself or a cache on disk that sessions share.
Ship reads the server at the port its server lock publishes, with the dashboard's token, and reads GitHub through gh only when no dashboard answers there; this costs a server route that ship depends on and up to a minute of delay in a status the session only polls.

## Confirmation

`src/server/ship-status-routes.test.ts` checks the route and ship's client together: polls of one PR share one GitHub read, a fresh read asks again, a GitHub refusal reaches ship as a failure, and a dashboard that no longer listens sends ship back to GitHub itself.

## Revisit when

The dashboard's own pull request list poll comes to read the head, checks, Bugbot run, and review threads ship needs, so one poll could serve both.
