# What's new in omp-agents

Each update to omp-agents adds a few lines here, newest first, in everyday words.
The dashboard shows the same lines in Settings › What's new.

## 2027-01-01
- After an internet outage, your sessions pick their work back up within about a minute of the connection coming back, instead of waiting up to an hour.
- Behind the scenes: agents can change their own throwaway files in one more common way without being stopped.
- Behind the scenes: writing a document that only mentions a screen no longer cancels the screenshot already taken of it.
- Behind the scenes: an agent that opens a picture still being made is now told to wait for it, instead of being told it does not exist.
- Behind the scenes: an agent left to work alone for hours now checks that the Mac is plugged in, and saves its work when the battery runs low.
- Behind the scenes: the daily harness check now reads its results in small pieces, so it no longer fetches the same ones twice.

## 2026-12-31
- When an agent gives you a command to run, a Run button now sits on it. It opens the terminal in the session's folder and starts the command.
- The notice for a new omp version now says when our own fixes are not ready for it, and what you lose if you update before they are.
- Each question an agent asks now offers « What do you recommend? » as an answer. The question still favors nothing until you pick it.
- Agents can again change their own notes with a small script, without being refused.
- Behind the scenes: an agent that opens a picture it cannot read now sees the real reason, such as its size, instead of being told to try again.
- Behind the scenes: an agent that changes several files at once is now reminded of the decisions that cover each of them.
- Behind the scenes: a test an agent starts with a time limit now starts on a Mac, and stops at that limit.
- Behind the scenes: tested with omp 19.9.1, with our own fixes to omp carried over to it.
- Behind the scenes: the full check of a new omp release no longer reports a failure that has nothing to do with omp.
- On a phone, each page now fills the whole screen under a single bar, instead of sitting in a frame under two bars. Back and Forward moved into the sidebar.
- On a phone, buttons, tabs, and sidebar rows are bigger, so they are easier to hit with a finger, and hints for keyboard keys no longer show.
- On a phone, the sidebar slides in, and a swipe to the left closes it. The button that starts a session in a Workspace now always shows there.
- On a phone, the memory list shows two lines of each memory, and the model settings fit the screen instead of running off its edge.
- On a phone, Resume now sits at the bottom of a past session, so the session's title has room at the top, and short messages show at the bottom of a page instead of over its first lines.
- On a phone held sideways, Settings no longer opens scrolled down, pages and dialogs keep clear of the notch, and the Routines and Providers pages no longer draw text over their buttons.
- In the Providers settings, a long account name now wraps onto more lines instead of being cut.

## 2026-12-30
- A build or a test in the session you are looking at now finishes much sooner on a Mac, since it no longer runs only on the slow part of the processor. Work in other sessions still gives way to it.
- Before building a new game, agents now ask how you see it, first or third person, and what the player does, when you have not said.
- Behind the scenes: tested with omp 19.9.0, with our own fixes to omp carried over to it.
- Behind the scenes: the check of a new omp release gives each test its usual time, and names every test that failed.

## 2026-12-29
- In a session's Project tab, the name of a plan step stays readable while a session works on it. The session now shows under the name when the panel is narrow.
- Only one full test run happens at a time on your computer, so two of them no longer slow it to a stop. A landing may wait for the other run to end.
- Agents can again clean up their finished copies of a project, and save example commands to a file, without being refused.
- Behind the scenes: agents check how many helpers can run at once before they start several, so less work sits waiting for a free place.

## 2026-12-28
- You can ask an agent to message a session on another of your computers, or to start one there; it tells you when that computer is offline.
- You can choose When calm and plugged in under Send later, and your message waits until your computer is not busy and is on its charger.
- When you say yes to merging a pull request, the agent no longer asks again before putting that same pull request live.
- Agents can again fix files in temporary folders with a short script, without being refused.
- Agents working in a separate copy of a project can read files that exist only in the main copy, and are no longer refused over text they add to a file.
- Agents can no longer edit the main copy of a project by accident through the current edit format.
- An agent that opens a picture a running command is still making now waits up to 20 seconds for it, instead of failing.
- Agents now run the last check themselves before they reply, instead of suggesting that you ask for it.
- A project's Pilot is told that a step session stopped only if that is still true once the Pilot is free to read it.
- Behind the scenes: the Daily harness loop counts a failure that comes back on a later day in the same session.
- Behind the scenes: before a pull request goes further, checks joined together before a closing group of commands now count, and so does a check that ran beside subagents, as long as no file was written meanwhile.
- A project's plan now names each step whose session waits on your answer, and a click opens the session at its question. Before, it only said that some step session waited.
- Removed: the Start session buttons and Select mode of a project's plan. The Pilot starts the sessions of the steps; to start one by hand, open a new session in the project and write what it should do.
- Settings › Extensions now says what reloading a running session picks up after a change: skills, commands, and agents. MCP servers still need a new session. Before, it named a command that does not exist.
- Behind the scenes: tested with omp 19.8.15, with our own fixes to omp carried over to it.
- Agents that work in a separate copy of a project now find its design guide and example images there. Before, opening one failed.
- Behind the scenes: agents know what the taste judge needs before they ask it, so fewer requests are refused.
- Dictation is gone from the message box: no more microphone button, Alt+M shortcut, or language row in Settings. Your Mac's own dictation still types into the box.

