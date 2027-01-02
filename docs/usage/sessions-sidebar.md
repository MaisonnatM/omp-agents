# Sessions sidebar

- The sidebar's foot shows how much quota is left on each provider's plan, all on one line.
- The sidebar runs the window's height on the window's background, and the page and the session details sidebar sit beside it as rounded panels.
  Its top row, 48 px tall at the default font size as the header's tabs beside it are, holds the button that hides the sidebar; under it a row holds the omp mark and the command menu button.
- At its foot, above the quota, a row of icons opens the pages: **Inbox**, **Notifications**, the others in the order Settings › Preferences gives them, **Modules**, and **Settings**.
  Pointing at an icon names its page, and a blue dot means something there waits on you.
  The open page's icon stays highlighted while that page's own list, such as the Sport days or the Settings sections, shows in a column at the page's left.
  Drag the column's right edge to widen or narrow it, or double-click the edge to reset it; every page's list keeps that width in this browser.
  On a phone, where the sidebar floats over the page, that list shows above the icons instead.
- The header's tabs run across the top right of the sidebar: Back and Forward, your tabs, and a + that opens a new tab.
  A tab works as in Capy: opening a page or a session, from the sidebar or anywhere else, shows it in the tab on screen, and a session another tab already shows switches to that tab; only the + or Cmd+T adds a tab, on New session.
  Back and Forward, Cmd+[ and Cmd+], and the mouse's back and forward buttons move through what the tab on screen showed, as Capy's do: each tab keeps its own history, so switching tabs leaves it as it was, and it stays across reloads.
  A page that picks what it opens, or a click into another pane, changes the entry on screen rather than adding one.
  Cmd+1 through Cmd+9 go to the first through ninth tab, and Ctrl+Tab and Ctrl+Shift+Tab, or Cmd+Alt+→ and Cmd+Alt+←, to the next and previous one.
  The × on a tab, a middle-click, or Cmd+W closes it, closing the one on screen shows its neighbor, and closing the last one leaves a new tab on New session; Cmd+Alt+W closes every tab but the pinned ones and the one on screen.
  Cmd+Shift+T reopens the last closed tab where it was, on the page it showed and with its Back and Forward, and pressed again brings back the one closed before; when another tab shows that tab's session by then, it switches to that tab instead.
  Right-click a tab for **Pin tab** or **Unpin tab**, **New tab**, **Duplicate tab**, **Copy URL**, **Close tab**, **Close other tabs**, and **Close tabs to the right**, as in Capy; Ctrl+Shift+P pins or unpins the tab on screen.
  **Duplicate tab** opens what the tab shows, with its Back and Forward, in a new tab right after it, or right after the pinned tabs for a pinned one; a duplicated session shows in both tabs, and opening it from another tab goes to the first of them.
  **Close tabs to the right** keeps the pinned tabs, and when it closes the tab on screen it shows the one you right-clicked.
  Pinned tabs sit first and show only their icon, and the ×, a middle-click, and Cmd+W leave them open until you unpin them.
  Drag a tab from anywhere on it to move it among the pinned or the other tabs, or focus it and press Alt+Shift+← or →; this browser keeps the tabs, their order, which are pinned, and the last 20 closed across reloads.
  In the desktop app on macOS the row is the window's title bar: it starts after the window's buttons and drags the window.
- The sessions sort by what they need, newest started first in each section, so a row moves when its session's state changes.
  **Needs you** holds each session that asks you something, marked **Question**, or finished a turn you have not looked at since, marked **Done**. Its card shows the workspace, the title, and the question or the start of the reply.
  **Working** holds the sessions whose turn runs, with what each does now and how long the turn has run, and the ones that wait: on their subagents, on a scheduled send, or on the checks of the pull requests they watch, with a clock and what they wait on.
  **Settled** holds the sessions you have read, then the discarded ones, marked with a moon, which resume once opened.
  Once every pull request a session watches passes, or has no checks, the session leaves **Working**, since a passing check wakes no session; a failing one wakes it.
  Two letters on a tint name each row's workspace, and pointing at a row shows its status and its directory.
  A session's branch and its model's provider show in its details, never on its row.
