# What's new in omp-agents

Each update to omp-agents adds a few lines here, newest first, in everyday words.
The dashboard shows the same lines in Settings › What's new.

## 2026-12-16
- Keep rebased now rebases only your pull requests that are approved with passing checks, and the ones stacked on them, and tries a conflicting one once so its **Keep rebased stopped** notification tells you. Before, it force-pushed every pull request each time its base moved, and each push paid for another Bugbot and approval review that changed nothing.
- Suggestions and Further ideas are back in one column: Further sits under the suggestions, each under its heading.
- Opening a project now opens its conversation, its Pilot session or else its first session, with the project's name, goal, plan, sessions, decisions, and log in a Project tab of the right sidebar. Every session in a project shows that tab.
- The Projects list page is gone: open a project from the sidebar, and make one from a Workspace's right-click menu or the New project command. Paired machines' projects no longer show in a table.
- The Project tab is laid out like the Pull requests tab: the Workspace, New session, and a menu holding Notify when done, Archive, and Delete sit on one line above the name and goal, and Plan, Sessions, Decisions, and Activity each get their own tab with a count.
- Long sessions open up to eight times faster: a conversation now shows only its latest screen of messages and adds older ones as you scroll up, jump to a turn, or search with Cmd+F.
- The Daily harness loop now tells your clicks apart from the requests one click sends, so a button that rebases ten pull requests counts as one use, and it no longer proposes removing something an agent still uses for you.
- The Daily harness loop reads its sources more reliably: it dates the ship trace correctly, counts each failed merge once, and estimates how often a guard refuses wrongly from a sample of ten instead of opening every session.
- Ship now tells the agent to list the test files a change touches in its plan, and to resolve each review thread a bot started once its fix is pushed, so the ready gate refuses less often.
- Fixed: a merge that GitHub answers with a passing server error now tries once more a few seconds later instead of failing.
- Settings › Activity now counts the Pull requests page's Rebase N behind button and a single pull request's Rebase on main apart, so a run that rebases many pull requests no longer reads as many rebases by hand.
- The screenshot check before a pull request goes live no longer stops a branch whose only interface-folder changes are tests or mock data; changing a component still asks for a screenshot.
- The Notifications page now opens on the Unread tab, so a notification leaves the list once you read it and you no longer need Clear all to tidy up. The All tab still shows the read ones.
- The Daily harness loop now also proposes up to five changes to the dashboard itself, from how you used it: new features, quality-of-life changes, removals of what you stopped using, clearer labels, visual fixes, and speed-ups. It replaces the Feature ideas routine. New features and removals always ask you first; the others can be applied on their own once five of them in a row were never undone.
- The Weekly blameless retro is now the Daily harness loop, on weekdays at 17:00. It finds what went wrong since its last run and proposes one fix per cause, as before, but now applies some fixes itself and lands them.
- What the Daily harness loop may apply alone depends on its track record: each kind of fix starts either asking you first or applying and telling you, climbs after five fixes nobody undid in a week, drops a step when you undo one, and stops entirely after two undone fixes in a week until you reply unfreeze.
- On Fridays the Daily harness loop adds a digest of every fix it applied alone that week, how many were undone, and how many prompts you sent compared with the week before.
- A routine run can now add routines of its own, which expire within 14 days, at most 3 at a time per Workspace. The Routines tab shows when each one expires.
- Force-pushing main no longer asks you first when the agent first saves the current main to a backup ref and pushes with a lease. Deleting omp or dashboard data now goes to the Trash instead.
- Right-click any suggested prompt or Further idea to copy its text.
- When a reply offers both, its suggestions and its Further ideas now sit side by side: suggestions on the left, Further on the right, each under its heading. A narrow pane stacks them.
- A reply can now end with a Further list after its suggested prompts: ideas worth doing later, shown under a small Further heading. Click one to put it in the message box; a Further prompt under an older reply starts a fork, like a suggestion there.
- The New session dialog now has a menu in its header, beside Private, that picks the animated scene behind it. The same pick stays in Settings › Preferences.
- You can archive a paired computer's session from here: from the Inbox, from its header, or from its sidebar row's right-click menu, which now also opens it in a split and copies its path or ID.
- Each paired computer's sidebar folder now has a New session button that starts the session on that computer.
- The Projects page now lists each paired computer's projects under its name; click one to see its goal and plan.
- Marking a paired computer's finished session done in the Inbox now marks it read there too.
- Behind the scenes: tests cover archiving a paired computer's session and reading its projects, including when it is offline or answers with something unreadable.
- Behind the scenes: the update, landing, project memory, and checkout tests start far fewer git processes, so they finish in time on Windows.

