# What's new in omp-agents

Each update to omp-agents adds a few lines here, newest first, in everyday words.
The dashboard shows the same lines in Settings › What's new.

## 2026-12-07

- Behind the scenes: while the computer is short of memory and keeps reading data back from its swap, builds and test runs from all sessions now go one at a time instead of four, so they stop slowing each other down.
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

## 2026-12-04

- A reply's suggested next prompts now show right under its text, above its Copy and Fork buttons, instead of below them.
- On the Pull requests page, **Address comments** no longer shows on your pull request when every open thread from a person ends with your own answer.
- Your pull request no longer shows **Reply** when every open thread from a person ends with your own answer: it waits on the reviewer, so it shows as in review. The ship workflow skips those threads too, and after answering a reviewer who requested changes, the agent asks them for a new review on GitHub.
- The dashboard now reads your omp sessions into the Analytics stats on a separate thread, so the screen no longer freezes for a moment while it writes them.
- When a person reviews your pull request, the ship skill no longer drafts a reply to a thread that waits on the reviewer's answer, and after making a change they asked for it replies, then asks them on GitHub to review again.
- The ship status no longer shows "Reply to reviewers" for a thread where you wrote the last comment, or for a reviewer who asked for changes and whom you already asked to review again.
- A finished reply's suggested next prompts now show in the chat, as quiet ↳ rows right under that reply, instead of inside the composer; a row's number key shows while it is highlighted. A click now puts a prompt in the composer instead of sending it, and the All of them row and its 0 key are gone; number keys, Enter, Tab and marks still work from the empty composer.
- Behind the scenes: the starter kit's reviews and plans now run on Claude Fable 5.2 instead of 5.1.
- A Slack message an agent drafts now shows in a Slack message box, as Slack would show it, with a Copy for Slack button: the bullets, numbers, and links paste into Slack as real ones.
- Behind the scenes: tested with omp 19.4.3, whose new way of opening a saved session Resume and Fork now use, and the six fixes this app makes to omp now apply to 19.4.3.
- Behind the scenes: the starter kit's model-routing guide, design workflow and two maintainer tools now hold your installed changes: the review-model replay data, the Grok-last choice, the yampa screenshot folder, the UI references, and the branch-pruning rules for merged worktrees.
- Behind the scenes: the ship skill's template now holds the rules you had added only to your installed copy: check for an overlapping open pull request, no review while the design still changes, resolve dismissed threads, refresh the pull request's summary after each push, and compare the plan with the newest patterns.
- In the Inbox, the item you have open stays open when a new session or pull request arrives, instead of the reader jumping to the newcomer.
- In the Inbox and Pull requests filter menus, each option's count now sits right beside its name, and a long name is cut short with an ellipsis instead of pushing the menu wider.
- The Inbox no longer lists a pull request that a live session works on; that session's own row speaks for it.
- In the Inbox, a session you reply to leaves the list but stays open in the reader, so sending a message no longer jumps you to the next item; it takes its row again once it waits on you.
- The dashboard now deletes an ended session's worktree at background priority, so removing a large checkout no longer makes the dashboard spike to several cores and lag.
- Builds and test runs that a session you have open in a window starts now count as ones you are waiting on: they skip the wait for a busy machine and may take the slot kept free for you.
- Behind the scenes: new tests replay thousands of random action sequences on the live session lists and the Inbox (done, snooze, read, filters), checking each step against a simple model, so a duplicate row or a lost snooze fails a test before it reaches you.
- In the Inbox list, a pull request's icon takes its state's color (green open, gray draft, purple merged), the unread dot sits between the icon and the title, and each row shows the repository's logo and the author's photo.
- In the Inbox, a pull request's bar now holds its quick actions, such as Fix CI, Resolve conflicts, or Review, beside Approve and Merge, so you start one without scrolling its details.
- Ship now runs a logic review before it opens a draft pull request: a second model hunts the bugs that Bugbot used to find after the push, so fewer pull requests come back to fix comments.
- A pull request that conflicts with its base now shows Merge conflict on its badge in the Pull requests list, instead of Rebase.
- Agents now start a dev server as a background job instead of a named service, whose sandbox could not open your other repositories, so a yampa dev server failed to start from the Browser's Start dev server and from the design steps.
- Behind the scenes: a decision record now keeps the choice to leave yampa's `.omp/` folder out of git, its worktrees reading it from the main checkout.
- Behind the scenes: a capacity check, bun run capacity, measures each session's CPU and memory and estimates how many sessions this computer runs at once without lag.
- In the Inbox, when the item you are reading leaves the list, after you validate it, answer it, or it stops waiting, the reader opens the next item instead of jumping back to the top.
- Builds and test runs that agents start through the heavy-command queue now run at macOS background priority, wait while the machine's load is high, and keep one slot free for a command you are waiting on, so many sessions at once no longer make the dashboard lag.
- A new yampa worktree now gets its packages faster and with about a quarter of the disk: agents skip the post-checkout `npm ci` and run `worktree-deps.py`, which clones the main checkout's `node_modules` copy-on-write, then installs only what differs.
- A session that waits on you for 20 minutes, with no subagent, job, or service still running, is now discarded: its omp stops to free memory, its row stays in its workspace with a moon icon, and opening it picks it back up. Settings › Preferences › Discard idle sessions sets the minutes or turns it off.
- When sessions hold over 80% of memory or memory is under pressure, a new session first discards the oldest idle ones, and waits, listed under Waiting in Settings › Resources, while there is still no room; routine runs now run at macOS background priority.

