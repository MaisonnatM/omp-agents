# What's new in omp-agents

Each update to omp-agents adds a few lines here, newest first, in everyday words.
The dashboard shows the same lines in Settings › What's new.

## 2026-12-24
- Settings, Files now lists the starter kit files you edited that are missing lines from the latest kit, and shows you those lines.
- Fixed: agents can now open another project's memory when its folder is written starting with ~.
- Fixed: the Artifacts tab now also shows an artifact the agent saved from inside a code cell, when the cell printed the save's result.
- When a provider's connection drops and ends a turn, the session now continues about 10 seconds later instead of after a minute or more.
- The Check out menu is gone from a pull request's header; the command that checks it out is still there to copy.

## 2026-12-23
- Behind the scenes: tested with omp 19.8.12, with our own fixes to omp carried over to it.
- You can now answer a session's question while you look at its images large: the question shows under the image, and what you picked or typed stays when you close it.
- When a project's Pilot asks you something for one of its step sessions, the question now says which session your answer goes to, and that session gets your answer word for word instead of the Pilot's summary of it.
- Fixed: a project's step no longer becomes free while its session still works on it, such as when you or the Pilot resumed that session right after it ended. The Pilot hears of it only once the session has really stopped.
- When a session writes to another one that is busy, it now learns that the other is in the middle of its work, and sees the messages it has not read yet, so their messages cross less often.
- Behind the scenes: ship now saves its list of recent code changes where its reviewers look for it, so they check new work against it instead of finding nothing.
- You can now comment on lines of a session's Diffs tab, or on text you select in a Markdown artifact. Your comments wait above the message box and leave with your next message.
- Behind the scenes: agents are now told to save a file to the Artifacts tab directly, since one saved from inside a script never showed there.
- Fixed: the ship workflow no longer refuses a fix whose test was saved first, on its own, when that test's file name does not look like a test.
- Fixed: the ship workflow no longer asks for the same tests again after a step that changed no project file, such as reading the history, opening the draft pull request, or writing its description in a temporary folder.
- Fixed: the ship workflow now accepts tests whose output is saved to a file first, when the command still ends with the tests' own result.
- When a session's folder has been deleted, the ship workflow now says so and names the folder, instead of saying that a program is missing.
- Fixed: on Windows, Update dashboard now works when the new version needs a newer Bun. It used to go back to the old version and ask you to run bun upgrade, which did not help.
- What you mean by your own words in one project is now kept in that project's memory, so agents working in your other projects no longer read it. Words that hold everywhere stay in your global instructions, and the daily Learn my words routine sorts new ones the same way.
- The starter kit's instructions no longer name particular projects, and tell agents to keep a rule about one project in that project.
- Behind the scenes: the check that runs a decision's tests no longer fails them because the computer is busy.
- The starter kit now sets up Claude Opus 5.6 as the main model, for new sessions, deeper reviews and helper agents.
- The starter kit's council now asks Claude Opus 5.6 and GPT Sol 6.2, next to Gemini Pro.
- omp-agents now needs Bun 1.5.0 or later: run bun upgrade if it says so when it starts. The version before sometimes missed that a program had ended.
- Behind the scenes: tests no longer fail because the computer is busy; they wait for what they check instead of racing a clock, so a failure now means a real problem.
- A session that asks you for something now stays in the Inbox when it stops while idle or is interrupted, until you mark it Done; you can resume it from there to answer.
- Clicking a session's notification now opens the Inbox on that session.
- Agents now suggest what to send next whenever they wait on you, even when their reply asks you a question or ends on screenshots; a click can answer the question.
- Fixed: after omp updated itself, the dashboard installed the matching omp package but stopped before adding its own fixes; it now finishes the job.
- Rebase N behind, at the top of the Pull requests page, now starts on the first click. Merge N ready still asks you to confirm.
- Clear all on the Notifications page now clears on the first click, and a message lets you undo it for eight seconds.
- You can now see when a reviewer's approval was withdrawn on an open pull request, and after which commit, in the list and in its details, with Ask again to request a new review from a person.
- A session's Playground link now shows as soon as the session serves a playground, and when its server has stopped, a click starts it again and opens the page.
- When omp updates itself, the dashboard now installs the matching omp package with its own fixes in the background.
- Fixed: Keep rebased now tries a pull request again when the computer cut its rebase short, instead of stopping on it.
- Fixed: the ship workflow no longer refuses a step because of an old plan when the same request brings a corrected one.
- Behind the scenes: the agent guide now says how to explain a changed test in a commit, which the commit check had refused nine times in two days.
- Fixed: a scheduled message no longer fails when the dashboard restarts while that message's session is still being reopened; it goes once the dashboard is back.
- Fixed: a session that was working on a pull request when the computer restarted can be resumed again, by you or by a scheduled message; it could be refused because the pull request still counted as taken, by that very session.
- In a conversation, each step an agent takes now shows its action in bold with the details in a lighter grey, on up to three lines. Hover over a step to read more of a long one.
- The questions an agent asked you now show at the moment they were asked, instead of all at the bottom of its work. The card is easier to read: it says how many you answered, and shows each answer in full under its question.
- Starter kit: agents now follow a design guide of each project's own, with its look, the apps it takes inspiration from, and the screens you accepted or turned down, and they add your new verdicts to it.
- Starter kit: when you leave the look open, a separate judge now compares the result with that guide and sends it back up to twice before you see it, and it starts only once the agent has looked at a real reference.
- Starter kit: every screenshot an agent takes now comes with a list of the edges that miss each other by a few pixels, so it can fix them before you notice.
- Notifications now tell you when a subagent still uses an older Claude, OpenAI, Gemini, or Grok model than the newest one you have, and name each agent to change.
- Notifications about newer models for your model roles and fallbacks now cover Gemini and Grok too, not only Claude and OpenAI.
- The starter kit now sets up the newest Claude and OpenAI models for its model roles, fallbacks, and helpers.
- Fixed: a message with two prices written the French way, with the dollar sign after the amount, no longer shows the words between them as a garbled math formula.
- How much is left on each provider's plan now shows at the bottom of the left sidebar, on one line with each provider's logo and percentage, instead of in the window's top bar. Click one to see its accounts and when they reset.
- The page now starts at the top of the window while the left sidebar is open, since the empty bar above it is gone. Notices show just under the page's title.
- A project's Pilot on another computer now shows in the sidebar: its session comes first with the ship mark, and the mark sits beside the project's name while the Pilot is not running. The project's page also says who that Pilot waits on.
- Fixed: starting or resuming a session no longer fails after omp is updated or reinstalled while the dashboard is open; the session now runs the omp that is installed at that moment.
- Behind the scenes: when an agent builds a change on top of another open pull request, ship no longer stops it because of that pull request's files; it checks only what the change itself adds.
- Behind the scenes: the short test report agents read no longer counts a test file that fails to load twice on the newest Bun, which had blocked every merge from a computer that uses it.
- Behind the scenes: tested with omp 19.8.11, with the runtime patches ported to it.
- Behind the scenes: the test copy of the dashboard now starts on a computer that lacks one of the usual project folders, instead of stopping with an error.
- Behind the scenes: agents now start each part of a long job only while the Mac is plugged in, and can pick the job up where it stopped, so a sleeping Mac no longer costs hours of work.

