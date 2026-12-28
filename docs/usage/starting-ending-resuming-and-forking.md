# Starting, ending, resuming, and forking

- To start a session, press Cmd+N, or click **New session** on the empty home or in the command menu.
  The **New session** dialog opens over the page; the directory picker in the composer's bottom row, left of the model menu, shows the directory that omp will run in.
  No omp process starts and no row appears in the sidebar until you send the first message, so leaving an empty draft leaves nothing running.
  Esc, a click outside the dialog, or its close button closes it and keeps what you typed for the next time it opens.
  A private draft shows what ending it deletes under the composer, as **Private** below says.
  The directory is the selected workspace, else the open session's workspace, else the newest live session's, else the newest past session's, so a session in a linked worktree hands its repository's main checkout to the draft, which runs on its checked-out branch.
  To start in another directory, under **All workspaces** or a workspace, pick it in the directory picker, or press Cmd+Alt+P.
  It lists the workspaces the sidebar lists, and **Use** takes any directory typed into its search field.
  The message you typed stays in the composer.
  Sending the first message starts omp there and sends it the message.
  The message stays in the composer while omp starts, and also if the start fails, with the error above it.
  With a computer in Settings › Machines, the machine chip left of the directory picker, **This computer** at first, starts the session on that computer instead.
  It lists every paired computer; one that is offline or needs an update shows why and cannot be picked, and one removed from Settings puts the draft back on this computer.
  On another computer the directory picker lists that computer's own workspaces, with no **Create folder**, and asks you to pick one when it lists none; the model menu lists that computer's models, while the branch, dictation, scheduled sends, and the pinned skill stay off; the session opens in a pane once it starts.
  A start that computer takes longer than 2 minutes to answer fails with a warning that it may still start there; if it does, its pane opens in place of the error.
  A start that computer refuses for untrusted project code asks as here, and **Trust and start** trusts it on that computer.
  A start or resume of a task another session already works on in the same repository is refused before anything is checked out: the error names that task, links the session that has it, and gives its dashboard port and directory.
  A task is a pull request that the start names: through a quick action, a pull request URL that leads the message, or the argument of `/ship`, `/review`, or `/fix-pr`; a pull request mentioned anywhere else in the message is not one.
  Reviewing a pull request is a different task from working on it, so a **Review** session can run beside the one that implements it.
  Focus or end that session first; once it ends, the task is free again.
  When omp is ready, the dialog closes and the dashboard opens the session in the focused pane.
  A session that you start or fork in another workspace than the selected one switches the workspace picker to that workspace, so the sidebar lists it.
- A session that the dashboard started has the directory picker in its composer too; other sessions show their directory's name there.
  Picking a directory moves the session there, as omp's `/move` does: the transcript stays, and the header and the session's tools follow the new directory.
  The sidebar's workspace picker switches to the new directory's workspace, as for a session you start there, unless it shows all workspaces.
  The picker is disabled while a turn runs or waits on a question, since omp moves only an idle session.
  A typed `/move <path>` works the same way; in a session with no reply yet, the dashboard follows the move once omp writes the first reply.
  A session's agent can ask for the move itself: when it finds the work belongs in another directory, its `move_session` tool queues the move, and the dashboard sends `/move <path>` once the turn ends, so the session, its header, and the sidebar's workspace picker follow as they do for the picker.
  A turn that a queued message starts at once keeps the move waiting for the next idle end, and a move omp refuses shows its reason as a note in the conversation.
  Only a session the dashboard started has the tool; a session in a terminal still asks you to type `/move`.
- A session the dashboard started can wait on another running session: name that session with an `@session:` mention and ask it to wait, such as waiting for the session that builds the importer, then reviewing its branch.
  Its `wait_for_session` tool holds its turn until that session ends its turn with no subagent it waits on still running, asks you a question, or no longer runs, then hands it what happened and that session's last reply.
  It stops waiting after 60 minutes unless you ask for another limit, up to 240 minutes, and stopping its turn stops the wait.
  A session cannot wait on itself.
- A session the dashboard started can re-open a past session: name it with an `@session:` mention and ask, such as "re-open that session and rebase it on main".
  Its `resume_session` tool resumes the session as **Resume** does and can hand it a message to work on; a session that runs already just gets the message.
  A session that is working gets that message once its turn ends, unless the sender interrupts it: the message then reaches it right after its current step, as one you type while it works.
  While that session has a question open for you, such a message waits for your answer first.
  A session that runs on a computer added in **Settings › Machines** gets the message there; while that computer is offline, the agent says so instead. A past session there cannot be re-opened from here.