- Under them, **Repairs** holds repair actions' sessions until they stop for you, and **Routines to review** the ended routine runs you have not archived.
- The filter button beside the search field is the workspace picker: it shows only the sessions from one workspace, and the search field then names it.
  With a workspace picked, its list also offers **New project**, **Workspace settings**, and **Copy path** for it, and a dot on the button means sessions need you in the other workspaces.
  A workspace is a repository's main checkout, or a directory outside git: a session in a linked git worktree, such as `~/code/yampa-review-triage-3935ff7b`, counts in its repository's workspace, `~/code/yampa`, and still runs in its worktree.
  A session whose worktree was removed counts in the repository whose main checkout's path, followed by `-`, starts its directory, such as `~/code/yampa-wt/fix` in `~/code/yampa`, else in the only repository whose main checkout has its directory's name, such as Codex's `~/.codex/worktrees/f5e7/yampa`.
  The picker lists the workspaces that a live or saved session ran in, live sessions' first, then the ones added in **Settings › Workspaces**, except temporary directories and hidden workspaces.
  The sections then count that workspace's sessions only, with those of a workspace of the same name on your other computers.
  Picking a workspace also opens its most recently started running session in the focused pane, unless that pane already shows a session from the workspace or a page such as a pull request or Settings covers the panes.
  Choose **All workspaces**, the first entry, to list every session again.
  The app keeps the choice.
  If no session from the saved workspace is left, the sidebar lists every session.
- Alt+1 through Alt+9 (Option on macOS) open the first through ninth session of the list, in the order the sidebar shows them.
- Cmd+Shift+F puts the cursor in the search field while the sidebar shows.
  The field narrows every section to the sessions whose title or working directory holds every word typed, in any order and any case, within the selected workspace, your other computers' included.
  A section left without a match hides, and `No sessions match` shows when none is left; Esc clears the field.
  While empty, it shows its key, Cmd+Shift+F, on its right.
  Cmd+F finds text in the open conversation instead, as [Conversations](conversations.md) says.
  Cmd+K opens the command menu, which searches every workspace instead.
- Sessions in `/tmp`, `/private/tmp`, or macOS's temp folders under `/var/folders` (where `mktemp -d` puts its directories), including their subdirectories, are hidden from the workspace pickers, session lists and counts, and session search.
  Starting or opening one does not replace the saved workspace.
  Their saved transcripts remain available through a direct session link.
- A workspace hidden in **Settings › Workspaces** is left out the same way, with the sessions of its linked worktrees, but only its own directory: sessions in a directory inside it stay listed.
- **Projects**, above **Past**, lists the open projects, each with how many of its sessions need you; the sessions themselves sort with the others.
  Click a project's name to open its page, and **+** beside **Projects** to start a new one; see [Projects](projects.md).
  **Move to project** in a row's menu puts the session in an open project, and **Remove from project** takes it out.
- A live session whose subagents still run while its main agent's turn has ended, or sits only in a `wait` or `task` call waiting on them, counts as waiting on subagents until its turn ends with no subagent running, its main agent runs another tool or asks a question, or its last subagent finishes while its turn still runs.
  Thinking or writing between two `wait` calls keeps it waiting.
  A session whose server started watching it in the middle of a `wait` call counts as running until its main agent's next tool call.
- The sessions of each computer added in **Settings › Machines** sort with this one's, and name their computer.
  Click one to open its conversation, where you can send prompts, answer questions, and stop it; forks, threads, scheduled sends, and file links stay on their own computer.
  **Machines** lists those computers with their open projects and a **New session** button each.
  While a computer is offline its sessions stay, marked **Offline**, and its row says for how long.
  While it runs another version of the dashboard its row shows **Needs update** and an **Update** button that loads that computer's new commits and restarts its dashboard; its sessions show once both run the same version.
- Click a section's label to fold or unfold its rows.
  The app keeps each one's choice across workspaces, navigation, and reloads, even while it has no rows.
  **Past** starts folded, and its label counts the past sessions it holds.
