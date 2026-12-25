# Projects

A **Project** is one effort that runs across many sessions and workspaces, such as a migration or a launch.
It has a goal, a plan of steps to tick, the decisions taken so far, and a dated log.
Every session in it gets that brief when it starts, so a new session knows where the work stands.

## In the sidebar

- **Projects**, its own section above the Workspaces section, holds a folder per open project, level with a workspace's folder; the open project's folder is highlighted.
  A project's folder lists its running and interrupted sessions from every workspace, which then leave their workspace's folder; its ended sessions stay under **Past**.
  The section shows while you have an open project, and its label reads **No projects** otherwise.
- Click a project's name to open its page, `#projects/<id>`.
- **+** beside **Projects** starts a project named "New project" and opens its page with the name selected, ready to type.
- **Move to project** in a session row's menu puts the session in an open project; a session is in one project at most, so this moves it out of any other.
  **Remove from project** takes it out.

## The project page

- `#projects` lists every project in a table, open ones first and archived ones muted after them, with its state, a progress bar of its plan, how many of its sessions run, and its last update; click a name to open it.
  The state reads **Running** in blue while a session works on it, **Stalled** in amber when it has steps left and nothing runs, and **Done**, **No plan**, or **Archived** in gray.
  Until the projects load, the table shows gray stand-ins for its rows.
  On a narrow page the status and sessions columns fold away.
- An open project's page has an arrow back to the table, and its header says when it started, or when it was archived.
- Edit the project's name and goal in place: Enter or leaving the field saves, Escape drops your edit.
- Under them, a large percentage and a progress bar show how much of the plan is done, out of how many steps; a step with sub-steps counts once per sub-step, not once more for itself.
- **Up next** names the first step left to do that has no sub-step left under it and that no running session works on, with its number and its group: **Mark done** ticks it and moves the box to the step after it, opening that step's group, and **Start session** opens a new session in the project on it.
- **Start Pilot**, on the progress line, starts one session that drives the plan to done on its own: it asks you its questions once, up front, and your answers approve the project's direction, then it writes or refines the plan and starts one session per step, each on its own branch, up to the number of sessions you let it run at once (4 unless you change it, at most 12).
  On an empty plan, **Start Pilot** sits under the note instead; if the Pilot cannot start, why shows on its own line under it.
  A session already in the project can also make itself the Pilot when you ask it to, or when the project has no Pilot session running; it cannot take the place of a Pilot session that still runs.
  Starting a Pilot turns on **Notify when done**, so you get a notification once the Pilot finishes the plan.
  Those step sessions bring their questions to the Pilot instead of you, tick their step once their work lands, and end; each step done wakes the Pilot, which starts the next ones, and so does a step session that ends before its step is done; once every step is done the Pilot writes a summary in the log and ends.
  When the Pilot cannot settle a step session's question, it asks you: the card says which session your answer goes to, and that session gets it word for word, as the Pilot does.
  Dismissing the question sends the session nothing; if your answer cannot reach it, the Pilot is told.
  The Pilot also ends a step session itself when its work landed but it sits idle without ending, or when it is stuck, and starts a fresh one for any step it left undone; such a session shows "ended by its project's Pilot".
  In the sidebar, the Pilot's session carries a **Pilot** badge, **Pilot paused** while you stopped it.
  On a paired computer's project the badge shows too, beside the project's name while its Pilot is not running; that Pilot starts and stops only on its own computer.
  While the project has a Pilot, the progress line links to its session, says who the Pilot waits on when it is not working itself (you, GitHub checks, the next step done, or nothing left to start), shows **Sessions at once**, which saves on Enter or when you leave the field, and **Stop Pilot**, which stops it from starting sessions and from being woken while running ones finish; **Resume Pilot** wakes it again.
  Once the Pilot ends itself, finished, or its session is gone, **Start Pilot** shows again; archiving its session only stops it, and the next finished step, or your next prompt, has it drive on, so use **Stop Pilot** to stop it.
  When the dashboard discards an idle Pilot or step session to save memory, the Pilot stays in charge and the step stays with its session: the next step done wakes the Pilot, which resumes a discarded step session rather than starting another for its step.
- **Plan** is a checklist grouped by step: each step heads its group, with its sub-steps under it and a small bar of how many of them are done, such as 2/7. Groups with work left come first and finished ones go last when the page opens; a group you finish meanwhile stays where it is.
- Only the group holding the step up next starts open; its chevron opens or closes a group, and **Expand all** or **Collapse all** does every group at once.
- Tick a step's box, click its text to edit it, remove it, or add one in the field at the plan's foot.
- A step can hold sub-steps, one level deep: the plus button on a step's row opens its group and a field under it, where Enter adds one and Escape closes it.
- Sub-steps are numbered under their step, such as 2.1.
- The bar over the plan stays at the top while you scroll it. **Hide done**, with how many steps are done, hides finished groups and ticked sub-steps.
- The play button on a step's row, shown on hover for a step not done yet, opens a new session in the project with that step and its sub-steps already written in its prompt, along with a line asking it to tick each one it finishes.
- **Select** turns the boxes into a selection: picking a step picks its sub-steps too, and **Start session** in the bar does the same for every picked step.
- Under the plan, **Sessions** and **Decisions** sit side by side, with **Recent activity** below them.
- **Sessions** is a table of the project's sessions, running first, each with its status, the pull requests it links, and its last update; hover a name to read it whole.
- **Decisions** lists what was settled, and **Recent activity** lists log lines newest first, each with the session that wrote it, or You; each card adds a line from the field at its foot.
- Removing a step removes its sub-steps too; removing a step or a decision offers **Undo**, and an undone step comes back where it was, ticked or not as it was, with its sub-steps under it.
- **New session** starts a session already in the project, in the directory you pick; **New project** is on the table's page only.
- **Archive** hides the project from the sidebar and stops its brief; an archived project reads as it was left, and **Restore** brings it back.

## What a session gets

- Before its first prompt, a session in a project gets the brief: the goal, the plan with what is done and which session works on each step, the decisions, and the 10 newest log lines.
  When the goal, the plan's steps, or the decisions change, its next prompt gets the whole brief again; when only ticks, who works on a step, or the log change, it gets a short note of just those.
- An agent claims a step with its `project_update` tool before it starts it, with the step's sub-steps left to do, so every other session in the project reads in its brief that the step is taken and picks another; it is refused a step another session works on, unless you ask for that step.
- Ending a session with **End session** frees the steps it claimed and left unfinished, and the other sessions' next brief says so.
- An agent ticks a step with `project_update` when it finishes one, logs a line on what it did, and records a decision you settle.
  Only the session that works on a step, or the project's Pilot, ticks it; any other session is told to leave it to them.
- An agent can also list every project with `project_list`, and with `project_update` create one, rename it, set its goal or its Workspace, edit its plan and decisions, archive, restore, or delete it, and join or leave it, on any project you name.
  It can add a whole plan, with its sub-steps, in one call.
- A project keeps its 500 newest log lines.
- Projects you had on the Board, in an older version, move to the Projects page once when the dashboard starts, with their plan, decisions, and messages as log lines.
- These tools come with the starter kit.
  Subagents, `omp -p`, and `--mode json` get no brief.
