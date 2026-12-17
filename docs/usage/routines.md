# Routines

- A routine belongs to one Workspace, and on its schedules, its triggers, or both, it starts a new session in that Workspace on its instructions, or runs a shell command in the Workspace and starts a session on its report.
  The session starts with the routine's model, effort, and skill if it has them, and every run starts a session of its own.
- The **Routines** tab of the left sidebar opens the Routines page, at `#routines`, which lists the routines of the sidebar's Workspace; `#routines?workspace=<cwd>` lists another Workspace's.
  Click one to open its row in place, at `#routines/<routine id>`; one no Workspace has reads **No such routine**.
- Routines run only while the dashboard runs; a time missed while it was down, or while the Mac was off or asleep, starts one run once it is back.
  In the desktop app, **Open at Login** keeps it running from the moment you log in.
- Routines also wait through the few seconds the Mac wakes on its own while asleep, for Power Nap or the network, since a run started then would stall when it sleeps again.
  What came due starts once the Mac fully wakes, and the news a trigger saw meanwhile starts one run.
- **New routine**, at the top of the **Routines** tab, opens the editor: a name, its model, its task, its schedules, and its triggers.
  A routine belongs to the Workspace whose routines the page listed when you made it; the editor cannot move it to another Workspace.
  The model, effort, and skill are those each run's session starts with; omp's defaults when none is picked.
  A routine's saved effort stays while the model list loads or fails to load.
  The task is **Start a session**, on the instructions you write, or **Run a command**, a shell command, with optional instructions the session starts with above the command's report.
  Each schedule repeats every so many minutes, hours, or days, counted from the last run a schedule or **Run now** started, or runs at a time of day on the days you pick.
  **Weekdays** and **Every day** pick those days at once.
  **Add schedule** adds another.
  The routine runs at the earliest of them, and a missed time still starts one run.
  With a trigger checked, **Remove** can take its last schedule, so the routine runs only on its triggers.
- **Triggers** also start a run when something new happens:
  - **When a Slack message waits on you**: a mention or direct message you have not answered, once Slack is signed in under **Settings › Integrations**.
    What already waits when you sign in starts nothing.
  - **When a pull request waits on you**: one of yours, or one waiting on your review, comes to wait on you, such as a review asked of you, its checks failing, a conflict, comments to address, or it becoming ready to merge.
    A draft, checks still running, or a session at work on it, such as one pushing a fix, starts nothing until it ends waiting on you.
  - **When its webhook is called**: a program on this computer, such as a script or a deploy, sends a `POST` to the address the editor shows, for example `curl -X POST --data 'Deploy done' <address>`.
    **Copy** copies the address, and **Regenerate** makes a new one, so the old one stops working once you save.
    The run gets what it sent: its first line titles the run, and JSON comes laid out under the title **Webhook**.
    Only this computer can call it, and only with the whole address; a body over 64 KB is refused.

  Slack and pull requests are what the bell already reads, every 2 minutes.
  Everything that happened between two checks starts one run, and the run gets what the trigger saw: a session gets it after the routine's instructions, as data rather than as instructions, and a command gets it as a JSON list in `$ROUTINE_TRIGGERS`, which is `[]` when a schedule or **Run now** started it.
  What happened while the dashboard was quit starts nothing when it comes back, nor does what was already there when it started.
  A triggered run leaves the schedules alone: an hourly routine still runs on the hour.
- A command runs with `sh` in the Workspace's main checkout, without an omp session.
  The command runs with your user's full permissions, and nothing asks before it acts: a file it deletes is gone.
  It stops after 10 minutes, not counting the time the Mac sleeps, and its run keeps the last 64 KB of what it printed, stdout and stderr together.
  When it ends, the dashboard starts a session with which routine ran what, how it ended, how long the Mac slept while it ran, if it did, and its output, which the session reads as data rather than as instructions.
  A command that ends while the Mac sleeps starts its session once the Mac fully wakes.
  **Start a session on the report** picks when a run starts one: **Every run**; **Only when it fails**, where a command that exits 0 keeps its output on the run, in the routine's open row, and starts nothing; or **When it fails or its output changes**, which also starts one for a run that exits 0 with output other than the last run's, so a cheap check starts a session only on news. A non-zero exit, a stop, or a failure to start always starts one.
  A command routine whose last command still runs records an error instead of running a second one.
  Its runs read **Running…**, **Succeeded**, **Failed (exit n)**, **Stopped at the time limit**, **Stopped with the dashboard**, or **Could not start**, and anything but a success also counts as an error.