## 2026-12-22
- Behind the scenes: tested with omp 19.8.10, with the runtime patches ported to it.
- Behind the scenes: on Windows, the guards that watch what agents run now recognize temporary folders, a repository named by its full path, and files changed outside the session, as they already did on a Mac.
- Fixed: the pictures that a session on another computer shows you, in a question, in its messages, or in the Review tab, now appear; they were looked for on this computer and left out without a word.
- You can now read in a conversation what an agent asked you and what you answered: a card shows each question with your answer under it, or says that you closed the form or sent a message instead, where a line of raw code used to show. Click a question to see its details and the options you left.
- Behind the scenes: when tests fail on a busy computer and their files are run again one by one, a test that is skipped the second time no longer counts as passed, so the failure stays.
- Fixed: a session could refuse to resume because another running session had only been sent a message naming its pull request; now only a session that works on that pull request, or was started for it, holds it.
- Fixed: a question an agent asked you no longer disappears when another session sends it an urgent message; the message waits for your answer, then goes through.
- Behind the scenes: when a routine lands a branch on a Mac, its checks now run at full speed instead of in the background, so they no longer run out of time while the computer is busy.
- A project's page now says beside the Pilot who it waits on: you, GitHub checks, the next step done, or nothing left to start.
- Pinning a session is gone from the sidebar, the right-click menu, and the command menu. Sessions you had pinned are back in their usual place in the sidebar.
- Behind the scenes: ship no longer asks for a check again because of an older change an agent made from a script cell; it now counts that change at the moment it happened.
- Behind the scenes: a check an agent runs while it also reads files or waits for a result now counts as proof, so it no longer has to run twice.
- Behind the scenes: an agent that rebases its branch while another quick command runs is no longer told that someone else switched its branch.
- Behind the scenes: an agent may now change a throwaway copy in the temporary folder with a script, even when it names the file by its short path.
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