## 2026-12-15
- A project you trusted no longer asks again in its worktrees when its files there have Unix line endings and the main checkout has Windows ones. Before, a Pilot's step sessions in such a worktree were refused with "not trusted yet" and no dialog showed.
- The dashboard is back to this morning's version, from before conversations replaced sessions: End session, Resume all, Move to past, the Workspaces folders, and the earlier sidebar return. Every change from later today is gone except updating a paired computer from Settings › Machines or its sidebar folder.
- A paired computer that runs another version of the dashboard now keeps its folder in the sidebar, with a Needs update badge, instead of disappearing.
- You can update a paired computer's dashboard from this one: Update in Settings › Machines, or in its sidebar folder, loads its new commits and restarts it.
- The sidebar is back to how it was this afternoon: date groups, the Waiting section, Archived and Routines in the sidebar, each paired computer's folder, and the full row menu and tooltip. Today's chat-like list, title-only rows, Settings › Archived conversations, and branches listed as chats are gone.
- Forking a session that is still running now makes one new session. Before, it also made a second copy of the original.
- When an update changes the desktop app itself, the app now asks you to restart it so it loads the new version. Before, it kept running its old code without saying so.
- Ship no longer stops with "The dashboard did not answer within 45s" when GitHub is slow: the dashboard answers within 30 seconds and says GitHub is busy and how old its last status for the pull request is.
- Starting sessions for an archived project is now refused, with a request to restore the project first. Before, such sessions started but couldn't tick their steps.
- bun run lint now runs the same change rules and decision-record check as landing, so their failures show up before you land.
- Starter kit: new worktrees link the main checkout's private .omp/rules folder, design-workflow points to Inspicado instead of Mobbin, which needs a paid plan, and commit cells keep their output short.
- Sidebar rows now show only their title, with a ⋯ button on hover for the menu; the one-second tooltip and the workspace name are gone, and more conversations load as you scroll.
- Archived conversations moved to Settings › Archived conversations, with Unarchive, Delete, Archive all and Delete all archived.
- Branch in new chat replaces Reply in thread: a branch is now a normal conversation in the sidebar, titled Branch · and its parent's title.
- Routines and paired computers' sessions left the sidebar: Routines has its own page, and Machines in More opens Settings › Machines with each computer's sessions.
- The sidebar now works like ChatGPT's: one flat list, newest activity first, so a conversation you write in moves to the top; the Today, Yesterday and older headers and the separate Waiting section are gone.
- A conversation's menu now offers Rename right in the row, Mark as unread, and Delete, which asks once more before deleting it for good; copying its path or ID moved under More.
- A conversation without a title yet now reads New conversation instead of its folder's name.
- Archived conversations now have their own Archived section at the bottom of the sidebar, folded at first; a search looks through it too.
- Long sessions open a little faster again: the open work and thought blocks in a conversation no longer slow its first display.
- Long sessions open faster: a session with a lot of history now shows and settles in about two thirds of the time it took.
- Clicking Today, Yesterday, Previous 7 days or Older in the sidebar now folds that group's conversations, and clicking it again opens it; the sidebar remembers which ones you folded.
- Behind the scenes: tested with omp 19.6.1, and omp's local fixes, such as the paid Cursor fallback and slimmer session state, now apply to that version.
- The sidebar now lists conversations, grouped under Today, Yesterday, Previous 7 days and Older, with no separate Running and Past lists.
- The dashboard now looks like ChatGPT and Claude: with no conversation open, the page shows the New conversation box in the middle, ready to type, instead of a dialog, and New conversation or Cmd+N brings it back from anywhere.
- The sidebar holds every workspace's conversations in one list, with no Recents title above the date headers, each row naming its workspace in small grey text at its right and no time, so titles get the room; pointing at a row shows its full title, workspace and age; the folder per workspace is gone, and the composer's folder picker starts a conversation elsewhere.
- The sidebar's top now holds New conversation, Inbox with its count, Board and Routines, with Search as a magnifying glass next to the bell; Pull requests and the other pages moved into a More group at the bottom, above Settings.
- Calendar, Sport, Learning, Memory and the other modules are now each their own row inside More, instead of a Modules row with a small menu.
- A menu above the conversation list, All workspaces at first, shows one workspace's conversations only; it also picks where a new conversation starts and which pull requests the Pull requests page shows.
- Pointing at a conversation in the sidebar now waits a second before its tooltip shows just its title, workspace and age, and moving to the next row moves the tooltip there instead of making it jump.
- Notifications is now a bell next to the omp name at the top of the sidebar, with the unread count on it; hover or click it to read your notifications without leaving the page. The Notifications page is gone.
- Pop-up notices now show one at a time at the top right of the page, so they no longer cover the question and the message box in the middle.
- Every conversation keeps its message box: sending a message to one whose omp stopped wakes it, and a turn cut off by a restart shows Continue right where it stopped.
- Archive now works on any conversation: it hides it from the sidebar, stops its omp if one runs, and search or the command palette still find it, with Unarchive to bring it back.
- Resume, Resume all and Move to past are gone, since a message picks any conversation back up.
- The New session button, dialog and shortcut are now called New conversation, and the message box just says Message….
- A session can now also end a session it started on another computer in Settings › Machines, and says why when that computer is offline.
- Settings › Machines now shows each paired computer's system, its omp version and which tools such as git, gh, bun or node it has, with the command that installs each missing one.
- Each paired computer now shows a Mac, Windows or Linux icon in the sidebar, the session header, the machine picker and Settings › Machines.
- When you start a session on a paired computer, the folder picker now lists that computer's folders: type a path such as ~/ to browse, and pick or create a folder there.
- A session can now start a session on another computer in Settings › Machines, wait for it to finish, and send it messages; a computer that is offline or needs an update is refused with the reason.
- Fixed: when the running dashboard fails to restart itself after pulling an update, as older builds did on Windows, the app now starts the new version instead of blaming it and going back.
- Fixed: moving a session to another folder, from the folder picker under the message box or by typing /move, now asks you to trust that project's agent code first, as starting a session there does.
- Fixed: when an update does not start, its message now quotes what went wrong during the restart, instead of an older, unrelated error line.
- Landings in a repository that queues them now run their checks at the same time, and only wait in line to push, so several landings no longer wait minutes for each other.
- Landing reuses the packages the last landing installed, and skips running its checks again when main moved only in files the branch does not touch.
- Fixed: on Windows, updating the starter kit no longer deletes its own extensions and agents, such as the land and end-session tools.
- Fixed: on Windows, saving the same artifact twice at once no longer fails one of the two saves.
- Fixed: on Windows, a landing check stopped for running too long or falling silent now really stops, instead of sometimes leaving the landing waiting forever.
- Fixed: on Windows, replying to a pull request's review threads keeps accented letters and dashes intact.
- Fixed: on macOS 27, cleaning up old sessions with compression now shrinks them on disk again, using afsctool when it is installed.
- The decision-records check now finds a repository's records in docs/decisions, decisions, docs/adr or doc/adr on its own, so yampa's decisions folder works without naming it.
- Fixed: when landing stops a check that ran too long, the test workers it started now stop too, instead of running on in the background and slowing the Mac for hours.
- Fixed: on Windows, Phone access now finds Tailscale where its installer puts it instead of saying it is not installed.
- Fixed: on Windows, landing a branch no longer stops at its first step saying it cannot find sh, and a check that falls silent or runs too long is now stopped there too.
- Behind the scenes: every automated check of omp-agents now passes on Windows too.
- Fixed: settings sync on Windows no longer strips the "executable" mark from your skills' scripts on the other computers.
- The Anthropic credit balance now finds your Console sign-in in Zen, Firefox, or LibreWolf on Windows.
- In a session's Overview tab, a section's "2 failed" or "1 running" now matches the small type of the Files line counts, and hovering anywhere on a section's header lights the whole row.

