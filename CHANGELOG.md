# What's new in omp-agents

Each update to omp-agents adds a few lines here, newest first, in everyday words.
The dashboard shows the same lines in Settings › What's new.

## 2026-12-02

- When an agent shows before and after screenshots for a change with an open pull request, it now also attaches them to that pull request's description.
- You can now reply in a thread: the speech-bubble button under an agent's reply starts a side session that knows the conversation up to that reply, and opens it in a split to the right.
- A reply with a thread shows how many replies it has and when the last came, such as 1 reply · 5m ago; click it to open the thread again.
- Threads stay out of the sidebar and Past while the session they started from is listed.
- Fixed: on Pull requests, the reviewers' pictures and their `+N` count are no longer cut off on the right.
- Plan usage and memory moved from the bottom of the sidebar to the top right of the window: one button per provider with its lowest figure, and one for memory, each opening its rows.
- The sidebar lists the sessions your routines started in their own Routines section, instead of mixing them into their Workspace and Past.
- Fixed: the dashboard no longer ends your sessions when the Mac runs low on memory, so a session you meant to come back to stays in the live list. It still stops leftover processes and the jobs of idle sessions.
- Fixed: the Past list no longer shows some sessions twice and loses others after the dashboard has been open a while.
- Past no longer lists terminal sessions the dashboard could only watch, once they end.
- The Routines page now lists every Workspace's routines, each with its Workspace's name. The Workspace picker above the list narrows it to one Workspace when you want.
- A routine's editor has a Workspace field, so you can move a routine to another Workspace.
- Behind the scenes: eval runs started side by side no longer wipe each other's test database in the middle of a check.
- A project's page has a new Keep going switch beside Up next.
- With Keep going on, a session whose pull request goes from draft to ready for review takes the next free step of the plan and starts on it.
- The project's log says which step the session took.
- Fixed: the past list no longer shows the same session two or three times when omp carried the conversation into a new file; only the newest copy shows.
- After the dashboard restarts or updates, the past list shows each session's pull requests, /ship stage, and branch within a second instead of after about half a minute, and searching what was said in past sessions works right away.
- The thinking indicator under a working session now takes about a tenth of the page's effort it took, so the dashboard stays smoother while sessions work.
- The thinking indicator's circle now stretches and fades into the infinity sign instead of bending into it, and it pauses while scrolled out of sight.
- With reduced motion on, the thinking indicator's word and a routine's Running… no longer shimmer.
- A past session's page now says why it ended, next to Read-only: ended by you, ended itself, ended after merge, ended when idle, or ended on low memory.
- The sidebar's session search now also finds sessions by what was said in them, not only by their title or folder, so a past session turns up from a word in one of its prompts or replies.
- A session can now re-open a past session: ask it to, by naming the session, and it resumes it and can hand it a message to work on.
- Links to other sessions in an agent's reply now open that session in the dashboard instead of a new tab.
- Past sessions are now ordered, and dated, by their last message, so renaming an old session or another background write no longer jumps it to the top.
- Settings › Worktrees opens about three times faster: it asks git once per repository whether work already landed, instead of once per checkout, and asks GitHub about merged pull requests while it reads the checkouts.
- The Pull requests page no longer stalls for seconds every minute and a half: it shows the list it already has right away and refreshes it from GitHub in the background.
- Settings › Source control opens in a few hundredths of a second after its first visit, since the GitHub sign-in is remembered for a minute.
- Phone access now downloads the dashboard gzipped, about a third of the size, so it opens faster on a phone after each update.
- A repository whose checks run long can now give the land tool more time: `checkMinutes` in its `.omp/land.json` replaces the 10-minute limit on each check.
- A pull request's menu now has a Merge when approved switch: the dashboard merges it once someone approves it and its checks pass.
- A merge through the dashboard now ticks the project plan step it finishes, with a line in the project's log.
- Ship can now run on autopilot: say "ship autopilot" or "ship it all" and it reviews the change, applies the fixes the reviewers recommend, puts the pull request live and merges it once it is green, without asking at each step. It still stops to ask before a force push, a risky change, a used-up fix budget or a failed browser proof.
- Behind the scenes: agents are now stopped from rewriting a single file with `sed -i`, `perl -pi` or a small script, and pointed to the edit tool, which checks the change against the file first.
- Behind the scenes: code reviewers now read a change one file at a time instead of printing the whole diff, which keeps reviews cheaper.
- Behind the scenes: the agent rules now remind agents to wait for each file selection when committing, and to give helpers the full worktree path.
- Getting started now explains how to run omp-agents on Windows through WSL, the Linux that Windows ships.
- Titles across the dashboard now use a lighter medium weight, for a calmer look.
- Sport section labels, the workout timer, file badges and shortcut keys no longer shout in spaced-out capitals.
- Update notices in Notifications now show a plain grey refresh icon instead of a purple sparkle tile.
- Progress bars and the jump-to-latest button move faster, and the button now leaves faster than it arrives.
- Behind the scenes: agents now follow a written list of design rules for the dashboard, and a check stops the most common look-alike AI styling before it ships.
- When an update does not start in time, Update dashboard now quotes the last line the new version printed, so you can see where it stalled.
- The composer's `@` menu offers Projects in place of People: picking one tells the agent which project you mean, and its chip in the message opens the project.
- Behind the scenes: agents now chain several dependent tool calls in one code step, so long sessions spend less of their context on in-between results.
- A session in a project now claims a plan step before it starts it, so a session you tell to continue picks a step no other session works on.
- Up next on a project's page skips steps a running session already works on, so Start session there no longer doubles up.
- Ending a session frees the plan steps it claimed and left unfinished, and the other sessions hear that they are free again.
- Projects can belong to a Workspace: the Projects page and the sidebar show the selected Workspace's projects, and a project's page lets you change its Workspace.
- You can delete a project. A new project you leave untouched is deleted for you.
- Starting a session on plan steps marks those steps with that session, so the plan shows who works on what.
- The Projects page has a search field, and a dot marks projects with new log lines since you last opened them.
- A project's sessions show their branch and Linear issues next to their pull requests.
- A routine can join a project: each run's session joins it.
- Undoing a removed step puts it back where it was.
- When the dashboard refuses a change an agent made to a project, the bell tells you and the project's log says why.
- Agents get the full project brief only when the goal, plan or decisions change, and a short note for ticks and new log lines, so they use less of their context. A project keeps its last 500 log lines.

