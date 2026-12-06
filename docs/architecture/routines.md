# Routines

Every routine belongs to one Workspace, its `workspace`, and acts on its schedules, its triggers, or both, with at least one of either.
A schedule is every so many minutes, counted from the last scheduled run, or a local time on chosen weekdays, so 9:00 stays 9:00 across DST.
The routine is due at the earliest of them.
A routine runs only where `runsHere` in `src/routines.ts` holds: it is `enabled` and its `machine` is `null`, as it is for every routine made, edited on, or turned on here.
Settings sync carries the routines and sets `machine` to the other machine that runs one, `{ id, name }`; see [Settings sync](settings-sync.md).
`applyRoutine` keeps `machine` through an edit, clears it when a routine is paused, and clears it when **enable** turns on a routine another machine runs, setting `scheduledAt` to now so a slot that machine ran does not run again here at once.
`isDue` and `isTriggeredBy` check `runsHere`, so the runner, the triggers, and `watchedKinds` skip a routine another machine runs, and the page shows **Runs on** and that machine's name with its switch off.

## Routine heartbeat

A run that took far less than usual, was claimed late, or whose session ended with no reply is not listed: those flagged too many healthy runs.

## Built-in routines

`BUILT_IN_ROUTINES` in `src/server/built-in-routines.ts` holds the routines the dashboard adds by itself, each disabled until the user turns it on.
`addBuiltInRoutines` saves each one that `built-in-routines.json` beside the access token does not list yet, so a routine you delete is not added again and one listed is left as it is.
The weekly harness review judges last week's change from the replay results of the newest `~/.cache/omp-harness-review/<date>-review.md`, proposes exactly one harness change as a decision for the user, and forbids editing, committing, or pushing in any repository and running `model-replay.ts run` or `judge`; see [Worker model replay](token-cost.md#worker-model-replay).
The nightly memory dreaming only proposes merges, deletions, and rewrites of project memory, and applies the picked items in one all-or-nothing `project_memory` batch after reading the index again.

## The runner

