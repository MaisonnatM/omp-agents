# Keep rebased

`KeepRebased` in `src/server/keep-rebased.ts` rebases your pull requests onto their base whenever they fall behind, in each repository whose **Keep rebased** switch is on, with no click and no page open.

## When it rebases

Only the server that holds the owner lock rebases, so only one server pushes; every server forgets the stops a read ends.
A read while a pass still runs starts no other, since one rebase can run a repository's pre-push hook for minutes.
Before each rebase it reads `keep-rebased.json` again and checks the owner lock, so a switch turned off meanwhile, on any server, stops the pass.

## What it rebases

`keepRebasedRuns` in `src/shared/keep-rebased.ts` chooses, in each repository with the switch on and a workspace, the pull requests `rebaseApplies` to, in `rebaseOrder`, the bottom of each stack first: both in `src/shared/rebase-order.ts`, which the page's **Rebase N behind** uses too, so both mean the same by behind.
A pull request stacked on one that is not yet behind waits, since it falls behind only once the one below is pushed, and the next read shows that.
It never starts a session: a conflict stops the rebase, and **Resolve conflicts** stays the user's move.

## Stops

A rebase that stops at a conflict, or fails, such as a refused push or a pre-push hook that failed, is a `RebaseStop`, kept by the pull request's head commit and its base branch's commit, `headOid` and `baseOid`, which the list query in `src/pull-requests.ts` reads as `headRefOid` and `baseRef.target.oid`.
It is not tried again while both commits stay; a push to the branch or to its base moves one, and the next read forgets the stop and tries again.
A read also forgets a stop whose pull request a rebase no longer applies to, such as one merged, closed, or no longer behind, and a repository GitHub did not answer for keeps its stops.
A pull request stacked above one that stopped waits, in the same pass and in later ones while the stop holds.
Each stop is a notice of kind `rebase-stopped`, with the id `rebase-stopped:<owner>/<repo>#<number>:<head>:<base>`, so a stop on new commits is a new notice; see [Notifications](notifications.md).
The file is the record of what happened, so a restart neither forgets a stop nor tries it again, and a pass a restart cut short is taken up by the next read.