## 2026-12-01

- omp-agents now targets omp 19.4.0: its checks run on it, and the five omp patches are ported to it.
- The Overview's **Sources** now also lists the pull requests, issues, and commits a session opened by number (`pr://42`, `gh pr view 42`, `gh api`), the Linear, Sentry, and Slack items it read or listed by ID or search, and the pages a web search cited. The session's own pull requests stay in the **PRs** tab, and a Linear issue it creates or edits is not a source.
- **New session** is back at the top of the left sidebar, above Notifications. It names the selected workspace, like before.
- Workspace folders in the sidebar list only live sessions again. Ended and interrupted sessions open read-only, so they stay in **Past**.

## 2026-11-30

- The Board is gone. The left sidebar always lists your sessions, and **Pull requests** is back in it. Routines have their own **Routines** page in the sidebar, and a routine's run links to the session it started.
- Each routine run now starts a new session in the routine's Workspace, on the routine's model, effort, and skill, instead of posting to the Board; a run no longer replies on an earlier run's session.
- The home is the sessions list again. A **Sessions | Board** switch at the top of the left sidebar opens the Board when you want it.
- Opening a Board message works like an inbox: the messages shrink to a narrow list on the left, one line each (title, state, age), the agent's conversation with the reply box under it fills the middle, and **Thread**, **Overview**, **Diffs** and the other tabs sit in a panel on the right.
- A Board reply that starts with "Merge on main" now merges even when it asks for more, such as "Merge on main, then update the dashboard": the Board merges the branch, then the same agent takes the rest.
- A Board thread whose agent answered now shows **Needs you** in amber instead of **Done**; **Merged** and **Closed** still mark a finished thread.
- A pull request whose checks wait for someone to approve them no longer shows **Fix CI**; it shows its checks as still running.
- You can start a routine from a script or another program on this computer: tick "When its webhook is called" and send a request to the address the routine shows.
- You can copy a routine's webhook address, or regenerate it so the old one stops working.
- New Board tasks no longer have **Add outcomes**: the "Done when" checklist is gone, and a session finishes a Board task without reporting on each outcome.
- You can turn on Nightly memory dreaming in the Routines tab: each night it suggests which project memories to merge, fix, remove or add from the day's work.
- Nightly memory dreaming changes nothing until you pick its suggestions, such as Go all or Do 1 and 3.
- The playground address a Board session gives keeps working after the session ends, whatever the session named its dev server: the Board now keeps every server the session left listening on a port, not only one started with **Start dev server**.
- Settings no longer fails with "omp cannot load its settings" when your omp config still holds a setting a newer omp removed.
- Settings › Resources now shows the memory Activity Monitor shows. It no longer counts memory a process already gave back, which made merge checks and a freshly started dashboard look several gigabytes bigger than they were.
- Settings › Resources shows a merge's checks on their own **Land checks** row, so **Dashboard server** shows only the server's own memory.
- A merge's checks wait for a free heavy slot and run tests on 6 workers, so they no longer pile up on other test runs and fill memory.
- The filter icon on the Board's **Not done** button is now the same size as the other header icons.
- Before an agent sends a GitHub review (`gh pr review`), it now asks you to approve, like it does before putting a PR live.
- The Pull requests page now reads a repository from GitHub a second time before showing a red "Cannot read" line, and that line has a Retry button.
- Agents now build HTML artifacts with the UI SDK component library, so pages in the Artifacts tab get ready-made buttons, tabs, tables and dialogs instead of hand-made ones.
- Agents now follow one UI rule everywhere: apps, prototypes and HTML pages use the UI SDK component library, pinned to one version, instead of hand-made components.
- Behind the scenes: the dashboard and desktop app run on newer versions of their libraries, including Electron 45, for their bug fixes.
- Agents working on omp-agents stop looking for screen code in a `src` folder under `web/`: the repository guide now says `web/` has none.
- A Board task with a branch can run a playground, its branch's dev server, which keeps running after the session ends until the Board merges the branch on main.
- The playground shows as one green localhost link under the task in its thread and in the main message list; Restart and Stop show when you point at it.
- Start playground sits in the task message's toolbar, and a stopped playground shows nothing.
- When a Board session that started a dev server with Start dev server ends, its dev server keeps running as the task's playground, on the same address.
- The command menu has Open playground while a thread shows a running one.
- When memory runs short, the dashboard now stops every idle dev server and job at once, instead of one per check, so new Board sessions stop waiting for memory sooner.
- A Workspace's quick links now sit in the Board's header, beside search, instead of a row of their own under the tabs.
- A **Not done** filter in the Board's header lists only the messages not done yet, with how many there are; click it again to see them all.
- Replying on a done Board task now resumes its session even while memory pressure holds new work back: reopened Board tasks start one at a time, and new Board tasks still wait.
- The dashboard log now notes when Board tasks start waiting on memory pressure and when that wait ends, with how long it lasted and which Board tasks were waiting.
- Agents shipping a pull request are no longer turned away after running checks such as actionlint, pre-commit, prettier --check, or a task check: those now count as proof the change works.
- New Board sessions in omp-agents start about 3 seconds sooner: the two dependency installs of a fresh worktree now run at the same time.
- An agent that records a ship step while its check is still running is now told to wait for the result, instead of being told it ran no check at all.
- A `.omp/land.json` `setup` entry can now be a list of commands that run at the same time, as `checks` entries already can.
- New `/skill:linear-craft` in this repository: it reviews a screen, a feature, or a plan against Linear's design lessons and lists numbered findings you can pick to fix, without changing anything itself.
- The weekly token cost report now counts cache writes after a stalled Anthropic stream as "retry after stall", apart from real idle gaps.
- A routine now stays in the Workspace whose Routines tab made it: its editor no longer lets you pick another Workspace.
- Add to every new Workspace is gone: routines are no longer copied into each Workspace, and the copies you already have stay as ordinary routines.
- A routine run that stops without closing its Board task now gets one reminder to close it, so fewer tasks sit on **Waiting for your reply**.
- A Board task waiting on you now has a **Dismiss** button beside it, which closes it and ends its session.
- On the Board, each Workspace in the sidebar shows how many of its sessions are running, with a spinner beside its count.
- Each Board message now shows how it ended, Done, Merged or Closed, next to its replies, and chips for the pull requests and Linear tickets its sessions worked on.
- Agents that change how a screen looks must now show a screenshot before and after the change, in their reply and in the Board thread.
- Merge on main no longer fails on a busy Mac: each test now gets 20 seconds instead of 5 before it counts as failed.
- With omp 19.3.0, questions a session asks you together still come as one card, and your answers go back in one go.
- Settings › Extensions no longer shows a **Read user sources** switch for other tools: omp 19.3.0 reads only their project files.
- Behind the scenes: omp-agents is now tested with omp 19.3.0, and its fixes to omp target it.

