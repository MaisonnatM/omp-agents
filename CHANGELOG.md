# What's new in omp-agents

Each update to omp-agents adds a few lines here, newest first, in everyday words.
The dashboard shows the same lines in Settings › What's new.

## 2026-12-22
- Behind the scenes: ship no longer asks for a check again because of an older change an agent made from a script cell; it now counts that change at the moment it happened.
- Behind the scenes: a check an agent runs while it also reads files or waits for a result now counts as proof, so it no longer has to run twice.
- Behind the scenes: an agent that rebases its branch while another quick command runs is no longer told that someone else switched its branch.
- Behind the scenes: an agent may now change a throwaway copy in the temporary folder with a script, even when it names the file by its short path.
- Fixed: a session could refuse to resume because another running session had only been sent a message naming its pull request; now only a session that works on that pull request, or was started for it, holds it.
- Fixed: a question an agent asked you no longer disappears when another session sends it an urgent message; the message waits for your answer, then goes through.
- Behind the scenes: when a routine lands a branch on a Mac, its checks now run at full speed instead of in the background, so they no longer run out of time while the computer is busy.
- A project's page now says beside the Pilot who it waits on: you, GitHub checks, the next step done, or nothing left to start.
- Pinning a session is gone from the sidebar, the right-click menu, and the command menu. Sessions you had pinned are back in their usual place in the sidebar.
- Behind the scenes: the ship guide now tells agents to read a check's result before they record a step, and how to list test files in their plan, so ship stops them less often.
- Behind the scenes: the Daily harness loop now looks up what the dashboard already does in the usage guide, since the page it was told to read is gone.
- Behind the scenes: the trial that sends an agent back to check its work now also notices a change someone else makes at the very moment the agent finishes its turn, which it used to take for the agent's own.
- You can now see when a session repeats a prompt with the loop command: a Loop badge at the top of the conversation says whether it is waiting, running, or paused, how many repeats it made or how much time is left, and what it checks before each repeat.
- Behind the scenes: the token cost notes that the weekly cost check reads are back, with the rule for when helpers can move to a cheaper model.
- Behind the scenes: tested with omp 19.8.9, with the runtime patches ported to it.
- Behind the scenes: the trial that sends an agent back to check its work now warns it, before it answers you, when the code changed after its last passing check, and no longer mistakes its own reminder for a problem you reported. It stays switched off until a new trial passes.
- Behind the scenes: the trial that sends an agent back to check its work no longer makes it overwrite a file that someone else changed between two of its turns; it names the file, reports a failure there, and leaves the choice to you. It also stops when the agent says its work is not verified and asks you to decide, recognizes a check that waits in the shared queue, and notes in the conversation's file each time it gives up. The trial stays switched off.
- Behind the scenes: ship keeps counting a passing check after more commands that only read, such as sorting a list or checking a pull request in a named repository, and when a formatting check runs beside the tests in another folder.
- Behind the scenes: an agent can no longer move your main branch on this computer with a low-level command, which skipped the checks a merge goes through; it is told to ask you first and how to do it properly.
- Behind the scenes: the reminder to wait for a shared slot before a build or a test suite is back in the instructions every user of the starter kit gets, not only in the maintainer's.
- The Board's cards now show what each session is asking you, its last reply, or what it is doing, so you can decide without opening it. Empty columns take less room, and on a phone the columns stack.
- Notices now show one at a time, in the empty middle of the window's top bar, instead of piling up over the page; in a narrow window or on a phone they sit just under the page's title.
- Small grey text, such as ages, counts, and section names, is darker in light mode and brighter in dark mode, so it is easier to read on every screen.
- In the Inbox, each row's age sits beside its title and the reason comes first; the button that takes an item out of the Inbox now reads Done.
- On Pull requests, a merge conflict no longer spills out of its badge, cut-off branch names are gone, and the header says only when the list was updated.
- A session named after a skill or an attached file now shows only the words you wrote, and session titles line up in the sidebar.
- Picking something in a session's right-click menu in the sidebar, such as Archive session, no longer also opens that session: you stay on the page you were on.
- In a conversation, long lines of plain text in a code block now wrap instead of being cut off.
- The usage figures at the top now say how much is left, and fit on a phone; on the smallest phones the pages no longer slide sideways.
- On the Board, the card of a session you are ending now says so until it is gone.
- Behind the scenes: dictation is ready for the next omp version, which also reports how loud the microphone is; those reports will no longer be mistaken for the end of your recording.
- Behind the scenes: agents are reminded again to wait for a shared slot before a build or a test suite; the reminder had moved to a guide they did not open, so parallel sessions could overload the computer.
- Behind the scenes: an agent that ends its reply without a valid check of the code it changed can now be sent back to run that exact check, at most three times, without committing or publishing anything you did not ask for. This is switched off until a trial shows it never calls failing work verified.
- The Linear tab now reads issues through Linear's current tools, so it keeps working if Linear switches off the old ones.
- Fixed: a ticket an agent creates or updates with Linear's current tools now shows on its session, and the tickets it reads show among the session's sources.
- Fixed: Start dev server in the Browser now asks the session for the server in the way the current omp accepts, so the session no longer tries an option that is gone.
- Fixed: the ship workflow and the Linear guide now name Linear's current tools, so agents find your ticket, post the plan, and link the pull request without guessing.
- Behind the scenes: the guides agents read for starting servers, asking you questions, and reviewing design and code were checked against the current omp, and outdated or needlessly forceful wording was fixed.
- Behind the scenes: a new test fails when a guide tells agents to use an option omp's command tool no longer has.
- Fixed: a conversation that was already open when a new model came out could not switch to it; it now looks for the new model first. This applies to conversations you start or resume from now on.