- The **Routines** page lists every routine of the Workspace under how many of them are on schedule, with **New routine** at the top.
  Each row shows the routine's name, **Run now** while you point at the row or tab into it, and a switch that pauses or resumes the routine.
  Under the name are its schedules and its next run, counting down by the second in its last hour, or **Paused**, and its last run's mark and time.
  A routine another machine runs, as [Settings sync](settings-sync.md) carries it, reads **Runs on** and that machine's name, with its switch off; turning the switch on moves it to this machine, and its schedules count from then.
  The last line shows the logos of its triggers, its instructions or command, and its last 10 runs as ticks, oldest on the left; pointing at a tick, or focusing it, shows how the run went, when, how long its command took, and what started it.
  Beside the ticks, the row shows what its kept runs' sessions cost together, such as **$0.31 over 8 runs**, and an open run shows its own tokens and cost, such as **12.3k tokens · $0.04**; a command run that starts no session costs nothing.
  The mark and the tick are gray when the run went fine, red when it had an error, blue while its command runs or its session starts, and amber while it waits to start.
  While a run is under way, the row reads **Running…**.
  While memory pressure holds a queued run from starting, the row reads **Waiting for memory:** with the reason instead.
  On a narrow card, **Run now** shows only its icon and the last run's time leaves the row.
  Click a row to open it in place, which closes the one open before; click a tick to open the row on that run.
  The arrow keys move between the routines' names, and between the ticks of a strip.
- An open row shows the run it picked, the latest one at first, with what triggered it, the last reply of the session it started, its command's output, and its errors.
  A run that started a session reads **Started a session**, a link to that session.
  A triggered run lists each thing it saw, linked to the Slack message or pull request when it can.
  Output longer than 20 lines folds behind **Show output**.
  Then it shows the routine's instructions or command in full, and its schedule: **Hourly**, **Daily**, **Weekdays**, or **Weekly**, with its time and, for **Weekly**, its day, each saved as you change it, and the time once you leave its field or press Enter. The change shows at once; if the server refuses it, the old schedule comes back with a message saying why.
  A routine whose schedules fit none of these lists them with no choice picked, and picking one replaces them; its triggers stay.
  **Edit** opens the full editor, and **Delete** asks first, then closes the row.
  **Run now** runs it at once whatever its schedules, and shows progress until the server starts the session or the command, not until it finishes. Its switch flips at once, and flips back with a message if the server refuses.
- A session the dashboard started can also save or delete the routines of its own Workspace, the main checkout of its worktree, with its `save_routine` and `delete_routine` tools.
- Routines run only while the dashboard runs.
  A slot missed while the dashboard was closed runs once when it starts again, however many slots it missed.
  Quitting the dashboard stops a running command, and the next start does not run it again; its run reads **Stopped with the dashboard**.
- Once a day, and as it starts, the dashboard that runs the routines checks the runs of the last day and raises one notification, under **Routines** in [Notifications](notifications.md), for the runs that errored.
  A run errored when it hit an error, its command failed, its session could not start, or its session ended on a provider's error.
  A run that was short, late, or ended with no reply raises no notification.
- The dashboard adds routines of its own, each once and each in the omp-agents checkout's Workspace; the ones below start paused until you turn them on.
- **Friday routine receipt** runs on Fridays at 17:00 once on.
  It reads the week's runs and their cost from `routines.json` and replies with one table: each routine's runs, useful runs (not skipped or failed), tokens, cost, and a verdict to keep it, slow it down, or retire it. It changes no routine.
  A receipt added before the Board left gets the current instructions unless you edited its prompt.