## 2026-11-29

- Going back to a session you opened recently shows its conversation at once, instead of a blank pane while it reloads.
- Pull requests, their Code tab, a session's Diffs tab and Settings › Decisions show what you saw last time at once, then refresh it.
- A pull request you open shows its title and author right away while GitHub answers.
- Renaming a session now takes effect as soon as you press Enter; if saving fails, the old name comes back with a message.
- Session rows now say who needs you: amber when a session asks you something, blue for a finished turn you have not read, a quiet pulsing dot while it works, and no dot once you have read it.
- A finished session's dot now reads "ready for review", and session chips, pull request rows and the command palette show the same dots as the sidebar.
- The Code tab of a pull request groups files under Changes, Tests and Generated, with generated files folded.
- Line counts in a pull request's header and a session's Diffs tab now count only real code, leaving out tests, lockfiles and generated files; hover to see the full counts.
- A session's Diffs tab lists files in the same reading order as a pull request's Code tab.
- A queued merge shows a still Queued badge instead of blinking.
- Menus and popovers now grow out of the button that opened them.
- Tooltips wait a little longer before the first one shows, then open at once as you move to the next button.
- Pickers such as Labels, Reviewers and branches list what is already chosen first; an item you tick stays in place until you reopen the list.
- Close thread, Close composer, Back to the files and the pull request Code toolbar buttons now have tooltips.
- The model menu shows the shortcut that cycles the thinking level.
- The sidebar toggle's icon now fades between open and closed.
- The new-session box starts taller, and Send later now sits in a small menu next to Start session.
- Nothing blinks while it waits on you anymore: an extension waiting for your approval and a queued routine run now stay still, and a compacting session shows a spinner instead of a pulse.
- Behind the scenes: the dashboard's background colours are now worked out from a few theme colours, so changing the theme is a one-place edit.
- Fixed: screenshots an agent shows in a Board thread no longer turn into their caption later; the dashboard keeps its own copy of each one when the message arrives, so a later round cleaning up its files no longer breaks them.
- A commit that edits or deletes an existing test without a `test-change:` line now fails at once, instead of when the Board task is marked done or merged.
- Fixed: marking a Board task done a second time now says it changed nothing, instead of repeating "Board task #N is done." as an error that read like success.
- Fixed: a reply you send on a Board task while its merge runs no longer shows "Starting a session…" for minutes; the card says "Merging board/N, then starting a session…" until the merge ends and the session starts.
- After you reply "Merge on main" on a Board task, its thread and its card show "Merging board/N…" until the merge passes or fails, so the request no longer looks ignored while the checks run.
- Fixed: a notice such as "omp is out" no longer covers the top of an open dialog; notices hide while a dialog is open and come back when it closes.