## 2026-12-20
- Fixed: on Windows, landing a branch could stop at once with "trial merge failed with exit 66" and no other message, even though the branch merged cleanly; the check that tries the merge now starts git the same way as the land's other steps.
## 2026-12-21
- You can now click a project under a paired computer in the sidebar to open it here, with its goal, plan, decisions, activity, and running sessions; the flag before its name folds its sessions.
- While that computer is online, you can tick, add, edit, and remove the steps of its plan from here; the rest of the project is still changed on that computer.
- Fixed: when Zen has several profiles, the Memory page now reads the bookmarks and the x.com sign-in of the one you used last, not of an old one.
- A routine whose session does not start in time now tries once more, instead of dropping that run.
- A project's Pilot no longer hears about a step session that just finished; it is told only when that session still runs 10 minutes after its last step was done.
- Behind the scenes: when a landing's tests run out of time on a busy computer, the message now says so, instead of telling the agent to fix its branch.
- Behind the scenes: ship keeps counting a passing check after a push when its line first puts a tool's folder on PATH, and counts one followed by a multi-line commit message or by commands grouped in parentheses.
- Behind the scenes: agents are now told up front to change a file with their edit tool, even a throwaway one, instead of a command the safety check refuses, which had cost 141 refused commands in three days.
- When GitHub refuses to turn on auto-merge because a pull request can already merge, its merge now shows Can merge now, names the checks that failed but are not required, and offers Merge now with the same method.
- Behind the scenes: ship now counts checks run with `set -o pipefail`, piped into `tail`, or in two folders of one repository, and no longer voids them when a later command only reads, such as `gh pr checks`, `git status`, or a command sending its output to /dev/null.
- Each paired machine's folder in the sidebar now lists that machine's projects, with how much of each plan is done and its sessions under it; an online machine shows even when no session runs there.
- Settings › Machines opens another computer's sessions even when it runs a slightly different version of the dashboard; it asks for an update only when the two versions exchange messages in different formats.
- New in Settings: SSH access shows whether this computer's SSH server is on, turns it on with one button, and lists the keys allowed to sign in, with Add key and Remove.
- SSH access shows the ssh command to sign in to this computer, ready to copy.
- Behind the scenes: a test comment that still named omp 19.7.1 now names 19.8.6, the version omp-agents runs on.
- Settings › Machines now has Allow SSH on each online machine: it lets this computer sign in there over SSH and shows the command to copy.
- On a Windows machine, Allow SSH opens a permission prompt on that machine, and the dashboard tells you to accept it there.
- Behind the scenes: the type check now installs the desktop app's packages when a fresh copy of the code lacks them, so it no longer fails there.
- Behind the scenes: agents working on omp-agents itself are now told to land their work directly instead of starting the pull request workflow.
- Behind the scenes: why Keep rebased pushes only when a pull request needs it is now written down for whoever changes it next.
- Behind the scenes: tested with omp 19.8.6, with the runtime patches ported to it.