- A session the dashboard started can propose new sessions that run alongside it, such as one per plan step no other step waits on.
  Its `start_sessions` tool shows a **Start N sessions?** card listing each one's title, folder, branch, and first prompt line; only the ones you tick start, and the session gets their links so it can wait on them.
  It can propose one on a computer added in **Settings › Machines**, such as "create a session that does this on Windows": the card's row starts with **On** and that computer's name, and the new session shows in that computer's sidebar folder.
  It starts in one of that computer's own workspaces. While the computer is offline no card shows, and the agent says so. The agent can message that session, but cannot wait for it to finish.
- An agent can link another session in its reply; a click opens that session in the dashboard instead of a new tab.
- The draft's composer has the model menu at its bottom left, as a running session's does, without its Fast row.
  Extra usage, which changes every session's fallback list, is in **Settings → Models**.
  Until you pick one, it names the `default` role's model, such as **Opus 5.5**, which is the model omp starts on without `--model`.
  It reads **Default model** only when no `default` role names a model you are connected to.
  Context and the model search work as in a running session, and the curated models come from the draft directory's config.
  The effort choices come from the selected model's omp catalog entry.
  **Default** leaves omp's configured thinking level unchanged.
  Choosing a level starts the session at that level, for the model it was chosen on: choosing another model, or a directory whose `default` role names another model, resets the effort to **Default**.
  Models without selectable thinking levels offer only **Default**.
  Cmd+Alt+/ opens the model search here too, and Shift+Tab cycles the supported thinking levels after the catalog loads.
- A skill pinned in **Settings** shows as a toggle after the model picker, with the skill's name.
  While it is on, the first message goes through the skill, as if you had typed `/skill:<name>` before it, and the transcript shows the skill's pill.
  Click it to start this one session without the skill.
  It is greyed out when the directory has no skill of that name, and the session then starts without it.
  A first message that starts with `/` keeps its own skill or command and skips the pinned skill, so the toggle hides while the message starts that way.
- **Private**, the pill at the right of the page header, starts a session that is deleted with everything it wrote when it ends: its transcript, its subagents, its prompts in omp's history, and its title.
  It never shows under the past sessions, never resumes, and cannot be forked, and omp's memory and autolearn stay off for it.
  While it is on, the pill fills dark, the composer gets a dark outline, and the page shows under it what ending deletes and what stays: files it changes and commits it makes stay in the project.
  A private session shows a dark **Private** chip in its sidebar row and its header.
  It ends when its omp process stops, whether through **Archive session**, `end_session`, the idle session stop after **Stop idle sessions** in [Settings](settings.md) with a notice five minutes before, or a crash; a dashboard that was not running then deletes it at its next start.
- When a scheduled start's directory is in a git checkout, a branch picker sits after the directory picker; a new session's draft shows none and runs on the checked-out branch.
  The picker lists the local branches, the checked-out one first, then the most recently committed to, each with where it would run: `here`, the worktree that has it checked out, or `new worktree`.
  Picking the checked-out branch keeps the directory as it is.
  Picking another branch runs omp in the worktree that has it checked out, or adds a worktree for it when none has.
  Type a name that no branch has to create that branch from the branch picked before it, as GitHub's branch menu does; a new branch always gets its own worktree.
  A new worktree goes beside the repository's main worktree, named after both with each run of characters other than letters, digits, `.`, `-`, and `_` turned into `-` (`~/code/webapp-fix-login` for `fix/login`).
  Hovering the workspace in the header then shows the directory omp will run in, after the draft's own.
  The worktree is added only when you send the first message, and a branch or worktree that git refuses shows git's reason above the composer.
- omp titles a session that the dashboard started from its first message, as it does in a terminal, within a few seconds and while the first turn still runs.
  omp's RPC mode titles no prompt by itself, so once omp holds a message of an untitled session, the dashboard sends it a bare `/rename`, which makes omp title the session from the conversation so far.
  Until the title arrives, the sidebar and the header show the workspace's name.
  A conversation of greetings or acknowledgements only, such as `hi`, stays untitled until a later message.
  omp counts that title as one that you set, as it counts a `/rename` in a terminal.
- Click a session's title in its pane header to rename it, while the dashboard runs it or once it is a past omp session.
  Enter, or clicking away, shows the new title at once and saves it; if the save fails, the old title comes back with a toast that says why.
  Escape keeps the old one, and an empty or unchanged title changes nothing.
  omp keeps the title as one that you set, so its automatic title never replaces it.
  A session running in a terminal takes `/rename` there, and a Claude Code or Codex session keeps its own title.
  A past session that another omp is writing to, such as one resumed in a terminal, keeps its title and says to rename it there with `/rename`.