## 2026-11-28

- Six new skills come with the starter kit: one fixes screens that break when data is slow, empty, or long; one turns a mistake made twice into a check; one finds work you put off in past sessions; one checks your agent rules against the code; one tests a product before launch; one queues safe tasks to run overnight on the Board.
- Starter kit rules no longer point at `xd://` links, which omp 19.3 removed, and no longer state a fixed subagent limit or a fixed number of council models.
- A Board task that could not start because you have not trusted its project's agent code now says Review and trust to try again.
- Its thread has a Review and trust button that opens the trust dialog; once you trust the code, the Board task starts again on its own.
- With omp 19.1 or newer, refreshing an MCP server's tools, or changing its settings, asks the server again instead of showing the list omp kept from earlier.
- Behind the scenes: the Extensions tab in Settings is split into smaller pieces, so it is easier to change safely.
- Fixed: Rebase on main no longer throws away unsaved edits in the workspace that has the branch checked out when the rebase or push fails.
- Rebase on main now goes ahead even when that workspace has unsaved changes; it leaves that workspace as it was.
- Fixed: a starter kit install or Update cut short can no longer leave your MCP server list or kit files half written, and a damaged install record no longer blocks later updates.
- Fixed: quitting the desktop app always works now, even when stopping the dashboard fails, and a failed restart to update shows the error page with Retry instead of a dead window.
- The desktop app now hands the sign-in token, folder picker and other app features only to the dashboard page itself, never to an agent's page opened in the window.
- Fixed: sending a suggested prompt, starting a new session, or clicking Start now on a scheduled session now shows an error when it fails, instead of failing silently.

