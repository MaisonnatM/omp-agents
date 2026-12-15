# What's new in omp-agents

Each update to omp-agents adds a few lines here, newest first, in everyday words.
The dashboard shows the same lines in Settings › What's new.

## 2026-12-15
- The decision-records check now finds a repository's records in docs/decisions, decisions, docs/adr or doc/adr on its own, so yampa's decisions folder works without naming it.
- Fixed: when landing stops a check that ran too long, the test workers it started now stop too, instead of running on in the background and slowing the Mac for hours.
- Fixed: on Windows, Phone access now finds Tailscale where its installer puts it instead of saying it is not installed.
- Fixed: on Windows, landing a branch no longer stops at its first step saying it cannot find sh, and a check that falls silent or runs too long is now stopped there too.
- Behind the scenes: every automated check of omp-agents now passes on Windows too.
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

## 2026-12-07

- Sessions running the ship workflow now get their pull request's status from the dashboard, which asks GitHub once for every session following that pull request, so many ship sessions at once no longer use up GitHub's limit and stop with a stale status.
- A ship session asks GitHub again right away only when a step needs the current status, such as the ready gate or marking the pull request ready.
- Behind the scenes: the tests of the heavy command wrapper's slots and of the desktop app's server restarts no longer wait on real seconds, so they stop timing out on a busy computer, and a desktop app test that times out now stops the server it started.
- The PRs tab in a session's right sidebar no longer shows a state icon between its name and its count.
- Settings › Resources now has a Heavy commands section: the builds, test suites, and browser runs from every session that hold one of the shared slots, which slot each holds, and the ones waiting for a slot, with why they wait and for how long.
- The ship workflow now asks Bugbot to review a draft pull request itself, once when the draft opens and again after a push only when Bugbot has not reviewed the new commit, so sessions no longer comment to start Bugbot on their own.
- The ship skill is now a short overview; each stage's full instructions come from the ship status, so a session reads them once per stage instead of rereading the whole skill.
- Agents can print source files with cat, head, tail or sed again; the guard that sent them to the read tool blocked too many ordinary reads.
- Landing now trims a CHANGELOG.md that has grown past 32 KiB before its checks run, so a long changelog no longer fails the landing.
- Settings › Workspaces now lets you change the order of your workspaces: drag one, or use its up and down arrows. The workspace picker and the directory pickers list them in that order, and so does the sidebar, which still shows workspaces with sessions first.
- Every session is now stopped from merging a pull request with the admin override or marking one ready through GitHub's API, the two ways agents got around the ship workflow's reviews and ready gate.
- Behind the scenes: tested with omp 19.4.8.
- Sending just a period or the letter c in a session, or another continue shortcut set in omp's settings, now resumes the agent as omp's terminal does, in place of sending it as a message.
- A message omp takes and then fails before the agent sees it now shows why in the session, in place of disappearing without a word.
- A project's Pilot and its step sessions now ship every pull request through the ship workflow, with its reviews and ready gate, instead of opening, marking ready, or merging it on their own.
- Behind the scenes: while the computer is short of memory and keeps reading data back from its swap, builds and test runs from all sessions now go one at a time instead of four, so they stop slowing each other down.
- Agents now treat the decision records as the one source of product decisions: each record names the files it covers, an agent that first edits one of those files is told which records to read, and landing refuses a new record that clashes with another or a record whose files are gone.
- Project memory now keeps facts and lessons only; product decisions go to the decision records.
- On a project's page, Make Pilot on a session in the Sessions card makes that session the project's Pilot and keeps the project's Sessions at once; it shows on every session but the current Pilot.
- A session discarded while idle now has Move to past, in its sidebar row's right-click menu and in its page's header, so it leaves its workspace folder for Past; interrupted sessions get the same header button.
- The decision records no longer contradict each other or the app: 44 out-of-date records are now marked replaced or retired, with new records for how things work today, and the glossary and keyboard shortcuts page drop the removed header tabs.
- The Pipeline page is gone from the sidebar; the Board still shows every running session.
- Rebase on main now moves only a stacked pull request's own commits when the one below it was rebased, force-pushed, or squash-merged, so the old copies of its commits no longer conflict.
- Rebase on main on one pull request now also rebases yours stacked above it, bottom first, in the same run.
- In the sidebar, a project now folds: hover its flag and click the chevron; the dashboard remembers it. Its name still opens the project.
- The + beside a workspace in the sidebar now starts a new session in that workspace, in place of a new project; New project stays on the Projects page.
- The Inbox now lists sessions before pull requests.
- Fix CI, Rebase, Resolve conflicts, and Reply on a draft pull request no longer ask the session to record its work with /ship, which refused it on a draft; last week that wasted about 100 steps.
- A vitest or git command run through the heavy command wrapper, or one with OMP_HEAVY_QOS=default, now leaves background priority even when its caller already ran at it, as the land check's test run does.
- Behind the scenes: the heavy command wrapper's tests no longer fail when run with a plain bun test on a busy computer, which gave each 5 seconds for scenarios that take 6 or more.
- Cmd+N starts a new session from anywhere in the desktop app.
- New session now opens as a large dialog over the page you are on, with everything the old page had, its animated background included; Esc or a click outside closes it and keeps what you typed, and its title and Start session button stay in view however long the draft grows.
- The sidebar no longer has a New session row; press Cmd+N, Cmd+Shift+O, or S, or use New session on the empty home or in the command menu.
- A new session you start while memory is short now shows up at once, asleep, in place of waiting on "Starting omp…"; it sends its first message once memory frees up, or right away when you click Wake now.
- The Pull requests page's Open tab now lists every live pull request you wrote in one table, whatever it waits on; drafts stay under Drafts and pull requests waiting for your review stay under All.
- A new session you start while memory is short now starts and works on your first message at once, in place of waiting on "Starting omp…"; the dashboard still puts idle sessions to sleep to free memory.
- The Pull requests page's Open tab now lists every open or draft pull request you wrote in one table, whatever it waits on; pull requests waiting for your review stay under All.
- A project's Pilot session now shows a small ship before its title in the sidebar, in place of the Pilot tag on the right; the ship turns amber while you pause the Pilot.
- A working session no longer shows a dot beside its title in the sidebar; a finished session waiting on your next message shows a still grey dot instead.
- Behind the scenes: front-end test runs no longer get pushed onto the slow cores when the computer is busy, and a test file that fails only because of load reruns alone and stops counting as a failure, so sessions stop chasing tests that aren't broken.
- Behind the scenes: test runs from several sessions at once now share the computer's cores instead of asking for more than it has, so more sessions can test at the same time without slowing each other down.