## 2026-12-19
- Behind the scenes: the dashboard now waits longer for omp to report its version on a busy computer, so the harness check no longer stops early.
- Fixed: pressing Escape no longer throws away a question or an approval a session is waiting on. An Escape meant for a window you just closed, such as New session, could land on the question and dismiss it. Use the Dismiss button to drop one on purpose.
- Behind the scenes: the ship guide now tells agents how to write the line that runs their checks so a pass counts, and to run the checks again after their last edit, which saves the retry each refused check cost.
## 2026-12-21
- Fixed: Update dashboard in the omp agents app on Windows starts the new version again instead of undoing the update. A revert on 2026-12-15 had dropped this fix.

## 2026-12-18
- Projects: when a step session is done, has landed its work, and sits idle with nothing left unsaved, the dashboard now ends it on its own and notes it in the project log, so the Pilot no longer spends a turn on it.
- Behind the scenes: ship now keeps a passing test in a repository that links one folder to another, such as yampa's skills folders, and the format check it asks for no longer cancels that pass, while a formatter that rewrites files still does. When a later command cancels a test that ran on its own, ship now names that command instead of asking to run the test alone.
- A merge that stopped because someone pushed to its branch now lists the new commits and offers Merge new head, which merges the branch as it is now with the same method once you click it.
- Keep rebased, under Display then Repositories on the Pull requests page, now lets you pick which pull requests it rebases when main moves: Approved only, as before, or Every pull request behind, like Rebase N behind does for you. Each push reruns CI and makes review bots such as Bugbot review again, so Every pull request behind costs more. It leaves a pull request in the merge queue alone, rebases each one once per change to main, and waits after a conflict until the branch or main moves.
- Starter kit: the maintainer profile no longer installs the mma-mode, best-in-class, or docs-and-changelog guides. They never ran on their own, and the docs guide repeated a rule the harness already states.
- Starter kit: the code-quality review that runs before a pull request now starts the reviewer the kit installs, so it also works on a fresh install.
- Starter kit: the Apple design, Emil design, and beautiful shadows guides now load only when you call them by name, so they no longer compete with the interface polish guide for the same request.
- Behind the scenes: the model routing and learning coach guides no longer load on requests they do not cover.
- Behind the scenes: the rules for subagents that edit files now agree with each other, so competing attempts never share one checkout.
- Behind the scenes: Poteto mode now names the right folder for past session transcripts.
- Behind the scenes: a test now fails when a kit file tells agents to start a reviewer or helper the kit does not install.
- Behind the scenes: before a draft pull request or the ready gate, ship counts a passing test only while the files read as when it ran, so a command, a subagent, or a changed test script that rewrites them after it means running the tests again, and putting the files back does not.
- Behind the scenes: a ship session that runs all in one turn, as on Cursor, can now record a draft pull request or the ready gate after its tests pass.
- Ship and land now refuse a fix that changes the test it was approved against after the fix, or changes the landing checks or the local CI map in the same branch as the fix. A change to those checks lands on its own branch and always gets the full review.
- Starter kit: agents now read the UI SDK guide and this Mac's rules for servers, test runs, and long jobs only when a task needs them, so every session starts with about a quarter fewer standing instructions.
- Starter kit: agents now screenshot a local app with a headless browser script that works in any repository, since the reading browser refuses local pages, and the design critic uses it too.
- Behind the scenes: the browse script now refuses a smoke server started before the last edit, so a screenshot always shows the current code, and the smoke server refuses a port already in use instead of rebuilding another server's test data.
- Behind the scenes: each repository can now list, by folder or file pattern, the checks a finished change must pass, and ship notes which of them did not pass after the last edit when it records a draft pull request or the ready gate, without blocking anything; omp-agents lists its agent tests, typecheck, and lint, as its agent guide asks.
- Starter kit: asking for a review of a branch or pull request now starts a code review; the interface review runs only when you name the interface or design.
- Behind the scenes: agents in Poteto mode no longer open pull requests themselves, agents know which question format wins in each flow, and the model guide now says that Cursor models can start subagents and ask questions.
- Pull requests: a merged pull request now shows Later commit merged when the dashboard merged a commit pushed after you queued the merge.
- Starter kit: the Python caches that tests leave beside the kit's scripts are no longer copied into your omp agent folder.
- Behind the scenes: removed an old patch for omp 19.4.8 that nothing applied since the move to omp 19.7.
- Behind the scenes: the changelog trim before each commit now trims the staged copy itself, so a commit retried after a hook refused it no longer leaves the trim out of the commit.
- Ship's checks before a Fix CI push, a draft pull request, or the ready gate no longer count any test, typecheck, lint, or format check whose failure the rest of its command line hides, such as one piped into tail or followed by || true, unless pipefail or set -e makes the failure show.
- Ship now keeps a pull request from opening or going live until the repository's format check, such as npm run format:check, passes after the last edit, when the repository's local CI map lists one. Three yampa pull requests failed CI's format check on 2026-12-17 after only their tests and typecheck had run.
- A project's Pilot now checks the pull request of a step whose session ended before ticking it: it ticks the step when the pull request merged, watches it when it waits on auto-merge, and starts a fresh session only otherwise.
- Starter kit: new worktrees made by worktree-deps.py link the main checkout's private .omp/rules folder again, so rules such as rule://front-layout resolve there. A revert on 2026-12-15 had dropped it.
- Behind the scenes: the browse script now signs in on its own to a page of a smoke server, so agents no longer pass the dashboard or token flags there.
- Behind the scenes: when the bash guard blocks printing the dashboard token, it now says a smoke server's page opens in the browse script with no flag.
- Behind the scenes: when a landing fails on an error thrown between tests, the report now names that error and its test file.
- Behind the scenes: a check of the agents' instructions no longer fails when it runs after the ship tests, so landing a change stops failing for no reason.
- Behind the scenes: the dashboard remembers which tool call an approval is for, even after a restart.

