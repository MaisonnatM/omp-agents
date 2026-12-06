# Scheduled sends

A target is `{ kind: "message", sessionId, text }`, `{ kind: "start", request }`, where `request` is the `NewSessionRequest` that the new-session draft's **Start session** would send, without images, or `{ kind: "continue", sessionId, provider, cause }`, which only the server schedules, below.
The page resolves a plan window's reset to a time before it sends the change: `at` is the window's `resetsAt` plus `RESET_MARGIN_MS`, one minute, and `reset` only names the window for the lists.
Either way the runner first claims the send and writes `sending` to the file at once, so a second tick or another server never sends it twice.
Claiming holds the shared file's ownership lock across the read, state change, and successful replacement.
A persistence failure rejects `sendNow` before it reaches a session or starts one.
The failed write stays dirty and keeps its lock until a later flush succeeds.
A send that a stopped server left `sending` may have reached its session, so the owner fails it at its start or takeover (`ScheduledRunner.recover`) rather than sending it again.
`update` is the scheduled-session page's save: it replaces a waiting or failed send's time and target in place, keeps its `createdAt`, sets it waiting again, and, like `take`, refuses one under way or gone, so the page never believes an edit saved.
`PullRequestWatches` in `src/server/pull-request-watches.ts` wakes an agent that waits on a pull request instead of letting it poll: `join` gives the same sessions the host tool `watch_pull_request`, which takes the pull request's `url`, `ready: true` to also wake when it becomes ready to merge, and, to end a watch, `stop: true`.
A wake comes only for a change the session must act on, measured from `seen`, the state it last knew: checks turning `failing`, more unresolved review threads, the review decision turning `changes-requested`, or, for a `ready` watch, checks `passing` or `none` with an `approved` review; checks passing, an approval, resolved threads, checks going back to `pending` after a push, and a draft flag only update `seen`.
Such a change wakes only once a list at least `CHANGE_HOLD_MS`, a minute, after the first one that showed it still shows it, so a check that fails and passes again wakes nothing; the owner keeps when each hold started in memory, and the wake names every net change since `seen`.
A merge wakes and ends the watch, and so does a pull request that leaves the answered list after it was seen, which the list's searches read as closed; one the list never held ends with a wake after `UNLISTED_GRACE_MS`, ten minutes, since only the user's own open pull requests and those asking for their review, in a workspace's repository, are listed.

`src/server/auto-continue.ts` schedules a `{ kind: "continue", sessionId, provider, cause }` send when a dashboard session's `turn-ended` carries a `failure` ([Dashboard sessions](dashboard-sessions.md)); the runner delivers it as the message `continue`.
Otherwise, an account with nothing used up being one that could serve now, it waits the error's own retry hint plus the margin, with `reset` `<provider> limit`, and with neither one hour, `UNKNOWN_RESET_WAIT_MS`, with `reset` `null`, which the page words as an unknown reset; a failed `omp usage` run counts as no window.
A transient fault schedules its continue at once, with `reset` `null`, after the next wait of `TRANSIENT_RETRY_WAITS_MS`, 1, 2, 4, 8, then 16 minutes, by how many transient faults in a row the session's retries already followed; the sixth schedules nothing and starts the count over, so the session stays idle.
`AutoContinue` keeps that count per session id in memory, so a restart starts it over too.
A turn that ends without a failure or on a usage limit, an `edit-prompt`, and `#endLive` clear it, while `turn-started` leaves it, so the turn a retry starts and fails again waits longer.
`applyScheduled` takes the server's `ContinueChange`s: `continue` replaces the waiting or failed continue of its session, and `drop-continue` drops it; both leave one under way, which may already have reached the session.
The socket's `schedule` parser refuses a page's `add` or `update` of a continue, while `scheduled.json` keeps them.
`AutoContinue.turnStarted` runs on the session's `turn-started`, which `DashboardSession` emits at each main-agent `agent_start` whoever prompted: the page or a scheduled message.
`AutoContinue.held` reads the hold from the schedule alone: a session is held while `scheduled.json` has a continue for it that waits or is under way.
`limited` saves the continue from the provider's error before its usage read starts, so the session is held through the read and across a restart during it.
A continue that failed never goes on its own, so it holds nothing, while the row stays for **Try again** or **Dismiss**.
So a session the server attached to after a restart is still held while its continue waits.
The cleanup after a merge reads a session's real `status` and its `occupied`: a turn runs or waits on a question (`occupiedBy` in `src/server/auto-continue.ts`), or `AutoContinue` holds it.