## 2026-12-03

- The Inbox list drops its All, Sessions and Pull requests tabs for Filter and Display, as in Linear's Inbox. Filter lists every type, status and read state with its count, plus each Workspace or repository; Display has Show snoozed and Show unread first, which this browser remembers.
- Inbox rows show their actions when you point at them: Archive session on a session, and on a pull request the quick action for its move, Approve, and Merge. The reader's bar of an open session has Archive session too.
- A session that finished its turn now stays in the Inbox as Finished until you mark it Done there, even when you already read it in its pane; it just loses its unread dot.
- A pull request's details have two new tabs, CI and Comments, on the Pull requests page and in the Inbox reader. CI lists every check, failing first, with how long it took, its state, a link to its run, and Fix CI when it applies; Comments lists every review thread and comment, open threads first, with the file and line, and Resolve or Unresolve. Their tooltips count the failing checks and the open threads.
- Inbox rows now start with a session or pull request icon before the title, and show the status as a colored badge on the line below, with its own color for each status, the strongest for Asks you and Fix CI, followed by the Workspace, the reason, and the age.
- New Inbox page in the sidebar: the sessions that ask you something, wait for you, or finished a turn, and the pull requests where it is your move, in one list. Pick an item to read it and act on it beside the list; Done or E takes it out, Snooze or S hides it for an hour, and J and K step through the list.
- A shipping agent now stops on a review thread a person started: it drafts a reply for you to approve instead of changing code, and it cannot push until you confirm.
- Where Cursor Bugbot reviews a repository, a shipping agent can put a pull request up for review only once Bugbot has reviewed its latest commit and every thread a bot opened is resolved.
- Behind the scenes: the ship skill now checks the latest repository patterns on every change that touches backend code, small changes included, and the decision records skill keeps only the lasting design choices you settle.
- A pull request's Summary tab no longer opens with the Merge checklist added earlier today: open review threads are back under Comments and the Checks section is back on Summary.
- Fixed: in a separate working copy of a repository, the screen, review and check lists the repository keeps out of git now apply too, read from the main copy unless the working copy has its own.
- When a pull request is stacked on another branch that was rebased or merged, agents now move only that pull request's own commits onto the new base with one script, instead of a plain rebase that hit conflicts on the old base commits.
- Behind the scenes: agents' test dashboards now run as background jobs and ignore leftover test git and GitHub settings, so they show your real pull requests and past sessions.
- When an agent fixes failing checks on a pull request, it can now only push once the local commands for exactly those failing checks pass, as listed in the repository's own list of check commands; without that list, any passing test still lets it push, with a warning.
- In a ship run or a landing, an agent that changed a screen now has to take a screenshot of it after its last edit before it can open, put live, or land the change; saying nothing about it no longer gets past the check. Changes with no screen are not affected.
- Agents now read code files with the read tool instead of printing them with cat, head or sed, so their edits stop failing on made-up file tags; piping a file into another command still works.
- A loop over worktrees, or a folder kept in a variable, now passes the checkout guard, which used to refuse it.
- Editing a scratch file under /tmp with sed is allowed again.
- Putting several pull requests live in a loop now tells the agent to write each number out, instead of saying the branch has no pull request.
- Ticking the review boxes of a pull request retries once when its description changed at the same moment.
- A commit made from an eval cell no longer makes the checkout guard think another session moved the branch.
- Behind the scenes: a commit that makes a doc too large to read whole is refused right away, instead of at landing time.
- The screen reviewer now also lists at most 3 small suggestions per review, the most useful ones; it still reports every real problem.
- The code quality reviewer now lists at most 3 small suggestions per review, the most useful ones, so you have fewer trivial fixes to make; it still reports every real problem.
- The Resources history now records, every minute, the biggest memory users and their command lines, with secrets hidden, so you can see which processes were running before macOS killed one for memory.
- Behind the scenes: the test data snapshot was refreshed and now holds 5 yampa pull requests.
- Behind the scenes: a new benchmark replays a large live session and times the worktrees list against an older version; it confirmed the faster worktrees list but found no faster loading of very large sessions.
- Behind the scenes: agents and automated checks can start a test dashboard from a small anonymized copy of real pull requests, project memory and past sessions, refreshed monthly, when the real data isn't on the computer.
- In a ship run, an agent can no longer open or put live a pull request that changes a screen while its last reply says nobody looked at it ("no screenshot", "I didn't open it in a browser"); it has to open the page headless and attach before and after screenshots first. Changes with no screen are not affected.
- The same goes for landing: an agent can no longer land a branch that changes a screen while its last reply says nobody looked at it.
- HTML pages in the Artifacts tab that use UI SDK components now take the dashboard's colors, with its blue on switches that are on, and switch with it between light and dark.
- A skill map in a conversation, such as the one a tutoring session shows, now draws as levels you can read at a glance: the topic, the overall progress, and five segments per skill with what each level means, the skill being worked on highlighted.
- Agents started from the dashboard now know they can show a skill map this way.
- A long chart title in a conversation now wraps onto more lines instead of being cut off.
- **Continue all** and **Resume all** now bring sessions back one at a time and restart their turns 20 seconds apart, so a dashboard that restarted because memory ran out no longer runs out again right away.
- Behind the scenes: the agent preview settings test loads its settings in one helper process instead of three, so it no longer times out when the computer is busy.
- Agents now say up front how they will prove a task done (a test, a screenshot or a number) and report that result at the end, and the new-session box asks for it; in a ship run, the code-quality review also reads the plan before any code is written.
- Agents can now open and screenshot local pages, such as a smoke dashboard or a yampa dev server, with `scripts/browse.ts`; it also lists the page's console errors and failed requests. Obscura can't reach localhost and the Chrome DevTools tools are broken right now.
- A pull request whose CI or review comments still fail after 3 fix rounds now stops the agent, which proposes splitting the pull request or running the failing CI jobs locally before it pushes again. While fixing CI, the agent can only push once a test, typecheck or lint passed after its last change.
- The impossible list was rerun on the newest model: five tasks agents could not finish now pass, from watching tooltips move in a headless browser to explaining missing CI runs, and the two left say what to try next.
- Behind the scenes: the artifact save tests start at most three helper programs each instead of up to seven, so landing a change no longer fails on them when the computer is busy.
- When the computer is overloaded (a load of 2 per core) or short on memory, routine runs and scheduled messages, the automatic continues after a usage limit included, wait and start once it eases, so a busy Mac no longer piles more sessions on itself. Settings › Resources shows the load and lists what waits. What you start yourself never waits.
- The Canvas works better from the keyboard: Tab goes from frame to frame without getting stuck in a page, a frame's name shows a clear focus ring, and V, I, and H switch tools from inside a page; its outlines, and the Browser's Select outlines, now follow a light or dark theme switch.
- Behind the scenes: agents start their test dashboards on a fresh read-only copy of real pull requests, project memory, and past sessions, so their checks run on real data.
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