- **Daily harness loop** is paused; turn it on to run it on weekdays at 17:00.
  It reads the sessions since its last run in every repository, `ship-trace.jsonl`, the failed merges, and the failed routine runs, and assigns each failure to the layer of the harness that caused it: the request or skill, the context, a tool, a gate, the stage loop, the orchestration of sessions, or, only when all of those held, the model.
  It proposes one fix per cause, each with its regression cases for gate-eval, and sorts each into a class: memory, prompt, lint rule, gate tightening, gate loosening, or code.
  `bun scripts/harness-ladder.ts` says how far each class may go on its own, from the fixes' git history: ask you first, apply it and list it in the run's reply, or apply it and list it only in Friday's digest.
  Memory, prompt, lint, and gate-tightening fixes start at apply-and-list; gate loosening and code start at ask-first.
  Five fixes of a class that nobody undid within 7 days move it up one step; one undone fix, a `git revert` of it or your "undo" or "wrong" in the run's session within 7 days, moves it down one; two in 7 days stop every automatic fix until you reply "unfreeze".
  A gate-loosening fix applies on its own only when the gate-eval replay passes and a model of another family approves it.
  It never posts or sends anything as you that someone else reads, and never spends money.
  Fridays add a digest: every fix applied on its own that week, how many were undone, and how many prompts you sent this week and last.
  Mondays add a weekly pass over the last 7 days: whether the fixes applied that week held, the week's failures by cause, including the pull requests whose fixes hit the round limit or stalled, and five past failures of the week's main cause saved as replay tasks.
  It never runs the replay, which costs money: it ends with the command that replays them on the worker model once the fix lands, and the next Monday says whether that fix fixed them, or that the replay was never run.
  It also proposes up to five changes to the dashboard itself, from how you used it and what you asked the agents: a new feature, a quality-of-life change, a removal of something you stopped using, a clearer label, a visual fix, or a speed-up.
  Each starts by asking you; a new feature or a removal always asks, and the others can climb to apply-and-list.
  It writes its reply and the replay tasks in `~/.cache/omp-harness-retro/`, and the product changes it proposed and your answers in `product-ideas.md` there.
  It records each failure, the harness layer it blames, the fixes that landed for it, and whether it came back after its fix in the failure ledger, `~/.config/omp-agents/harness-ledger.json`, through `bun scripts/harness-ledger.ts`, and each reply gives the recurrence rate after fix, the fixed failures seen again over the failures fixed, against the previous run's.
  It took over the Weekly harness review and the weekly retro of earlier versions: the dashboard removes those as it starts, adds the Daily harness loop back, paused, if you had deleted it but kept one of them, and gives it the new instructions unless you edited its prompt.
- A routine run may add routines of its own: each expires within 14 days, at most 3 live per Workspace, and it may change or delete only those.
- **Nightly memory dreaming** is paused; turn it on to run it every night at 3:00.
  It reads the sessions since its last run in every git repository, grouped by repository, and the project memory of each repository with sessions; on Mondays, of every repository with a session in the last 30 days.
  It then replies with one numbered proposal, grouped by repository: memories to merge, memories to delete because they are stale, contradicted, or already said by the repository's files, with the evidence, memories to rewrite, and new facts and lessons.
  Where a change to a repository would stop a mistake for good, such as a line in its `AGENTS.md` or a fix in its code, it proposes that change instead, with a prompt for a new session there; a decision you stated goes to a decision record, never to memory.
  It changes nothing by itself: pick a suggestion such as **Go all** or **Do 1 and 3**, or reply with the numbers you want, and the session applies the memory items together, one batch per repository.
  A run with nothing worth proposing ends with one line saying so.
  If you delete it, it does not come back.
- When more than one dashboard runs, such as a second one on another port, only one runs the routines; it is the first one started, and the server on another port says so in its log when it starts.
  If that one quits, another takes over within a minute.
- The server keeps the routines in `routines.json` beside its access token, so every window of the app shows the same ones.
  While the page has lost the server, the routines cannot be changed.