## 2026-11-27

- The left sidebar no longer has a Pull requests row; open pull requests from a Workspace's Board, where its Pull requests tab stays.
- On a Workspace's Board, Cmd+1, Cmd+2, Cmd+3 and on switch between its tabs: Messages, Sessions, Pull requests, and the rest, in the order they show.
- Threads is now the first row of the left sidebar, as in Slack: it lists every Board thread with replies across all Workspaces, newest reply first, with a count of those you have not read. Click one to open its thread beside the list and reply there.
- Each Workspace's Board has quick links, as a Slack channel's bookmarks: a row under the tabs where **Add a quick link** saves a web address with a name, a click opens it in your browser, and a right-click edits, copies, or removes it.
- Fixed: a pull request no longer shows Fix CI when its only red check is an older run that a newer run already replaced, such as a cancelled run of a workflow that ran again and passed. Its checks list also shows just the latest run of each check, like GitHub does.
- The Memory page has a **Glossary** tab: pick a repository to see the terms its `GLOSSARY.md` defines in a table, by section, with the words to avoid for each, search them, and click one to read it in full.
- A Workspace's Routines tab now lists its routines in a column on the left and shows the one you click on the right, with its runs, task, schedule, Run now, and switch. New routine and Edit open their form on the right too, beside the list.
- A Workspace's Sessions tab now lists its sessions in a column on the left and shows the one you click on the right, like a mail app, instead of leaving the Board to open it. With none picked, it shows the latest session. The list shows only sessions: projects stay in their own tab, so a project's sessions list with the others, and the Workspace's folder is gone since the tab already names it.
- The "New session in …" row at the top of the left sidebar and the + New session button on each Workspace are gone; the New session keyboard shortcut still opens a new session.
- Fixed: when a Board task's session asks you something, such as whether to put a pull request live, the Board thread now shows the question with its answer buttons above the reply box, so you can answer it there instead of opening the session's tab.
- In the `general` Workspace's Sessions tab, each session shows the folder it ran in, such as `~/code`, `~/tmp`, or `~`, beside its name.
- The tabs across the top of the window are gone: one page shows at a time, and Back and Forward walk the window's history again. The details sidebar keeps its tabs. Cmd+W, Cmd+T, Cmd+1 to 9, Ctrl+Tab, and the other tab keys no longer do anything in the dashboard.
- In the `general` Workspace's Sessions tab, each session shows the folder it ran in, such as `~/tmp` or `~`, beside its name; sessions run in `~/code` itself show none.
- The Board is now the left sidebar's only view: the Sessions | Board switch is gone. The page rows and your pinned sessions sit above the Workspaces, and with no session open the window shows the Board.
- Each Workspace's Board has a Sessions tab with its live, interrupted, waiting, and past sessions, search, and Resume all. Opening a session marks its Workspace in the sidebar, and next and previous session stay in that Workspace.
- With the Board turned off, the sidebar lists the sessions as before.
- On Pull requests, a row whose CI fails now names the failing checks, such as "failing: pytest, lint", instead of only "checks failing". Hover to read the full list.
- New: a `general` Workspace, pinned first on the Board, gathers every session you ran outside a repository, in `~/code`, `~/tmp`, or your home folder. Posting there starts the session in `~/code`, with no worktree or branch.
- Fixed: right after the dashboard starts, a session that ran in a Board task's or other worktree folder, such as `board-61` or `home-design-fixes`, no longer shows that folder as a Workspace of its own until every past conversation has been read; it counts in its repository from the first list.
- On the Board, a blue pill at the top or bottom edge says how many unread threads sit out of view, as Slack does. Click it to jump to the nearest one, or press Mark all read.
- In a Board thread, replies that come while you read further up show a blue "new replies" pill at the bottom. Click it to jump to them.
- Settings › Resources now names a session no dashboard lists by its title, as Past does, with its port beside it, instead of only its port.
- Memory pressure now reads high only when less than a fifth of memory is free or the Mac is swapping, not whenever macOS raises its own early warning, so Board tasks and routines no longer wait with plenty of memory left.
- Settings › Resources' chart now has a legend and a scale up to the Mac's full memory, and its always-zero Builds and tests figure is gone.
- Settings › Resources now shows what each session really holds, counting memory macOS compressed or moved to swap; an idle session used to look ten times smaller than it is.
- A Board task or routine run that waits because memory is low now says so on the Board, with the reason, until it starts.
- Sessions a dashboard can no longer list, such as old Bot conversations, now end on their own 10 minutes after the dashboard starts, instead of holding memory forever. Their conversation stays under Past.
- Idle private sessions now stop after the same hours as other idle sessions. A notification says so 5 minutes before, because ending a private session deletes it.
- When the Mac runs low on memory, the dashboard stops idle things one at a time, cheapest first, until memory is fine again. Board tasks and routine runs wait meanwhile. Busy sessions are never stopped, and a session you start yourself is never refused.
- Settings › Resources shows memory pressure and swap over the last 24 hours, what each session uses with a Stop button, what would stop next, and every automatic stop. The sidebar's foot shows the pressure at a glance.
- MCP servers now start in a session only when it first uses one of their tools, and stop after 10 idle minutes.
- On the Board tab, drag a Workspace up or down the sidebar to put the list in your own order, as in Slack, or focus it and press Alt+Shift+↑ or ↓. The order follows you to every machine through Settings › Sync, and a new Workspace shows at the bottom.
- Each routine has its own face again, a colored shape with two eyes like the old Bots had, on its Board messages and in the Routines tab, so you can tell routines apart at a glance.
- A routine copied into every Workspace now follows the original: editing the original's name, instructions, triggers, or model updates every copy, while each copy keeps its own schedule and on/off switch. Press Detach on a copy, or change its instructions, to make it your own again. Copies that still match their original start following it on the next restart.
- The blue count beside a workspace now says everything waiting on you there: its sessions that need you plus its Board threads with replies you have not read. The Sessions tab, the Board tab, and the Dock badge all show the same count.
- The Board tab's sidebar shows the count of what waits on you instead of ready Board tasks, marks each Workspace with a # as the Board's header does, and no longer lists sessions under each Workspace; they stay on the Sessions tab and in each Board thread.
- The Dock badge no longer counts sessions the sidebar hides, such as ones in `/tmp` or a hidden workspace.
- Your agents now keep a short list of your own words and what you mean by them, and add to it whenever you correct one, so every new session understands you the same way.
- A new routine, Learn my words, reads what you typed each day at 7 pm and adds the words you use your own way to that list, with words that only hold in one Workspace under its name.
- Notifications has a Clear all button beside Mark all as read: click it, then Clear N? within three seconds, to clear every notification the tab, filters, and search show.
- Pull requests has a Merge N ready button: it puts every pull request of yours that is ready to merge, or will be once its checks pass, into the merge queue, stacks bottom first, and each one merges once GitHub allows it.
- On Pull requests, each repository under Display, Repositories… has a Keep rebased switch: while it is on, the dashboard rebases your pull requests there once they fall behind, within a couple of minutes and even with the page closed, and a notification says when one conflicts or fails.
- On the Board, a long message a routine posted now shows its first lines only, with Show more to read the rest.
- On the Board, a message whose thread has replies you haven't read now has a light blue background.

- The Routines notification now appears only when a routine run errors.
- A routine run that was shorter than usual, started late, or ended with no reply no longer raises a notification.
- Replying on a done Board task, or picking one of its suggestions, now goes back to the session that did the work, with its whole conversation, instead of starting a new session that re-reads the thread. A new session still starts when that one cannot come back, or after you closed the task.
- Settings › Providers can now order two sign-ins of the same email, such as a team and a personal organization; omp tells them apart by organization.
- Suggested prompts above the composer now use the row's full width. The send, edit, and mark keys show over the end of the hovered row instead of cutting every prompt short.
- A routine's run no longer posts long replies on its Board thread. It finishes like a /ship report: a bold outcome line, a few short bullets, then Needs you, Not verified, and Done lines when they apply.
- A Workspace's Board tabs now run Messages, Pull requests, Projects, Routines, Memory, Settings.
- Fixed: the ship workflow no longer refuses a session's draft or ready step when the session started outside the pull request's folder. It now checks the folder where the session ran its tests.