## 2026-12-14
- Landing now waits, up to 10 minutes, for a busy computer to calm down before running its checks, and a check that ran out of time runs again only once the load has fallen.
- omp-agents landings on one computer now wait in line instead of racing each other to push.
- New pr-thread-reply.py replies to and resolves PR review threads, one at a time or in batches, without shell quoting; ship's live stage uses it.
- Ship now splits a change spanning unrelated areas into one draft PR per slice.
- Editing a PR description no longer fails when only its review boxes changed in between; the edit applies to the fresh description while its anchor still matches.
- The bash guard's dashboard-token block now points to browse.ts --dashboard and dashboard-api.sh, and an in-place sed or perl loop over two or more listed files is allowed.
- worktree-deps.py add <repo> <branch> <path> <base> creates a worktree and prepares its dependencies in one step; the worktree guard suggests it.
- On Apprentissage, a confidence like 3.5 is rounded to the nearest whole number from 1 to 5 instead of refused.
- delete_routine with an empty id lists the Workspace's routines without an error, and wait_for_session takes the start of a session id (8 characters or more).
- Fixed: Update dashboard in the omp agents app on Windows now starts the new version instead of undoing the update.
- A long list of queued messages above the message box now scrolls on its own instead of pushing the page down.
- Right-click one of your draft pull requests and pick Ship to have a session run the /ship workflow on it; on a live one, Babysit until merged has a session fix failing checks, conflicts, and review comments until it merges.
- When the omp agents app is already open, a dashboard address opened in your browser now opens in a new app window.
- Right-click a workspace in the sidebar to start a session there, show only that workspace, open its settings, or copy its path; right-click a project to open, rename, or archive it.
- Fixed: the omp agents app started from a checkout no longer quits at launch with "Bun is not defined".
- An open routine now fills the page beside the routines list: when it runs next, its last run, and what its runs cost, then its schedule, then its runs and its instructions, shown as formatted markdown, as tabs. An Active switch, Run now, and a menu with Edit and Delete sit in its header.
- On the Routines page, a routine that does not run on this computer shows a grey face, and one whose last run failed shows its line in red; opening the page opens the routine you opened last.
- Opening a dashboard address in your browser now opens that page in the omp agents app, and the browser tab shows an Open in the app button in case it did not.
- On the Routines page, drag the line beside the routines list to resize it; a Filter button picks the Workspace in place of the Workspace picker.
- Decision records kept in a repository's top-level decisions folder, as yampa does, now show in Settings and are listed to agents before they change the files those records cover.
- In the sidebar, a session's workspace pill now sits on the same line as its title and age.
- Hovering the Modules menu in the sidebar no longer lights up Settings or another row behind it.
- The sidebar now groups Calendar, Sport, Learning, and Memory under one Modules row; hover it to pick one from a small menu.
- Clicking a Calendar event now opens a card with its time and details, and a button to open its session, routine, or scheduled send.
- Clicking a "2 routines" event on the Calendar shows that day's routines in the side panel.
- Tool calls in a session no longer show a card with their arguments and result on hover.
- On the Calendar, routines that run at the same minute show as one event, such as "2 routines", with their names in the day's panel.
- Prices such as "$5 and $10" in a session's messages stay plain text instead of turning into a math formula.
- You can delete a track on Apprentissage: open Modifier, press Supprimer, then confirm.
- Math formulas in a session's messages, written between single or double dollar signs, now show as typeset formulas instead of raw LaTeX.
- A new Calendar page shows your week of unattended work: what each routine ran, when it runs next, the messages and sessions waiting for their time, and the sessions waiting on CI. Turn it off in Settings › Modules.
- In the sidebar, a workspace's + button now lines up with its name and no longer shows a tooltip on hover.
- Shipping a pull request no longer stops at "stale GitHub status" when GitHub's quota is spent and ship read the PR in the last 10 minutes.
- Putting a pull request live from a scratch folder such as /tmp now checks it against the session's checkout of that repository instead of refusing.
- Settings › Providers shows the company logo for 13 more providers, among them Gemini, Mistral, Kiro, SambaNova, Modal and the Anthropic API.
- A new paused routine, Weekly blameless retro, reads the week's sessions and ship runs on Fridays, names the part of the harness behind each failure, and proposes fixes, each a memory, a lint rule, or a gate with a regression case, applying only the ones you pick.
- Shipping a pull request now calls a fix stalled when the same failing check or the same bot comment survives two fix rounds in a row, instead of when their count did not shrink, so a reviewer finding new issues each round no longer stops the run.
- Behind the scenes: the harness metrics now report cost per accepted change and each gate's false-rejection rate, and the gate scoring covers lint rules too.
- You can follow what you are learning on the new Apprentissage page: each track keeps its goal, your skill map, your first try, the mistakes you made with the hint that helped, the next exercise, and your end-of-week tests.
- You can start the day's learning session from a track with one click, and the agent picks the exercise of the day, quotes your answers, and fills the track for you.
- Each skill on Apprentissage shows how you did on it on day one, alone, with a hint, or stuck; sources are grouped by skill with the practitioners' word, an explanation, an example and a counter-example; mistakes you were sure of are marked « Sûr mais faux » and come back first.
- You can turn Apprentissage off in Settings, like Sport.
- Behind the scenes: agents get a learning tool and a learning-coach skill that teach with the final exam on day one, practice on real decisions, simulators, a mistakes file, and tests without AI.
- The usage menu lists each provider's accounts in the order Settings › Providers sets, the one omp tries first at the top.
- A question card now frames its answers in a bordered box set a little further from the question, and no longer shows "(Recommended)" twice when the agent already wrote it.
- Behind the scenes: a helper agent that builds a screen now hands its screenshots back, so the main session runs the design critic, which helpers cannot start.
- Behind the scenes: a decision record now says the dashboard serves one person, so agents stop proposing team sharing or comments.