- A running session shows **Archive session** in its header, unless its room is read-only: a stop icon, whose tooltip names it and its Cmd+W shortcut.
  **Archive session** stops its omp process: one that the dashboard started stops with every process it started, its background jobs, kernels, and subagents included, and a terminal session gets `SIGTERM`, as when its terminal closes, so its terminal returns to the shell.
  A session the dashboard started that exits on its own takes those processes with it too.
  omp records the exit in the session file, and the session moves to the past sessions, where **Resume** continues it.
  The dashboard then removes the linked git worktree the session works in, the one whose branch its header names, with the checks of **Settings → Worktrees**, and keeps its branch.
  **Resume**, or a message sent to the past session, first puts that worktree back at the same path: on its branch while that branch exists, else on a new branch of that name from origin's branch of that name, or else from origin's default branch.
  When the repository itself is gone, **Resume** says so and does not start the session.
  A worktree that those checks keep, such as one with uncommitted changes or one another session uses, stays in **Settings → Worktrees**, whose **Delete** applies the same checks; a session in a main checkout or outside git leaves its directory as it is.
  The header shows **Archiving…** until the process stops and the worktree check finishes.
  Each pane that showed the session, or one of its subagents, moves to the next running session the sidebar lists, else the previous one, skipping sessions already open in a pane.
  With none left, the pane closes and the dashboard shows its empty state.
  On a private session, **Archive session** in the header and in the row's menu asks again in place, since ending deletes it; Cmd+W ends it without asking.
- An agent ends its own session through the `end_session` tool, when you ask it to, for example "Merge on main, then end the session".
  It comes from `~/.omp/agent/extensions/end-session.ts`, which `bun run omp-template` installs.
  The tool ends the session on its first call; its description tells the agent to record a project memory first only when the session settled a decision, found a fact the code does not show, or learned a lesson.
  The session ends once the agent's turn is over, so its last reply stays in the transcript, and it moves to the past sessions as with **Archive session**, not as interrupted, its worktree removed the same way.
  The tool leaves its request as `<session id>.json` in `end-inbox/` beside the dashboard's access token; a message sent before the dashboard acts withdraws it, and a request waits while the dashboard is down.
- **Resume** in a past session's header starts omp on that session's file from the dashboard, as `omp --resume <session id>` does in a terminal.
  The pane then shows the live session, which carries on in the same file and moves to the running sessions.
  A session whose omp process exited mid-turn, for example because the computer restarted, resumes too: omp records the interrupted turn first, as it does in a terminal.
  If another omp process still writes the file, omp writes the resumed session's entries to a new file instead of mixing the two.
  The past sessions then list both files, and **Resume** on the older one opens the newer one, which holds its whole conversation and what came after, as `omp --resume` does; it says the session is already running while the newer one runs.
  **Fork from here** reads the file the pane shows.
- Every commit an omp session makes carries an `Omp-Session: <session id>` trailer, from `~/.omp/agent/extensions/session-trailer.ts`, which `bun run omp-template` installs.
  `git log --format='%h %(trailers:key=Omp-Session,valueonly)'` lists each commit's session, and `omp -r <session id>` or **Resume** on that session reopens it.
- Click **Fork from here** under a prompt or a turn's last reply to start a dashboard session that holds the conversation up to that point, as omp's `/branch` does.
  A fork from a prompt leaves that prompt out of the history and puts it in the composer, so you can edit and resend it.
  omp writes the fork to a new session file and does not change the original.
  A session whose omp process exited mid-turn cannot be forked until you resume it once, with **Resume** or in omp, because opening it would make omp append an abort record to the original.
- Click the speech-bubble button under an agent's reply, **Reply in thread**, to start a thread on it: a side session that knows the conversation up to that reply.
  The thread opens in a split to the right, so the session it started from stays in view.
  It works on any settled reply, the latest one included, and while the session is still working.
  A thread never changes the session it started from.
  The reply then shows a chip with its thread's prompts and when it last had a message, such as **1 reply · 5m ago**, or **Thread** before you send one; click it to open the thread beside again, live while it runs.
  Threads do not list in the sidebar while the session they started from does; they show under their reply instead.
  A private or read-only session has no threads.
- In a session started from the dashboard, double-click your last message, or click its pencil, to edit it in place.
  Enter resends it and Esc, or clicking away, cancels; Shift+Enter starts a new line.
  While the server rewinds and resends, the editor keeps your text and shows **Resending…**; it closes only after the server answers, and a failure leaves the text and error in place.
  The session then rewinds to just before that message and runs the edited one, in the same pane and omp process, stopping a running turn first.
  omp moves the session to a new file, as `/branch` does, so the conversation before the edit stays under the past sessions.
  Only a plain text message that omp has saved can be edited: not a skill prompt, one with images or files, or a message in a terminal session.
