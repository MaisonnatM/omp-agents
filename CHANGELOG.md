# What's new in omp-agents

Each update to omp-agents adds a few lines here, newest first, in everyday words.
The dashboard shows the same lines in Settings › What's new.

## 2026-12-03

- When the computer is overloaded (a load of 2 per core) or short on memory, routine runs and scheduled messages, the automatic continues after a usage limit included, wait and start once it eases, so a busy Mac no longer piles more sessions on itself. Settings › Resources shows the load and lists what waits. What you start yourself never waits.
- The Canvas works better from the keyboard: Tab goes from frame to frame without getting stuck in a page, a frame's name shows a clear focus ring, and V, I, and H switch tools from inside a page; its outlines, and the Browser's Select outlines, now follow a light or dark theme switch.
- Settings save as you change them and undo with a reason if a save is refused; a role's model saves as soon as you pick it, and Cmd+Enter saves the row you're editing.
- Settings opens on Preferences with the cursor in search; / returns to it, and the arrow keys and Enter open a match. Settings that only reach new sessions say so under the setting.
- Switching models, pausing a goal, marking notifications read, flipping a routine on or off, and editing a pull request's title, description or viewed files now show at once instead of waiting for the server.
- Sessions in the sidebar stay in place when they start or finish a turn; each workspace lists them newest first. Sign-ins, finished plan groups and new images no longer move rows under the pointer.
- Many more actions have keys and appear in the command menu: go-to keys for Notifications, Projects, Routines, Memory and Sport, the sidebar tabs, the pull request tabs, turn steps with Control+Option+Up and Control+Option+Down on a Mac, Choose model, Send later, Run now and more. Buttons show their key on hover.
- Every hover hint now uses the app's own tooltip, quick on controls you use all day, and buttons that only show an icon say what they do.
- Colors come from the theme everywhere, and statuses that need nothing from you are no longer colored.
- Select menus and popups grow out of the button that opens them, and hovering a resize line explains how to use it.
- Pull request sizes count source lines only, the same in the list, the details and a session's changes, and a pull request's Summary opens with What changed.
- Finished tool groups say what they did, and the Diffs tab shows the agent's last reply above the files.
- Chat history opens with Option+H, with a filter and arrow keys; a session's copy-ID and trajectory controls sit in one menu after its title.
- The Diffs tab and the changes dialog open on the same files with the same All and This session labels, and J and K step through files in both.
- The model menu opens on its search; Extra usage moved to Settings › Models and the New session background to Settings › Preferences.
- The Projects table says whether each project is running, stalled or done, and a routine's run report shows how its session ended.
- The header's plan buttons say how much is left, and the memory button shows only when memory runs low.
- The sidebar's Routines section now lists only the routine sessions that wait on your review. A run that finds nothing ends its own session, and one you archived or merged leaves the list.
- The Canvas looks and reads more like Figma: a blue selection, each frame named by its page then its size with its close button always shown, the inspector titled with the element's tag and showing transparent colors and plain sizes, layout rows only for flex and grid elements, and the arrow keys, Tab, and Enter to pan the board, move frames, and select elements without a mouse.
- On a stacked pull request, `/ship` now checks scope and test-first order against the PR's base branch, so files from the parent branch no longer count as out of scope.
- A watched pull request with many checks no longer wakes its session when the only failing check waits on a review, like `human-review`; a real CI failure still does.
- The repository now keeps `IMPOSSIBLE.md`: tasks agents could not finish, with the check that failed and what to retry when a new model arrives.
- Every install now gets two more skills: `ect`, which covers the whole set when you write "etc." or give a few examples, and `/skill:tldr`, a short summary in simple technical French.
- An eval run whose hidden tests hang past the 15-minute limit now counts as a failed run, instead of stopping the whole eval set.
- Reapplying omp's runtime patches works again: the script stopped halfway, after the bundle and before the patched sources and binary.
- Behind the scenes: two slow checks no longer fail when the computer is busy, so updates reach you without retries.

## 2026-12-02

- Settings › Resources opens in under a second instead of freezing the page for about ten: its memory chart no longer measures a label for every sample.
- A repository can make its landings wait in line instead of racing each other: set `queue` to true in its `.omp/land.json`. Each landing then runs its checks once, on the newest main.
- A session's header now links its pull request, its Linear issue, and its playground, when it has them.
- Canvas, a new button in the Browser, shows your app as frames at phone, tablet, and desktop sizes on a board you can pan and zoom, as in Figma.
- Click an element on the Canvas to change its spacing, size, colors, border, and text, and see the change live in every frame.
- Apply on the Canvas sends your changes to the session as one message with pictures; once it answers, the changes the code now shows leave the list, and the others stay marked.
- The dashboard restarts faster after an update.
- The past list appears right away when the page opens, and the dashboard sends it only once.
- Big sessions open much faster.
- While an agent writes its reply, only the new words travel from omp to the dashboard and on to the page, instead of the whole reply each time.
- Reopening a session you just looked at is now instant.
- Images in a session load only while Overview is open.
- Trajectory shows a step's full text when you expand it.
- The sidebar no longer redraws every row each time a session updates or a job starts or ends.
- The page downloads much less when it opens: data is compressed, and a routine's output loads only when you open it.
- Sessions start faster, and never run an older omp than the one your PATH finds; when they would, the dashboard warns you.
- A new script applies the dashboard's patches to omp and runs the faster compiled omp.
- On a Mac, watching processes and ports takes much less of the computer's effort.
- A new session on a new branch starts right away, while its setup finishes in the background with a note saying so.
- Rebasing a branch no longer reinstalls the project, and leftovers from it are cleaned up.
- Every day, copies of branches that were merged and abandoned sandboxes are deleted, and Settings › Worktrees shows how many idle unmerged copies remain.
- Settings › Worktrees opens fast, since folder sizes are remembered instead of measured each time.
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
