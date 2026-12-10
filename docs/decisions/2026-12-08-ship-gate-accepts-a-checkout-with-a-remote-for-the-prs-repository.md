---
status: accepted
date: 2026-12-08
decision-makers: user
governs:
  - templates/omp/agent/extensions/ship/publish.ts
  - templates/omp/agent/extensions/ship.ts
supersedes-consequence-of: 2026-10-30-ship-gate-checks-a-publish-in-the-checkout-it-runs-in.md
coexists:
  - 2026-10-30-ship-gate-checks-a-publish-in-the-checkout-it-runs-in
  - 2026-10-30-ship-gate-exempts-a-pr-you-cannot-push-to
  - 2026-11-03-browser-proof-box-blocks-interface-changes-only
  - 2026-11-08-ship-stage-trusts-githubs-merged-state-and-reads-each-named-pr
  - 2026-11-23-ship-refuses-unverified-stages-and-a-bug-fix-without-its-test-first
  - 2026-11-23-ship-stages-hand-typed-outputs-forward-and-check-before-creating
  - 2026-12-03-yampa-keeps-its-omp-folder-out-of-git
  - 2026-12-07-ship-starts-itself-plans-through-a-grill-and-an-arena-and-runs-both-reviews-at-once
  - 2026-12-07-subagents-drop-the-main-sessions-tools-when-they-start
---

# The ship gate accepts a checkout with a remote for the PR's repository

In the context of the publish gate in a fork checkout (`~/code/hey-api`, origin the upstream `hey-api/hey-api`, remote `fork` the user's `MaisonnatM/hey-api`), facing `gh pr ready -R MaisonnatM/hey-api` refused 8 times in a day and agents cloning the fork into `/tmp` to get past it, we chose to accept a checkout when gh resolves it to the PR's repository or when any of its git remotes points at that repository, over requiring `gh repo set-default` in every fork.
The fork's working tree is the PR's working tree, so its review paths are the right policy.
We accept that a checkout with a remote for an unrelated repository reads its own review paths for that repository's PRs.

## Consequences

The 2026-10-30 consequence "gh's own choice of repository is the contract" no longer holds: a remote counts too. The rest of that record stands.

## Confirmation

`remote repositories` in `templates/omp/ship.test.ts` covers SSH, HTTPS and port-qualified remote URLs.