- **Past** lists every saved session that has no live host, newest first, with its title (else its first prompt) and how long ago it last changed; hover a row to see its working directory.
  When the dashboard ended it, its page's header also says why: **ended by you** (**Archive session**), **ended itself** (the session asked), **ended after merge** (the cleanup after its pull request merged), **ended when idle**, or **ended on low memory**.
  A session that runs again forgets that reason.
  Select one to read its transcript.
  The page cannot write to it until you resume it.
  A session that runs without publishing itself to the registry also appears in this list, and its transcript keeps updating while it runs.
  A one-shot `omp -p` or `omp --mode json` run, such as one another session starts to check something, stays out of the list, as task subagents do; resumed in a terminal or from the dashboard, it lists again.
  It is marked by `~/.omp/agent/extensions/headless-mark.ts`, which `bun run omp-template` installs, so runs from before it was installed still show.
  When omp went on with a session in a new file, as it does when you resume a session another omp still has open, the list shows only the new file, where the whole conversation continues, and **Resume** on either opens it.
  If the first omp then goes on writing the old file too, the two have parted ways, and both list.
  Claude Code's sessions in `~/.claude/projects` and Codex's in `~/.codex/sessions` list here too, among omp's.
  `CLAUDE_CONFIG_DIR` and `CODEX_HOME` move those directories as they move them for their agents.
  Pointing at their rows names their source, **Claude Code** or **Codex**; omp's rows name no source.
  Their transcripts keep updating while the agent writes, and the conversation search finds their prompts and replies.
  They are read-only: the pane's header reads `Read-only · Claude Code` or `Read-only · Codex`, and neither the header nor the row's menu offers **Resume** or **Fork from here**.
  An unknown or malformed line shows in the transcript as one warning with the line's start, alongside any text or tools the reader understood.
  Their subagents' sessions are left out of the list.
  **Past** lists the 100 newest at first, and **Show 100 more** at its end adds the next ones.
- The interrupted sessions, in **Past** with an amber pause mark, list the sessions that the dashboard started and that stopped without **Archive session**: because omp exited on its own, or stopped while no dashboard ran, as when the computer restarted.
  A session the dashboard started keeps running when the dashboard server stops, restarts, or crashes, turn, background jobs, and subagents included, and the next server shows it live again, so it never shows here for that.
  It shows as working again when its turn ran or compacted as the server stopped; one that had replied and only waited on a background job's result shows idle.
  While any is listed, the **Resume all** button at the right of the **Past** label resumes every one, under the selected workspace, as **Resume** does for one; a pane that shows one of them then shows it live.
  A session that was working when it stopped, or waiting on a question, also gets the prompt `continue`, so it picks its turn back up; an idle one waits for your next message.
  The Notifications page's **Sessions** filter lists those that stopped mid-turn, and its **Continue all** resumes them the same way; see [Notifications](notifications.md).
  When some fail to start, a note at the top of the list names how many and the first reason, until **Dismiss**.
  **Move to past** in a row's menu moves it to the past sessions.
  The server keeps the list in `interrupted.json` beside its access token, so it survives a restart.
  Sessions started in a terminal keep running when the dashboard stops too, and never show here.
- The sidebar list fades at its edges only after you scroll it: the top fades once rows pass under its top row, and the bottom fades while more rows sit below.
- Drag a sidebar's inner edge to resize it: the right edge of the sessions sidebar, between 240 and 560 pixels, or the left edge of the session details sidebar, between 240 and 960 pixels, so the Browser can show an app at a laptop's width.
  The session details sidebar stops where the conversation would get narrower than 480 pixels, and takes its width back once the window or the sessions sidebar leaves room.
  With the edge focused, the arrow keys move it in steps (hold Shift for bigger steps), and Home and End jump to the narrowest and widest sizes.
  Double-click the edge to reset the width.
  Hovering any resize edge shows a tooltip with these gestures; it hides while you drag.
  The button at the right end of the sidebar's top row hides it: the sidebar slides shut and the button glides to the start of the header's tabs, where a click shows it again.
  Both sidebars slide open and shut in about a quarter second, or at once when the system asks for reduced motion.
  The session details sidebar's button stays at the end of the top-right pane's header, whether the sidebar is shown or hidden, and leaves with the sidebar while panes sit side by side.
  Cmd+B (Ctrl+B on Linux and Windows) toggles the sessions sidebar, and Cmd+Shift+B the details sidebar, which shows the session's details on the panes.
  Each sidebar's width, and whether it is hidden, is saved in the app.