## 2026-12-17
- Behind the scenes: ship now reads each bot review comment's file and title, so a fix round can tell a repeated finding from a new one.
- Behind the scenes: tested with omp 19.7.1.
- Behind the scenes: ship no longer blocks reading the help of the command that opens a pull request, and counts Terraform validate and format checks as checks.
- A merge that waits on GitHub's auto-merge now follows a push to its branch and merges the new head once its checks pass, instead of stopping; a stack's line then says it merged a newer head. A merge GitHub refuses because the branch is out of date now updates the branch and waits again, and stops only if that update fails.
- The New session dialog now also says Already running when a running session in the same workspace was started with the same first line, or is titled with your prompt's first line.
- Nightly memory dreaming now covers every repository you worked in since its last run, not only the dashboard's own, and on Mondays checks the memory of every repository you used in the last month.
- Nightly memory dreaming now also proposes deleting memories a repository's own rules or docs already say, and proposes a change to those files when it would stop a mistake for good. A decision you state goes to a decision record, never to memory.
- The Friday routine receipt gets its new instructions, unless you changed them yourself: one added before the Board left kept counting Board tasks that no longer exist.
- The Daily harness loop now keeps a record of every harness failure it finds, the fix that landed for it, and whether the failure came back after that fix. Each run says how many fixed failures came back, compared with its previous run, so you can see whether its fixes hold.
- Behind the scenes: the ship skill now tells agents to fix a bot comment found before a pull request goes live without logging it as review work, a step ship refused four times today.
- You can now give the dashboard a custom theme: ask any session for the look you want, with its colors and an animated background, then pick it in Settings › Preferences › Custom theme.
- A custom theme updates on screen a few seconds after the agent changes it, and Settings says what is wrong with one it cannot use.
- Two ready-made themes, Aurora and Paper sun, come with the dashboard-theme skill as a start.
- Each workspace with JavaScript packages now gets an Update dependencies routine, off at first: once on, every Monday and Thursday it updates the packages with the workspace's own package manager, lists what their release notes suggest, and ships the change the way that workspace ships its work. Turn it on in that workspace's Routines tab.
- Each workspace that is a git repository now gets a Prune merged branches routine, turned on: on weekday mornings it deletes the local branches whose work is already on the main branch, landed, squash-merged or never pushed, and keeps a branch a worktree uses or one that changed in the last day.
- A new Learn my words routine, off at first, reads what you typed in your sessions each evening and adds the words you use in your own way to the My words list every agent reads, so agents stop misreading them. Turn it on in the Routines tab.
- Fixed: on a new install, agents can call the dashboard without ever printing its access token. The helper they were told to use was missing from the starter kit, and it now finds the dashboard on any port.
- The Weekly harness review is now part of the Daily harness loop: on Mondays the loop also looks back over the whole week, says whether last week's fixes held, and saves past failures to replay against the week's main fix.
- The Weekly harness review and the weekly retro leave your Routines tab, and the Daily harness loop gets its new instructions, unless you changed them yourself.
- Behind the scenes: a test now checks that pstack's skills keep their settings as shipped and stay hidden, so the old script that rewrote those settings is no longer needed.
- Fixed: routines in the dashboard's own folder no longer fail with "not trusted yet" after an update changes that folder's agent settings. Copies of that folder where branches and pull requests are checked out still ask before they run.
- Fixed: a routine run that started just as the dashboard restarted no longer shows as failed. The next check picks it up again, keeps the session it already started, or starts one.
- A new Cleanup routine runs every morning and is on from the start: it shrinks sessions idle for three days, removes worktrees nobody touched for three days, and clears caches that rebuild themselves. When it fails or leaves under 20 GB free, it starts a session that says why and lists what still takes room. Turn it off in the Routines tab.
- Keep rebased now pushes a pull request only when it conflicts, or when GitHub refuses to merge it until it is up to date with its base. Before, an approved pull request that something else blocked was force-pushed each time main moved, which restarted CI and Bugbot every time.
- Fixed: clicking a workspace in the sidebar folds and unfolds it again, its chevron sits back at the row's right edge, and its New session button shows on hover.
- Before an agent adds screenshots to a pull request's description, it now removes the older screenshots of the same change, so no outdated one stays.
- Fixed: the Pull requests page no longer warns about workspaces that are plain folders, such as /tmp or a folder of repositories; it warns only about git repositories with no GitHub origin.
- A new button under each agent reply shows it in simple French, with its technical words said plainly; click it again to see the original.
- A check that fails on three or more of a repository's pull requests now shows once on the Pull requests page, as likely broken on main, with a button that fixes it there; those pull requests wait on main instead of your move, and Fix CI on them leaves that check alone.