- Agents shipping a pull request no longer rerun the tests after writing the pull request's description to a scratch file, stopping a background job, or running a review agent that only reads: those steps change no file, so the passing tests still count.
- Start session now closes the New session dialog at once, even when omp is slow to start on a busy computer: a notice shows while the session starts, and if it fails the dialog opens again with your message and the reason.
- A suggested prompt that merges or puts a pull request live now asks for a second press when the reply says something was not verified.
- Agents now suggest the step they advise rather than the one you most likely pick, and check what they left unverified before suggesting a merge.
- Agents may now run one sed or perl in-place change across two or more files named in the command, such as a version bump in two package.json files; a change to a single file still goes through the edit tool.

## 2026-12-13

- Settings › Sync now carries your omp extensions, such as the tools agents land and ship with, to your other computers. Restart any omp session already open there to load them.
- Settings › Sync now warns when this computer is missing the starter kit, with a button to install it. Sync carries your skills, extensions, and settings but never plugins, so without the kit poteto mode does not work on a new computer.
- The heavy-command queue that keeps parallel builds and test runs from piling up now works on Windows too. There, only the number of slots holds a command back, since Windows reports no load or memory pressure the way macOS does.

## 2026-12-12

- Behind the scenes: the dashboard's server now runs on Windows itself, with projects on a Windows drive, sessions that keep running while it restarts, and a terminal in Git Bash. The desktop app for Windows is still to come.
- A session in a project can now make itself the project's Pilot when you ask it to, or when no Pilot session runs, and then drives the plan as a Pilot you start from the project page does.
- A session can now interrupt another one with a message: instead of waiting for the other session's turn to end, the message reaches it right after its current step, as one you type while it works.
- Landings no longer wait behind background work when the computer is busy: a landing now takes the slot kept for work someone waits on, and each step it shows says how long into the landing it started. The Resources page also stops listing waits whose command ended long ago.
- Fixed: the full test run of a landing no longer fails on worktree, sandbox, and heavy-slot tests that only ran out of time because the computer was busy.
- Fixed: a session whose summary of earlier work mentioned a database password no longer fails on every message after you reopen it, with "compaction block content does not match its signature". Removing the password now makes the reopened session read that summary as plain text.
- Fixed: a session no longer stays stuck when its agent asks with swipe cards, or with a form that has nothing to fill. Each card is now a question with its two answers, and a form with nothing to fill asks you to continue.
- The question card now shows the text an agent writes around a form's questions, such as its explanation or a list of options, under each question, and the pictures on your computer that the form shows, as thumbnails that open large.