- The left sidebar's session rows leave out the full working directory, the model, the /ship step, and the pull requests; hover the workspace in the pane header to see the directory, the composer shows the model, and the session details sidebar shows the pull requests.
- The sidebar's foot, under the roster and a dividing line, shows how much quota is left on each provider's plan that `omp usage` reports, all on one line: the provider's logo, from [svgl](https://svgl.app), then the percent left of its tightest open window. The line scrolls sideways when the sidebar is too narrow for it.
  A provider with several accounts shows the one omp uses now; click it for a row per account, named by its email.
  A provider without a logo shows the first letters of the plan's name in its place.
  Amber means less than 20% is left, and red means a window of the plan is used up, as omp reports it.
  Hover or click a tile to see every window of the plan with its bar and when it resets, the extra usage, and how many reset credits the plan holds with when the soonest one expires, such as `3 reset credits, next expires Oct 22.`; a reset credit, which omp redeems, clears a used-up window.
  A plan with extra usage and no windows, the pay-as-you-go spend past its plan such as Claude's, shows the amount spent and the cap, as `$12.40 / $50.00`.
  A plan with only reset credits shows `✦` and how many it holds, and opens the same card.
  Extra usage keeps the provider's billing currency without conversion, so a euro account shows euros.
  When the provider reports no cap, only the spend appears, as `€13.65` over the caption `extra`.
  Amber means less than 20% of a known cap is left, and red means the extra usage is used up.
  A connected provider that is not a sign-in plan, such as prepaid API credits configured with an API key, shows its name under its logo and no percent; hover or focus it for what omp reports.
  An Anthropic API key added under Settings, Providers shows as API credits too, even while you stay signed in to a Claude plan.
  When Firefox or Zen is signed in to the Claude Console, that tile also shows the dollars spent of the monthly grant, as `$11.13 / $200.00`.
  Amber means less than 20% of the grant is left, and red means it is used up.
  Hover or focus it to see when the grant expires.
  When the Console reports no grant, the tile shows the prepaid dollars left instead, as `$4.50 left`, and `$0.00 left` in red once usage runs past the balance; the model menu's API credits heading shows the same.
  When that provider refused a request in the last day because its credit balance ran out, such as Anthropic's `Your credit balance is too low` reply, the tile turns red and reads `used up`, or keeps its amount in red when it shows a balance, and its hover says since when.
  A sign-in that exists only in Chrome stays a name, because that browser's cookies are encrypted.
  A window omp meters in dollars, such as Cursor's `Other Models`, adds the dollars spent to its hover.
  The server runs `omp usage --json` every minute while a page is open, and once when a page opens after a minute with none.
- A live session's row shows a small spinner with a count while its agent runs background jobs, so a running job shows while the agent is idle; the session details sidebar's **Jobs** section lists them.
- The idle stop ends a job once its session has been idle, waiting on you or done with its turn, for the time **Stop idle processes** in [Settings](settings.md) names, 30 minutes by default, counted from when the session was last busy or from the job's start if that is later.
  A shared service stops once every live session of its project has been idle that long.
  Only the server that runs unattended work, the first one started, stops processes.
- The idle session stop stops a session's omp once the session has been idle, with no subagent still running, for the time **Stop idle sessions** in [Settings](settings.md) names, 12 hours by default.
  The session then shows under Past with its worktree kept, and **Resume** picks it back up; it is not **End session**.
  It stops only sessions the dashboard started, and leaves terminal sessions running.
  A private session stops too, which deletes it, so the bell warns five minutes before.
- Under memory pressure, the dashboard stops omps no server lists and the jobs and services of idle sessions; it never ends a session for memory.
  Unattended work, routine runs and scheduled sends, including the automatic continues after a usage limit or a provider fault, waits while memory is under pressure, and once the computer's one-minute load reaches 2 per core, until it falls under 1.5 per core; nothing is ended for load.
  What you start yourself never waits: your own sessions, **Run now**, **Send now**, and **Continue all**.
  The Resources page shows what waits, and what stops next.
- When a session ends or its omp exits, the server stops the services it owned and the jobs it left running.
  A session started from the dashboard also has the rest of its processes ended when it ends, as before.