## 2026-12-16
- Behind the scenes: tested with omp 19.7.0, and the local omp patches carried over to it.
- Fixed: on Windows, the dashboard now reads how much memory is free, so routines, webhooks and other unattended work start there instead of waiting forever.
- Fixed: on Windows, agents are now stopped from deleting omp sessions, memory, or dashboard data with rm, and told to move them to the Trash instead, as on a Mac.
- Landings in a repository that queues them run their checks at the same time again, and only wait in line to push: a short landing no longer waits an hour behind the long ones. A landing whose push lost the race keeps its checks when main moved only in files it does not touch.
- Ship now counts tests and linters run through pnpm exec, npm exec, bun x or dlx, and pnpm or yarn running vitest or eslint directly, as proof the change works.
- Fix CI keeps counting its rounds when a push or a rebase leaves the pull request with no checks yet, so a check that keeps failing still stops it after two rounds.
- Behind the scenes: the harness ladder now counts a fix landed through a merge that names the session.

- Starting a new session with the same request as a session already running in that workspace now shows "Already running", with a button to open it or to start anyway.
- Ship no longer takes a screenshot you look at again after editing a page as proof of the change. Take it again, or take a new one, after your last edit.
- Sessions that Fix CI, Resolve conflicts, Address comments, or Babysit until merged start now sit in a new Repairs section of the sidebar, out of your Workspace and the Inbox, while they work or wait on GitHub. One that needs you, with a question or work left for you, moves to its Workspace and the Inbox until you answer; one that finishes alone leaves the sidebar.
- These repair sessions are now told to decide what they can alone, never to ask you for it, and to list those choices in their final reply.
- When Keep rebased stops on a conflict, it now starts a Resolve conflicts repair session for it once, or sends it to the session that already owns the pull request. It waits while memory is short, as routines do.
- Ship no longer asks you to rerun the tests before opening or readying a pull request when the edits since they last passed changed nothing, such as saving a file as it was or undoing a change.
- The rail of turn lines on a conversation's left edge is gone; ⌃⌥↑ and ⌃⌥↓ still step between turns, and the chat history still jumps to a prompt.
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