## 2026-12-27
- A morning brief can now sum up your repositories in one short page: the decisions that wait on you, what changed since the last brief, and the risk of the day.
- A brief that breaks its format, recommends an answer, or states something without a source goes back to the agent before you see it.
- A morning without any change sends nothing.
- Fixed: Settings sync no longer erases the descriptions of your projects' plan steps, nor turns off a project's Notify when done.
- Settings › Sync now says which files the last sync deleted: the count reads "Received 4 files, 1 deleted", and the list marks each deleted file. Before, a deleted file looked like one you had just received.
- Design guides now follow you: Settings sync carries each GitHub repository's guide, the sites you named as models, and the screens you accepted or rejected, with their images, to your other computers. They go through your private sync repository only, never to your team. To keep them on one computer, turn off **Design guides** in Settings › Sync.

## 2026-12-25
- An agent can no longer tick a plan step that another session is still working on; only that session or the project's Pilot ticks it, so a step shows as done only when it is.
- Fixed: when the folder where an agent ran its tests has been deleted, the ship workflow now names that folder and says what to do, instead of failing with an unclear error.
- Behind the scenes: the Daily harness loop now counts your prompts and answers from the dashboard's own activity, so its Friday comparison is right.

## 2026-12-24
- What agents remember about a project now follows you: Settings sync carries each GitHub repository's memory to your other computers, through your private sync repository only. When two computers changed the same memory, the latest change stays and you are asked nothing. To keep memory on one computer, turn off **Project memory** in Settings › Sync.
- Settings sync now runs on its own every 10 minutes, once you have done the first one by hand. When the same file changed on two computers, nothing is overwritten and one notification asks you to choose; it also tells you when a sync would delete many files or keeps failing.
- Agents now wait until a picture or a file is written before they open it, so fewer of their steps fail and start over.
- When the connection to an AI provider stays down for hours, such as overnight, the dashboard now keeps trying your stopped sessions every hour for about 12 hours, instead of giving up after half an hour.
- Agents now save the last checks of a pull request before they ask you to put it live, so that step is refused less often.
- Behind the scenes: agents now check a new decision record the same way landing does, so fewer landings are turned back.
- When you ask an agent to merge, its session now ends on its own once the work is on the main branch, unless something still waits on you. After a change to a screen, the agent leaves the page running and gives you its address without being asked.
- When you ask for something open, such as "improve this" or "make 5 protos", agents now first check that the base is right, such as a character's skeleton or a page's structure, and tell you in a few lines when it should be redone before any polish. A precise request still starts at once.
- On a big subject, a second agent now looks for the one reason the plan would fail before anything is built; you only see that objection when it holds.
- Rough design drafts now also go through the taste check before you see them.
- The sites and images you name as models are now kept in the project's design guide, once each, and agents say when a noted reason for a refusal is their own guess.
- At the end of a big piece of work, agents may now give you one idea you did not ask for, with its reason, instead of a list of up to three later ideas.
- Agents now ask you fewer and shorter questions: they decide alone what is easy to undo, no longer mark or pick an answer for you, always let you say you don't know, and give their opinion once you have answered.
- Fixed: a new session no longer waits, sometimes for many minutes, while the dashboard deletes the folder of a session that ended. The files now go in the background.
- Fixed: the ship workflow no longer asks for the same tests again when their command only sets the place in the queue, hides npm's own lines, lists files in braces, or names files with a quoted star.
- Fixed: the ship workflow now counts tests that took long enough to move to the background, once they have ended well.
- Agents may now change small scripts from the command line when those scripts are in a folder under code that is in no repository.
- Behind the scenes: tested with omp 19.8.14, with our own fixes to omp carried over to it.
- In a session's Overview tab, a long list such as Files or Subagents now stops at a maximum height and scrolls on its own, so the sections below it stay in reach.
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