## 2026-12-10

- When the shell guard blocks an in-place sed or perl edit, it now names the file, shows the lines the edit would change, and says to read them and make one edit. When it blocks a commit that skips hooks, it points to gh pr edit --attach for pull request screenshots.
- Fixed: a watched pull request no longer wakes its session about failing checks that already pass again; the dashboard checks GitHub first.
- Fixed: landing no longer runs decision-record tests a second time on top of the full test run, and a slow package download during setup no longer stops a landing.
- For alignment and spacing requests, agents now measure the elements you named and fix any gap of a few pixels before showing a screenshot. They can also generate images, such as mascots, with OpenAI or fal.ai using keys from your keychain.
- A session can now end sessions you named in your messages to it, or other copies of its own conversation. When several running sessions share a title, waiting on that title lists each one's id with where it works and when it was last active.
- The Inbox shows the right sidebar for the session you have open: its overview, changes, pull requests and the rest, as on the session page. It sits under the Inbox header, beside the list and the reader.
- The Pull requests page has a Labels column: each pull request's first label, then how many more, all of them on hover.
- Fixed: reviewer pictures on the Pull requests page are no longer cut off on the right.
- In the Browser's Studio, a take still generating is now a button: press it, or Session working at the top, to close the Studio and follow the session's work.
- Fixed: asking the Studio for takes while the session is busy no longer looks stuck; the message now says the session starts once its current turn ends.
- Landing no longer fails when a test file only ran out of time because the computer was busy: that file runs again on its own, and the landing fails only if it fails again.
- Fixed: a Pilot no longer hears that a step is free again when the session that worked on it ticked it just before it ended; the dashboard now takes in the session's last project changes before it looks at what the session left undone.