## 2026-12-06

- You can open the new Pipeline page to see every session running /ship as a row of its stages, from ticket to merged.
- The Pipeline shows when a session went back to an earlier stage, how many times, and why, such as to fix CI.
- The Pipeline also shows sessions that land straight on main without a pull request, as build, checks, and landed, with each failed check or conflict that sent them back.
- Behind the scenes: most of the notes written for coding agents are gone, replaced by checks that fail when a rule is broken, so agents read less and miss fewer rules.
- Behind the scenes: new checks catch mismatched tool versions, raw colors in the interface, badly formatted What's new lines, and code that crosses between the desktop app, the server, and the shared parts.
- Behind the scenes: a repeatable experiment now measures whether the notes for coding agents help them finish real tasks.
- Behind the scenes: the architecture and file layout notes for coding agents are gone too, after an experiment found they did not clearly help agents finish real tasks.
- Behind the scenes: new checks flag decision notes that point at code that no longer exists, interface building blocks changed without updating their patch notes, and an app icon changed in one format but not the other.
- Behind the scenes: the list of omp files the dashboard depends on is now data the release check reads, so checking a new omp release is more reliable.
- The sidebar's session rows are one line again: the command a working session runs no longer shows under its title. Hover the row to see it.
- The session running a project's Pilot now has a Pilot badge in the sidebar, Pilot paused while you stopped it, and always comes first in its project.
- A project's Pilot can now end its project's step sessions on its own: one whose work landed but that sits idle, or one that is stuck. It then starts a fresh session for any step left undone, so a project runs to done without you closing sessions.
- Fixed: a project's Pilot no longer stops when the dashboard discards its idle session to save memory. It stays in charge, and the next finished step wakes it.
- Fixed: while a step's session is discarded, the Pilot no longer sees that step as free, so it resumes that session instead of starting a second one for the same step.
- Fixed: step sessions now end themselves once their work lands, and send their questions and approvals to the Pilot instead of waiting on you, even when the Pilot forgot to say so.
- Fixed: archiving a Pilot session no longer leaves its project without a Pilot. Prompt it again and it keeps driving; use Stop Pilot to stop it.
- Fixed: a finished step no longer gets lost when the Pilot is busy waking up; the dashboard tries again a few seconds later.

