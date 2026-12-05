# Notifications

`src/server/notices.ts` owns the bell's notices: what the last checks found, the status of each update a page started, and which notices the user saw, read, or cleared, which it keeps in `notices.json` beside the access token.
Each kind has its own check, and `src/server/loops.ts` runs six of them.
The update check (`UPDATE_KINDS`) runs at startup and every six hours, whether or not a page is connected, and again after each update that succeeds.
The activity check (`ACTIVITY_KINDS`) runs every two minutes while a socket listens, or on the owner while an enabled routine has a Slack or pull request trigger ([Triggers](routines.md#triggers)) or a session watches a pull request ([Scheduled sends](scheduled-sends.md)), and when a socket opens unless it ran since the last tick that found none.
The provider check (`PROVIDER_KINDS`) runs after each `omp usage` run of the usage tick, every minute while a socket listens, and when a socket opens unless it succeeded since the last tick that found none; a continue's own run skips it ([Plan quota](plan-quota.md)).
The dashboard check (`DASHBOARD_KINDS`) runs at startup and every five minutes, whether or not a page is connected: `SelfUpdate.newCommits` fetches the branch the server runs from origin and counts the commits past the running one.
The stopped check (`STOPPED_KINDS`) runs at startup once the session files are listed, on the minute tick, and each time the sessions that stopped mid-turn change ([Dashboard sessions](dashboard-sessions.md)).
The heartbeat check (`HEALTH_KINDS`) runs on the server that owns the unattended work, at startup and on the daily tick ([Routine heartbeat](routines.md#routine-heartbeat)).
The private check (`PRIVATE_KINDS`) runs each time the process watch's list of private sessions about to be deleted changes ([The idle session stop](session-processes.md#the-idle-session-stop)).
The project check (`PROJECT_DONE_KINDS`) runs at startup and on each push of the project list, which `Broadcasts.pushList` reports through `onListPush` whatever changed it: a page, an agent's inbox, a sync, or a take-over.

- `latestOmp` in `src/omp/release.ts` asks `getLatestRelease` in `pi-coding-agent/src/cli/update-cli.ts` for the newest release on omp's `update.channel`, unless `startup.checkUpdate` is off.
  `installedOmp` reads the version from the installed package's `package.json` on each check, so the check is right after an update, before a restart.
- `findModelUpdates` in `src/omp/model-updates.ts` reads the global `modelRoles` and `retry.fallbackChains` entries with `resolveSelector`, and keeps the listed models that `classifyModel` in `pi-catalog/src/identity/index.ts` places in an Anthropic or OpenAI family with a revision.
  A model's line is its provider, its family, and its id with the version masked, so `claude-opus-5-5` and `claude-opus-5-6` share one.
  It offers the newest revision of each line that a connected provider lists, and leaves dated snapshots out.
- The pull requests come from `loadPullRequests` in `src/pull-requests.ts` over the known workspaces that still exist, through the pull request list's 90-second cache, so the page's polls and the check share one query.
  `moveOf` in `src/shared/moves.ts` picks each one's move, with `agentOn` over the roster, and a move in `YOUR_MOVES` is a notice.
- `waitingOnYou` in `src/slack-messages.ts` calls Slack's Web API with omp's Slack MCP sign-in through `integrationFetch("slack")`, since the MCP server's search answers in Markdown and Slack's `search.messages` needs a scope the sign-in lacks.
  `auth.test` names the user, and two `assistant.search.context` searches over the last three days, newest first, read the direct and group messages (`im,mpim`) and the channel messages that mention them (`<@ID>`), each up to five pages of 20 through `next_cursor`.
  A conversation gives one notice for the messages after the user's last one there; the user's own messages, bots, Slack's system messages, and empty ones count for nothing.
  `slackText` turns Slack's markup into plain text.
  `users.info` gives each author's 72-pixel profile picture as the notice's `avatarUrl`, which the page's `img-src` allows from `avatars.slack-edge.com`, `secure.gravatar.com`, and `a.slack-edge.com`; a lookup that fails leaves it `null`, and the page shows the initial.
  Without a Slack sign-in, which `integrationSignedIn("slack")` reads, the check finds nothing.
- The plan notices come from the plans of the last `omp usage` run, which `Broadcasts.refreshUsage` answers with, one per window whose `exhausted` is set; when that run failed, the check fails too and keeps its notices.
- `readCreditRuns` in `src/omp/stats.ts` reads, in order, each provider's failures over the last day since its last request that worked, an aborted request counting as neither.
  `creditRuns` starts a run at the first of them that omp's `isBillingCapUsageLimit` calls a billing cap, such as a 402 for credits, DeepSeek's `Insufficient Balance`, OpenRouter's `Insufficient credits`, or a monthly spend limit, or that carries Anthropic's 400 `credit balance is too low`, which stock omp misses until `patches/omp-19.4.3-credit-balance-fallback.patch` lands.
  The database keeps only the error's text, so a `402` in it stands for the status.
  Cursor's plan window, whose error says its `usage limits will reset` when the monthly cycle ends, is not a billing cap, even though omp's test matches it for naming a Spend Limit; the plan notices cover it.
  The run counts each billing cap after it, and the provider's next request that worked ends it; another error, such as a per-minute throttle or a rate limit, neither starts nor ends a run.
  A provider with a run open is a notice, headed `Out of credit:` and the provider's footer name, and the footer's row for a name-only provider turns red; see [Plan quota](plan-quota.md).
- The stopped notice lists `InterruptedSessions.midTurn`, the interrupted dashboard sessions whose turn ran when they stopped, each with its listed session file's title and `cwdDisplay`, `null` without a listed file; none gives no notice.
  `presentNotice` names each as the sidebar names a past session: its title, else its folder's name, else **Untitled session**.
  Its **Continue all** sends the sidebar's `resume-all` with the notice's session ids; the socket handler resumes them in turn and sends the first cut-off turn's `continue` at once and each next one `CONTINUE_ALL_GAP_MS` (20 s) later.
- The heartbeat notice lists `erroredRuns` in `src/routine-health.ts`, the routine runs that errored, oldest first; none gives no notice.
  `presentNotice` heads it **N routine runs errored**, lists each routine's name, and links to the first routine's open row.
- The **Keep rebased** notice lists `KeepRebased.stops` in `src/server/keep-rebased.ts`, each rebase it stopped, one notice each, dated when it stopped; see [Keep rebased](keep-rebased.md).
  `presentNotice` heads it **Keep rebased stopped** with the pull request's number, names a conflict's files or why it failed, and links to the pull request.
  It is checked after each change to the switch or the stops, and at the server's start.
- The private notice lists the private sessions the idle session stop deletes within five minutes, one notice each; `presentNotice` heads it with the session's title and when it is deleted, and links to the session.
- The set-aside notice lists the agents' changes a module's inbox set aside since the server started, malformed or refused, the newest `MAX_SET_ASIDES`, one notice each: `JsonInboxDir` calls `InboxOptions.onSetAside` once a file is renamed `.invalid`, and the dashboard keeps its module, `~`-shortened path, reason, and the `projectId` it names, then checks `SET_ASIDE_KINDS`.
- The project notice lists each open project whose **Notify when done** is on (`notifyWhenDone`) and whose plan has steps, every one done as `planProgress` counts them, one notice each, from `doneProjectsOf`; `presentNotice` heads it **Project “name” is done**, links to the project, and toasts until dismissed.
  A step reopened takes it away, and ticking it again brings it back as news once its marks have lapsed.

A check that fails keeps what the last one found for its kind, and the marks for it, and logs each distinct error once.
A repository GitHub did not answer for keeps its pull requests' notices the same way.
A notice whose update runs or ran stays after a check stops finding it, so the page shows how the update ended.
A notice's id names what it is about, so it is a new notice when that changes, even after the user cleared the last one: `omp:<latest>`, `model:<provider>/<from>><to>`, `dashboard:<running commit>`, `pull-request:<owner>/<repo>#<number>:<move>`, `slack:<channel>:<ts>` of the newest message, `plan:<provider>/<account>:<limit id>`, `credits:<provider>`, `stopped:<session ids>`, sorted and joined with commas, `routine-health:<routine id>@<run>:<why>` for each run it lists, joined with commas, `rebase-stopped:<owner>/<repo>#<number>:<head>:<base>` with the commits the rebase stopped on, `private-deleting:<session id>:<deletion time>`, `set-aside:<file>:<time>`, or `project-done:<project id>`.
The dashboard notice names the running commit rather than origin's, so new commits raise its count instead of toasting again, and only a restart onto another commit makes a new one.
A stopped notice that only lists fewer sessions than the one it replaces takes that one's seen, read, and cleared marks (`#carryStoppedMarks`), so a session that runs again does not toast the rest again, while a session that stops makes news.
A plan notice's id leaves out the reset time, which a provider may report a little differently on each run, and a credits notice's leaves out its first failure, which moves once that failure is older than the day the check reads; the window's reset or a request that works ends the notice, and the next time it comes after its marks lapse is news.
A Slack notice dates from its message, and a credits notice from the first failure the check reads.
A pull request notice dates from the check that found it, since the pull request's last update on GitHub may predate the move, except on its repository's first answer since startup, which dates each from that update, so a workspace found later or a repository GitHub answers again does not bring old pull requests as news.
The marks of a notice the checks stop finding last ten minutes, so a pull request whose checks run again, which leaves **Ready to merge** for a moment, keeps its marks, and one that comes back later is news again.
Each notice carries its scope when its check finds it, its kind or a pull request's `owner/repo`, and a check answers for the scopes it looked at, never by reading ids back.
`notices.json` keeps each marked notice's scope under `scopes`, so a restarted server forgets the marks of a notice that is gone from an answered scope; a mark from a file without `scopes` stays until its notice is found again.

A `notice` socket message carries `{ ids, op }`, with `op` one of `update`, `seen`, `read`, and `clear`.
`update` runs on update notices and marks them seen and read.
Every socket hears the list as a `notices` message on the roster topic after each change, also sent when a socket opens.
`update` on omp runs `omp update` through `ompCommand` and succeeds when omp exits 0 and the version on disk is at least the notice's release; otherwise it fails with omp's last line of output, such as Nix's.
The server keeps the omp modules it loaded until it restarts, and `src/omp/modules.ts` names any export the new release dropped at the next start.
`update` on a model calls `upgradeModel` in `src/settings.ts`, which turns `upgradeEdits` into routing edits and writes each with `writeRouting`, under the same lock as a Settings › Models save.
A role or chain entry keeps whatever follows the model in its selector, such as `:high` or `:auto`, and each chain that names the model is written whole.
`update` on omp-agents' own notice calls `SelfUpdate.update`, as [Updating the dashboard](updating-the-dashboard.md) says, and fails with its refusal.
No check follows its success, unlike omp's and a model's: the server restarts and checks at startup, and a fetch run now would still hold `.git`'s lock when that check fetches.

## Session notifications

The Dock badge and the session notifications count on the roster: the server keeps whether each live session waits on you, and each page decides what to show of it.
A row's `status` of `needs-input` says that the session asks something, and its `unread` names the turn it ended since you last looked: when, and the first line of its last reply.
Both transports report the main agent's turn as a `TurnUpdate` from `turnUpdate` in `src/live-session.ts`: `turn-started` at `agent_start`, and `turn-ended` with its last reply and its `failure`, a usage limit or a transient fault, at an `agent_end` that ends the run, not one that hands over to a queued follow-up.
The same `turn-started` cancels a continue the session waits on, and only a `turn-ended` with a failure from a session this server started schedules one ([Scheduled sends](scheduled-sends.md)).
`Dashboard` applies each through `liveUpdateHandler` in `src/server/live-update.ts` and `LiveSessions`, which keeps the unread turns privately by instance id, saved in `unread/<port>.json` beside the access token (`unreadFile` in `src/paths.ts`), adds them to each row in `rows()`, and drops one when its session leaves.
`turn-ended` sets the turn with `turnEnded` and always pushes the roster; `turn-started` reads it with `turnStarted` and pushes the roster only when a turn was unread.
A page sends `{ t: "read", instanceId }` while a pane shows the session's main agent in a focused window, which `LiveSessions.markRead` clears for every page.
A restart keeps them: at startup `reattachAll` in `src/server/start.ts` hands `LiveSessions.restoreUnread` the instance ids of the sessions that survived, which brings back their saved turns and holds the others, which may be terminal sessions', until the first registry listing that works.
A turn that ran when the last server stopped and ended before the next one attached reached no server, so `reattachAll` marks it unread from the end of its session file with `endedTurn` in `src/live-session.ts`, which takes the time of its last message and the reply `turnUpdate` would have chosen; a turn stopped before anything followed its prompt counts at its prompt's time with no reply, as the live path marks an `agent_end` that carries none.
The file also keeps `heardUntil`, the time of its last save: the server saves each turn it hears end at once, so every turn it heard end came no later.
At the first listing, after the session files are indexed, `LiveSessions.restoreListedUnread` leaves the sessions this server started as `reattachAll` settled them, and gives each listed terminal session none while its turn runs, else its session file's last turn when `endedTurn` finds it after the previous server's `heardUntil` and the host reports it idle, else its saved turn, and forgets the saved turns of the sessions the listing leaves out.
A socket that opens before that listing does not list the registry itself, so nothing follows the registry before `reattachAll` and the restore finish, or before the files it reads are indexed.

A row's `turnWaits` says that the main agent's running turn waits on work it started rather than working itself.
`liveUpdateHandler` in `src/server/live-update.ts` hands each main-agent `event` to `LiveSessions.heard`, which feeds `TurnWaits` in `src/server/turn-waits.ts` and `TurnActivity` in `src/server/turn-activity.ts`, and answers whether the row's `turnWaits` or `activity` changed, and the dashboard pushes the roster when it did; `activity` changes at most once per tool call.
`TurnWaits` keeps each turn's tool calls in flight from `tool_execution_start` and `tool_execution_end`: a turn waits while every call in flight is a `wait` or `task` call, keeps that answer between two calls, and stops at its next other call or at any `agent_start` or `agent_end`, since a cut-off call never reports its end.

`useAttention` in `web/use-attention.ts`, over the pure rules in `web/attention.ts`, counts the live sessions that need you for the desktop's badge.
Each session raises at most one alert at a time, for what it waits on: its oldest open question, else a wait with no question relayed, else its unread turn.
`awaitsSubagents` holds back that unread turn while a subagent the session waits on still runs, its turn ended or its `turnWaits` set: the count leaves it out and its alert raises once the subagent stops, unless the session's next turn reads it first.
`attend` keeps an episode per live session: the first roster that shows a session hears its wait and raises nothing, so neither a page that loads nor a terminal session that joins after the socket's first roster raises what already waited.
A wait with no question raises only when it starts after the page saw the session not need you, and a question that follows it in the same wait is the question the host replays after a guest's welcome, so it raises nothing.
A question, by its request id, or an unread turn, by its time, that the page has not heard raises its alert while **Settings › Preferences › Notifications** is on, and stays heard while the session lives, so a question a reconnect replays raises none again.
`attend` marks each alert it raises as a finished turn or not, and `useAttention` drops the turns while **Also when a session finishes a turn** is off; `attend` heard them all the same, so turning it back on raises no turn of before.
An alert carries the hash that opens its session, `#session/<session id>`, from `hashForSession`, so the shell needs nothing of the roster's shapes, and the chosen `NotificationSound`.
While `document.hasFocus()` is false, the alert goes through the bridge to `desktop/attention.ts`, which shows an Electron `Notification` unless its window has focus, as `BrowserWindow.isFocused` tells, and, on its click, shows the window and sets the page's hash to the alert's; it holds each session's latest notification, closing the one before, since Electron drops a click of one nothing references.
The notification is `silent` for `off`, leaves the system's sound for `default`, and otherwise passes the name as `sound`, which macOS looks up among its system sounds.
While the page has focus, it sends no alert, and plays the sound alone through the bridge's `playSound` only when **Play the sound while this window is focused too** is on; Settings' sound picker calls it too as a preview.
`desktop/attention.ts` plays it with `afplay /System/Library/Sounds/<name>.aiff` on macOS and `shell.beep()` for `default` or elsewhere, and accepts only a name in `NOTIFICATION_SOUNDS`, so the page names no path.