## 2026-12-09

- Fixed: in a fork checkout, putting the fork's pull request live no longer stops at the ship gate because gh points at the upstream repository; a git remote for the pull request's repository is enough.
- Fixed: a command that clones a folder and puts a PR live in the same call now gets a clear message, instead of "gh not found".
- Fixed: a check run in a scratch folder no longer stops the ship stage with "has no main or master branch"; the session's checkout is read instead.
- Fixed: a session waiting on its own background job no longer counts as idle, so the automatic stops on the Resources page, after the idle time or under memory pressure, no longer end the job it waits for; the idle time starts once the job finishes.
- Each provider's usage button at the top right now shows the account omp is using, the first one with quota left, instead of the most used-up one, and its list shows the accounts in omp's priority order.
- The Pull requests page's Filter menu now has a Label submenu: it lists the labels on your pull requests, with how many carry each, and keeps only the pull requests with a label you check.
- Behind the scenes: two choices kept only in agent memory, keeping the code-quality reviewer on Fable and running chained tool calls in one script, are now written down as decision records.
- Shipping a pull request no longer stalls on Cursor Bugbot: the ready step now waits up to fifteen minutes for Bugbot to finish reviewing instead of turning the session back to retry.
- Suggested prompts under a reply now sit in their own bordered boxes, in larger text, with a gap between them, and no longer reach up over the end of the reply. Hovering one shows its full text in a tooltip only when the prompt is cut off.

## 2026-12-08

- Fixed: a session now notices an account you connect while it runs, so it no longer fails with "Usage preflight blocked" when your other accounts are used up.
- When you ask a session to put a landing first, it now jumps ahead of the other landings waiting in line in that repository on this computer; the landing already running still finishes first.
- In the Browser's Studio, each frame now has a menu with Rename and Delete; double-click a frame to rename it too. A deleted frame can be brought back with Undo for a few seconds.
- Notices in the Studio now show over the page being compared, so they no longer cover Capture or Send to session.
- Fixed: while comparing a take with the original in the Studio, the Original label and the take's name now sit above the page, so they no longer hide its menu or logo.
- Fixed: takes in the Browser's Studio no longer all show the page's own title under the filmstrip; a take that only repeats it is named after its direction, such as Calm table or Order cards.
- The Studio has a new Nitpick button on a take: the session reviews the take and lists small fixes in a new Nitpicks tab, where you preview each one before and after, accept it into the take, dismiss it, or undo it, with Accept all and Undo all. A fix the take no longer fits shows as Outdated.
- The Studio has a new Point button: click one element of a take, type a change, and the session writes a new take that changes only that element; the element stays outlined on the take until you send the change.
- In a repository whose landings wait in line, a landing that cannot succeed now finds out before it waits: a branch that conflicts with main, has nothing new, or changes screens no screenshot saw is turned back in seconds instead of after the queue.
- The Browser has a new Studio button: capture a page of your app, ask for five takes or one improved take on it, flip through them under the page with the arrow keys, hold O to see the original, keep one with Enter, and send it to the session to build.
- The Studio now learns your app's style: each page you capture and each take you keep add their colors, corner radius, fonts and icons to a Style tab beside Ask, and every take request follows it. Edit the guide there; your edits stay, and a value you delete does not come back.
- Behind the scenes: tests check that the style guide keeps your edits, reads a page's styles and a kept take's styles, and is added to every take request.
- A session that claimed a step of a project's plan can no longer end itself before it ticks that step: it is told to tick the step once its work has landed, or to release it if the work is abandoned, so the Pilot no longer hears that a step is free again from a session that only forgot to tick it. Ending a session from the dashboard is unchanged.
