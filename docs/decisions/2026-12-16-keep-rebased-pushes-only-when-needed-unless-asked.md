---
status: accepted
date: 2026-12-16
decision-makers: Maxence
governs:
  - src/server/keep-rebased.ts
  - src/shared/keep-rebased.ts
---

# Keep rebased pushes only when needed, unless asked

In the context of Keep rebased, which rebased and force-pushed every open pull request each time main moved, facing CI reruns and Bugbot reviews on every push (yampa #8021 took 238 pushes by 2026-12-16), we chose to rebase by default only approved pull requests that GitHub reports as behind a base requiring up-to-date branches, plus conflicting ones once per change, over rebasing every pull request behind, to keep heads still while nothing blocks a merge, accepting that a pull request can sit behind main until merge time.

## Context

Maxence asked on 2026-12-16 to "make Keep rebased rebase only approved green PRs or conflicting ones" (`3593812c`). That rule still looped: approved green pull requests that were blocked for other reasons got about 15 pushes each overnight. On 2026-12-17 (`e9d5010a`) a pull request without a conflict is rebased only when GitHub's merge state is BEHIND, which it reports only when the base requires branches to be up to date. On 2026-12-18 (`d069b11e`) the mode became a choice: Approved only stays the default, and Every pull request behind brings back the old behavior for those who want it.

## Options considered

- Rebase every pull request behind on each move of main: always mergeable, but each push reruns CI and review bots. Kept only as the opt-in mode.
- Rebase approved green pull requests: still pushed pull requests that a rebase could not unblock.
- Rebase only on conflict or GitHub BEHIND (chosen default): pushes only when the push changes whether the pull request can merge.

## Consequences

Repositories whose main does not require up-to-date branches, such as yampa, see Keep rebased act only on conflicts. A conflict is tried once per change to the branch or main, then flagged. Pull requests in the merge queue are left alone.

## Confirmation

`src/server/keep-rebased.test.ts` covers which pull requests each mode rebases.

## Revisit when

A repository needs branches kept current without requiring up-to-date branches on GitHub, or review bots stop charging a review per push.