## 2026-12-05

- The sidebar no longer has a separate Projects section: each project now sits in its workspace's folder, above that workspace's sessions. Hover a workspace and click + to start a project in it.
- The sidebar now shows the sessions of each computer in Settings › Machines in a folder named after it.
- The Inbox lists the sessions of those computers too, naming the computer each one runs on.
- You can now open a session on another computer, read it, send it prompts, answer its questions, rename it, and stop it, all from this dashboard. Its header names the computer, and the Inbox's Open opens it in a pane.
- The new-session page can now start a session on one of your other computers: pick it in the header, then one of its workspaces and models.
- While a computer is offline, its last sessions stay, marked Offline with when it was last seen, and their composer takes nothing until it is back.
- A new Machines tab in Settings lists your other computers that run the dashboard. Paste the link from Pair a phone on another computer to add it, then see whether it is online, offline, or needs an update, and rename or remove it.
- A project's page has a new Start Pilot button, which starts one session that runs the whole project for you.
- The Pilot asks its questions once, at the start, then plans the work and starts one session per step, each on its own branch.
- You choose how many step sessions the Pilot runs at once, beside the plan's progress.
- Step sessions ask the Pilot instead of you, and end once their work lands.
- The Pilot starts the next steps whenever a step is done, or a step session ends before its step is.
- Stop Pilot keeps the Pilot from starting new sessions, and Resume Pilot lets it start them again.
- Once every step is done, the Pilot writes a summary in the log and ends, and you get the project's done notification.
- Start Pilot shows again once the Pilot session ends.
- Keep going is gone from the project page, as the Pilot replaces it.
- The Inbox's status filter shows Finished once, for both sessions and programs.
- A session can now offer to start other sessions that run alongside it, such as one per independent step of its plan. A card asks which to start; only the ones you tick start, each on its own branch, and the first session can wait for them to finish.
- A project plan's step can now have a description under its short title. Point at a step and click the paragraph button to add one; click the description to edit it. Agents can set it too, and see it in their project brief.
- A project's page has a new **Notify when done** button. Turn it on and you get a single notification once every step of the plan is done, instead of following each step.
- A program running in the terminal panel can now show its status on its tab. An amber dot means it waits on you or failed. A blue dot means it finished; it goes away once you open that tab. Point at the tab to read the program's message.
- Scripts in another terminal and CI on this computer can now send their status to the dashboard, with the same fields a program in the terminal panel uses, and the dashboard keeps it for a day.
- The Inbox now lists those scripts once they wait on you, fail, or finish, with their message. Open one to read it whole, and click Clear status to remove it.
- Right-clicking a session that links no pull request and whose workspace has no settings page, such as one in your personal folder, no longer turns the dashboard blank; its menu opens. Its actions in the command menu open again too.
- An earlier reply in a session keeps its suggested next prompts. Clicking one forks the session at that reply and opens the fork with the prompt in its composer, ready to edit and send.
- A new Board tab shows every running session of every Workspace at once, as cards in columns: Asks you, To review, Working, Waiting, and Idle. Click a card to open its session.
- While a session works, the time at the right of its sidebar row now counts how long its current turn has run, instead of how long ago the session started. Its tooltip says "working for 12m". Once the turn ends, the row shows the session's age again.
- A working session's row in the sidebar now shows a second, muted line with what it is doing right now, such as the command it runs or the file it reads. It goes away when the turn ends.
- A folded workspace in the sidebar now shows a dot for its most urgent session: amber when one asks you something, blue when one finished a turn you have not read, a soft pulse while one works.
- The Workspaces menu shows the same dot on each workspace. Point at a dot to read what it means.
- New shortcut ⌘J (Ctrl+J elsewhere): jump to the next session in the sidebar that waits on you, a question or a turn you have not read, skipping the ones still working. The command menu lists it as **Open next session waiting on you**.
