# Merges, and the cleanup after one

Only the server that holds the owner lock changes GitHub for a merge: it takes the first step of a merge it queued at once, so a pull request GitHub would merge now merges with the click, and every 15 seconds steps every merge still waiting, so it takes over one a server beside it queued.
Every server reads `merges.json` again on that tick and before each change it makes, so its sockets hear what the other saved and a cancel saved by one stops the other's next step.
A retarget, a ready, an update, or an arm is saved as `settling` with its time, since GitHub may answer before a read shows it; while the read still asks for that change, for a minute, the merge waits instead of asking again, and a read that shows the change clears it.
Then one based on another branch than the merge's base is retargeted onto it; a draft is marked ready; one that conflicts, or whose checks failed, stops it; one behind its base has its branch updated; one GitHub merges now (`mergesNow`) merges with `expectedHeadOid` its pin; else the repository's auto-merge is armed when it allows it, or the merge waits on checks, a review, or a rule.
A close drops such a merge instead of stopping it.
Each merge through the queue hands the pull request to `onMerged`, and `tickMergedSteps` in `src/server/merged-steps.ts` ticks the open steps of open projects that a running session which opened the pull request holds, or whose text names it by address or `owner/repo#N`, or by `#N` in a project one of whose sessions links it, with one log line per project naming the steps it could tick.

`MergeCleanup` in `src/server/merge-cleanup.ts` ends what a merge leaves with nothing to do; it runs only on the server that holds the owner lock, which alone steps the queue.
It may end only a live session that server started (`LiveSessions.started`), never a terminal session joined through Collab or one another dashboard owns, and only while Settings › Source control's `cleanUp` is on.
Each merge marks the live sessions linked to it as finishing, and after every look the cleanup ends each finishing session that is idle and not occupied ([Scheduled sends](scheduled-sends.md)), with every pull request it links known merged or closed.
So a session busy at the merge, or held for a continue after a usage limit or a transient fault, ends once idle with the hold gone, one whose other pull request closes later ends then, and one whose end failed is tried again at the next look; a session that links the pull request only after it merged, such as one resumed later, is never marked.
It ends each through `endSession`, which removes its linked worktree through `Worktrees.removeCheckout`, which keeps it while any live session, a terminal one included, still uses it, or it has changes.
