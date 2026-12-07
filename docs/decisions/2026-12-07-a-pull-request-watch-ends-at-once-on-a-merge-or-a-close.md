---
status: accepted
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - src/server/pull-request-watches.ts
supersedes:
  - 2026-11-23-a-pull-request-watch-wakes-one-session-only-to-act
---

# A pull request watch wakes one session only to act, and ends at once on a merge or a close

In the context of `watch_pull_request`, facing a record that held every waking change for a minute while the watch woke at once when its pull request merged or left the list, we chose to hold only the changes of an open pull request, over holding a merge or a close too.
A merge or a close cannot flap back, so a hold would only delay the session's next step, accepting that a pull request that leaves the list for a moment ends its watch.

- `watchStep` in `src/server/pull-request-watches.ts` wakes on checks failing, more unresolved review threads, changes requested, or, for a `ready: true` watch, the pull request becoming ready to merge, once a list `CHANGE_HOLD_MS`, a minute, later still shows the change, naming the net change since the state the session last knew.
- A merge ends the watch and wakes the session at once; a pull request the watch saw that leaves the list ends the watch and wakes it at once, saying it was most likely closed.
- A pull request the watch never saw ends its watch after `UNLISTED_GRACE_MS`, ten minutes.
- The rest of the superseded record holds: checks passing and approvals wake nobody unless the watch asked for `ready: true`, the latest session to call the tool owns the watch, and the hold lives in the owner's memory.

## Confirmation

`src/server/pull-request-watches.test.ts` checks the hold, the immediate merge and close, and the ten-minute end.