`src/server/routine-runner.ts` runs on a 60 s tick in `src/server/loops.ts`, whether or not a page is connected, and only on the server that owns routines; see [One server runs the unattended work](#one-server-runs-the-unattended-work).
Ticks and **Run now** claims share one `SerialLane`: a tick that finds the lane busy is skipped, and a **Run now** waits its turn.
A tick starts nothing unless the Mac is fully awake, by `fullyAwake` in `src/full-wake.ts`, which reads the system capabilities `pmset -g systemstate` prints: a dark wake, the few seconds of Power Nap or network maintenance the Mac wakes for while asleep, lacks Graphics.
A run started in a dark wake stalled until the next full wake, and a command's time limit ran out meanwhile.
Off macOS, or when `pmset` fails, the Mac counts as fully awake.
**Run now** does not wait, since someone asked.
Each tick at a full wake does three things, in order:

1. It starts the sessions on the command reports held since a command ended outside a full wake.
2. It claims each due slot: it saves a new queued run before it starts anything.
   Its prompt, from `runText`, is the routine's prompt, then the trigger events fenced as data.
   The run records `started` with the session's id; a start that fails, such as one refused for untrusted project code, goes to the run's errors, and the next run tries again.
   The routine runner neither tracks nor ends the session, so routines hold no slot cap of their own.
   A command starts through the runner's `exec`, `runShell` in `src/proc.ts`, in the routine's Workspace, and the drain does not wait for it, so a tick never blocks for minutes.
   `runShell` runs `/bin/sh -c` with stderr merged into stdout, keeps the last 64 KB of output, and stops the command after 10 minutes of awake time.
   The `routines` message leaves that output out, as `listedRoutines` in `src/routines.ts` empties it, since only the Routines page reads it; the page reads the output of the run it shows from `GET /api/routines/output?id=<id>&at=<at>` in `src/server/routine-routes.ts`, as `{ output, reply }`: `reply` is the closing reply of the session the run started, read with `LiveSessions.lastReply`, so the run report can show how the session ended.
   When the command ends, the runner writes its exit code, output, times, and `slept` to the run; a non-zero exit, a stop, or a failed spawn also goes to the run's errors.
   It then starts a session on the command's report, `commandReport`: the command, its result, how long the Mac slept, and its output fenced as data, under the command task's `prompt` when it has one.
   A command task with `post: "failures"` skips that session, and holds nothing for a full wake, when it exited with code 0; see [Command routines can post only their failures](../decisions/2026-11-04-command-routines-can-post-only-failures.md).
   With `post: "changes"` it skips it only when it exited 0 with the same output as the routine's newest earlier run that exited, so a command acts as a cheap gate before a session's model turn.
   That start waits for a full wake, since the session would stall in a dark wake; it waits in memory, so a server that stops first never starts it, though the run keeps the output.
Stopping the server stops every running command, right before it exits, so the result of a command it stopped is never saved as a time-limit stop.
A run saves its command as `running` before the command starts, then as `exited`, `stopped`, or `failed` when it ends.
No command resumes after a restart: the server that owns routines turns each run still saved as `running` into `stopped` by the dashboard, with that error, when it starts or takes over (`RoutineRunner.recover`).

A `routine` socket message carries one change: `save`, `remove`, `enable`, or `run-now`, which claims a slot now, whatever the schedules, and drains it.
Every socket hears the routines after each change and each step of a run as a `routines` message on the roster topic, also sent when a socket opens.
Its `held` is why the queued runs wait to start, sent only by the owner, else `null`; a routine whose runs include a queued one shows it in place of **Running…**.

## Triggers

- **Pull requests**: each pull request of a repository GitHub answered for whose move is yours, by that move as `moveOf` reads it with the sessions on it, as the bell reads it; scope `pull-request:<owner/repo>`.
  A pull request is new when its move becomes yours or changes to another of yours, so a draft, checks still running, or a session at work on it, such as a routine session pushing a fix, fires nothing until it ends in a move of yours.
- **Slack**: each conversation's newest message that waits on you, by Slack's id for it; scope `slack`.
  While Slack is signed out, the check forgets the scope, so the first answer after signing in sets a new baseline and fires nothing for messages already waiting.

`TriggerWatch` keeps the ids of each scope's last answer in memory, and keeps the ids it had not seen as news until the `Dashboard` takes them once the check ends, so the sources of one check start one run of a routine.
A scope's first answer since the server started only sets what it knows, so a restart, or what happened while the dashboard was stopped, starts nothing; a scope whose check failed keeps what it knew.
Every server learns its sightings, but only the server that owns routines fires them; another drops its news, and a server that takes over routines forgets what it learned before, so its next answers set a new baseline and a takeover fires nothing old.

`RoutineRunner.fire` claims one run of each routine that watches a kind of the news, holding the first 10 of those events the check listed, then drains when the Mac is fully awake, in the same `SerialLane` as ticks and **Run now**.
Otherwise the runs stay queued for the next tick at a full wake, and news for a routine whose triggered run is still queued joins that run, up to 10 events, through `RoutinesFile.addTriggerEvents`, so a night of dark wakes starts one run.
A run is keyed by its time, so a claim lands at least a millisecond after the routine's newest run.

## Webhooks

A `webhook` trigger's token is its only credential: `POST /api/routines/<id>/hook/<token>` needs no access token, and `tokenMatches` compares it in constant time.
The route answers only at the loopback address, so Phone access's tailnet address cannot reach it.
The `save_routine` tool keeps the stored token or makes one, so an agent never picks it.
`RoutineRunner.hook` claims a run of that routine only, as `fire` claims one, so a call while its triggered run is still queued joins that run.

## One server runs the unattended work

Servers on different ports share `~/.config/omp-agents`: your app and a smoke run, say.
Routines, the sport inbox, the daily sweep of omp's isolation sandboxes, and the idle stop of sessions' processes write that directory or omp's, or end processes, without anyone asking, so one server at a time runs them.
`OwnerLock` in `templates/omp/agent/extensions/github/owner-lock.ts` decides which, with `server.lock`, a file that holds `{pid, port}` of the owner.
A server creates it whole through a draft file and a hard link, so a reader never sees half of it.
Taking over a dead or invalid owner holds a short ownership lock at `<path>.reap` and rereads the original file before removal, so competing reclaimers cannot remove a new owner's lock.
The same mechanism recovers a crashed reclaimer's lock.
A process id that another program reused keeps the lock held; delete `server.lock` to release it.
At startup a server that does not own the lock logs once which port does, and the minute tick tries again.
On a takeover the server logs it, reads `routines.json` again, since the previous owner kept saving it, fails the runs left sending a prompt or running a command and the scheduled sends left sending, and drains the sport inbox.
A server that exits normally deletes its lock.
The servers that do not own it still serve their pages, start sessions, and take what you do in them, such as editing a routine, **Run now**, or a process's **Stop**; only the minute tick's routines, scheduled sends, and isolation sweep, the runs the routines' triggers start, the sport inbox, the end inbox's requests for sessions started in a terminal, and the process sample's idle and gone-session stops are left to the owner.
Each server keeps its own copy of `routines.json` in memory and saves whole, so the last server you edited in wins until the owner changes.
`scheduled.json` is the exception: `ScheduledFile` is a `shared` `ReducerFile`, so a send added on any server reaches the owner and only one process can claim it.
Each mutation holds an `OwnerLock` at `<path>.lock` across reload, reduction, and the immediate JSON replacement, so independent server processes keep one another's changes.
A failed shared write rejects the mutation, retains the dirty value and its lock, and releases ownership only after a later flush succeeds or the process exits.
Other processes wait at most five seconds for a mutation lock, then reject rather than write without ownership.

## Isolation sandboxes

omp runs a subagent's isolated task in a sandbox under `~/.omp/wt` (`getWorktreesDir`, which `OMP_WORKTREE_DIR` moves): a directory named after the repository and the task, which holds the owner marker `.omp-isolation-owner.json`, naming the omp process and its start time, and the task's checkout.
In a native sandbox the checkout is `m`, `merged` in older sandboxes, a full copy of the repository with its own `.git`.
When omp finds ovnfs, the sandbox holds instead the record `.omp-ovnfs-checkout.json`, naming the ovnfs command and the checkout its daemon serves in a folder outside the sandbox.
omp removes a sandbox when its task ends, but one whose omp exited first stays, often gigabytes, and `omp worktree clear` removes those without looking at their changes.
`IsolationSweep` in `src/server/isolation-sweep.ts` removes them more carefully, once a day: the owner's minute tick starts a sweep when none ran for 24 hours, the first one a minute after the server starts or takes over, and does not wait for it, since it runs `git status` in every sandbox, four at a time.
A directory without the marker, such as a pull request's checkout, is no sandbox, and the sweep leaves it alone.
A sandbox stays while omp's `hasLiveIsolationOwner` says its process runs: a process id that is gone, or that another process now holds with a different start time, has exited.
It stays while a live session, idle or waiting ones included, or the server runs in it or in its ovnfs checkout, by `Worktrees.inUse`; while its checkout has a tracked change or an untracked file, by `git status --porcelain --untracked-files=all`; and while its checkout is a linked worktree that Git locked.
It also stays when the sweep cannot read it: a marker that names no process, a checkout that is not a Git checkout of its own, or a git call that fails, such as a `git status` that takes over two minutes.
An ovnfs sandbox stays as unreadable when the sweep cannot locate its checkout: a record it cannot read, no running daemon for the record's command, or a daemon that does not answer, since the sweep asks only a running daemon and never starts one.
Commits that no remote has do not keep a sandbox, since the copy carries every local branch of the repository it copies, so nearly every sandbox has some, and the repository the task ran from keeps those branches.
A commit the task itself made, which its omp exited before bringing back, goes with the sandbox, as with `omp worktree clear`.
A sandbox with the marker but no checkout, left by an omp that exited while it made one, holds nothing of a task and goes, as does an ovnfs sandbox whose running daemon no longer lists its checkout, without any request to ovnfs.
Just before it removes one, the sweep asks again whether an omp owns it, since a task run again takes the same directory; then it runs omp's teardown in the order of `omp worktree clear`: it stops a retained native mount as omp's private `stopRetainedMount` does, and for an ovnfs checkout the sweep sends `rm` to the daemon it judged it on, first for the baseline checkout the record names, if any, then for the checkout name it judged, which deletes their files and never starts a daemon.
A checkout that daemon reports already gone counts as removed, and a daemon that stopped meanwhile fails the teardown.
Then it renames the sandbox with the suffix `.omp-agents-removing` and deletes it, so the next sweep finishes a removal cut short instead of reading half a sandbox.
A teardown that fails keeps its sandbox.
Each sweep logs one line with how many sandboxes it removed and kept, by reason, and one more for each it could not read or remove.
Storage shares this instance for a read-only `preview()` that measures removable sandboxes and those kept only for changes, and `remove(paths, { discardChanges })` that rechecks each sandbox because the confirmed preview may be old; only `discardChanges` lets a changed one go, and the unattended sweep never sets it.
An ovnfs sandbox whose checkout its daemon still serves gets no size in the preview, since its folder holds only the record and ovnfs cannot say what removing the checkout frees.
Each operation takes one `Worktrees.inUse` snapshot; the unattended sweep judges each sandbox once, then rechecks ownership immediately before removal.
Preview, manual removal, and the unattended sweep share a single-flight guard.
Manual removal accepts only direct directory children of omp's sandbox root, never symlinks, and the preview does not finish interrupted removals.
