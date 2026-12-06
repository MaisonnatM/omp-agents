# Projects

A **Project** is a named effort that spans sessions and workspaces, with a goal, a checklist plan, decisions, and a dated log that every session in it receives at start.
It is a stored module: `PROJECTS_MODULE` in `src/projects-module.ts` and `PROJECTS_PAGE` in `web/components/projects/module.ts`; see [Modules](modules.md).
See [Give a multi-session effort a project brief and a roster group](../decisions/2026-11-20-give-a-multi-session-effort-a-project-brief-and-a-roster-group.md), and [Remove the Board and keep Projects on their own store](../decisions/2026-11-24-remove-the-board-keep-projects-on-their-own-store.md) for why projects left the Board.

## The file

`ProjectList` in `src/shared/projects.ts` holds every project, archived ones included, each with its steps, decisions, log, the ids of its sessions, and the Workspace directory it belongs to in `workspace`, absent when it belongs to every Workspace.
Steps are one flat list in plan order; a sub-step names its step in `parentId`, `add-step` places it after its step's last sub-step, and refuses a parent that is missing or is a sub-step itself, so a plan nests two levels at most.
`remove-step` removes a step's sub-steps with it, and `restore-steps` puts removed steps back as they were, done, parent, and session kept, at their old flat index, each sub-step in its step's group, skipping ids the plan holds and refusing the same nesting `add-step` refuses.
A step's `sessionId` names the session working on it, which `claim-steps` sets and `release-steps` clears from every step left to do that a session holds, in every project; a done step keeps it as who did it. `stepNumbers` numbers sub-steps `2.1` and on, for the page and, in the kit's copy, for the brief and `project_update`'s `step` and `parent` params.
`delete` removes a project for good; `log` keeps the newest `MAX_PROJECT_LOG`, 500, lines.
`ProjectsFile` keeps it in `project-list.json` beside the access token with `ReducerFile`, so the server is its only writer and the page hears it as a `module` message on every change.
The name is not `projects.json`, which an older version kept the workspaces in.

Each channel carrying a project becomes a project with the channel's id and name, its goal, decisions, session ids, and dates; its task threads become steps in plan order, done when their task was, a sub-step's parent thread its `parentId`; and its messages, oldest first, become log lines, signed with the session that wrote them.
A project the list already holds is left as it is, and once the list is saved the file is renamed `board.json.removed`, so nothing reads it again; the Board's other channels, threads, members, and schedules are dropped, and the unused `board-inbox/` beside it is deleted.

`applyProjectChange` is the reducer the server applies and the page applies before the server answers.
A change that changes nothing returns the same list, so a repeated change, such as a second tick or a second join, writes nothing.
A session is in one project at most: `join` takes it out of any other, and `leave` takes it out of its project.
`parseProjectChange` reads the page's changes, holding a name to 200 characters and a goal or a line to 4000.

## Sessions

A new-session start may carry a `projectId`; once omp starts, `src/server/start.ts` calls `StartEnv.joinProject`, which the dashboard applies as a `join`, before it sends the first message.
The roster's **Projects** group is drawn by `projectGroups` in `web/sessions.ts`, which takes each open project's pinned, live, and interrupted rows out of the lists the workspace folders and **Pinned** draw from; ended rows stay in **Past**.
It runs on the lists after the workspace filter and the search, so a project folder shows what the roster would show.

## The agent side

The starter kit's `project` extension in `templates/omp/agent/extensions/project.ts` reads `project-list.json` and never writes it.
Before a prompt, it finds the open project whose `sessionIds` hold the session, after `withWaiting` folds in the changes still waiting in the inbox, so a session that just joined or added a step sees it while the dashboard is down.
`nextBrief` in `project/brief.ts` then picks what to add as a hidden message: the whole `briefText` at the start, after a join or a compaction, and when the name, goal, plan's steps, or decisions changed; otherwise a short note of the steps ticked, unticked, or taken up since, by number, and the log lines other sessions added; nothing when none of that changed.
The extension keeps the project as it last showed it in memory to compare, and reparses `project-list.json` only when its modification time or size changed; the inbox is read on each prompt.
The kit keeps its own copy of the shape, the changes, and the reducer, which `templates/omp/project-brief.test.ts` holds to the dashboard's; the dashboard and its page import `src/shared/projects.ts` from over 20 files, so folding both into one file the kit ships means moving that module under `templates/` and changing every importer.
`project_list` lists every project, and `project_update` leaves one change per call in `project-inbox/`, which `ProjectsInbox` drains while its server owns the lock.
An agent may make every change the Projects page makes, on any project, with `projectId` naming one and the session's own project as the default; `parseProjectChange` sets aside only a malformed change, and `applyProjectChange` one the list refuses.
A log line from an agent carries its session's id, which the page and the next brief show as its author.

A new start's `stepIds` (empty unless it names a `projectId`) are claimed after the join through `StartEnv.claimSteps`, which applies `claim-steps`; a refused claim is logged and leaves the join in place.
`project_update`'s `claim` leaves a `claim-steps` for the step it names and its sub-steps left to do, and refuses when another session holds one of them, read from the list with the waiting inbox folded in, so two sessions told to continue take different steps; the reducer itself lets the page's **Start session** hand a held step to a new session.
Ending a session through `Dashboard.#endLive`, from **End session** or omp's `end_session`, applies `release-steps` for it, so a step's session is one still running or resumable; a session whose omp exits any other way keeps its steps until one is handed on.
The page's Up next, `upNext` in `src/shared/projects.ts`, passes over a step a running session holds.

## Pilot

A project's `pilot`, `{ sessionId, paused, maxSessions }` with `maxSessions` from 1 to 12 and `DEFAULT_PILOT_SESSIONS` (4) by default, names the session that drives its plan to done; `set-pilot` sets, changes, or clears it, and settings sync carries no Pilot, so each machine keeps its own, as it keeps its sessions.
`POST /api/projects/pilot`, with `{ projectId }`, is `PROJECTS_MODULE`'s route; `startPilot` in `src/server/project-pilot.ts` starts a new session joined to the project through `ModuleCore.startSession`, with the kickoff `pilotKickoff` writes, then applies `set-pilot` naming it, not paused, keeping the cap the project had, `set-notify-when-done` on, so the done notice fires once the Pilot finishes the plan, and a `log` line; it answers `PilotStart`, `ok: false` when the session did not start or the list refused `set-pilot`.
The session starts in the project's Workspace, else in the Workspace of the newest of its sessions the dashboard knows, and refuses when neither exists, so a Pilot never starts somewhere the project never worked.
A Pilot before it runs on until it ends.
`ProjectPilots.ended`, which `Dashboard.#ended` calls with the `EndCause` of every session the dashboard ends, keeps a Pilot whose session ends for any cause but `self`: the dashboard's own stops (`idle`, `memory`, `discard`) and your archive only stop it, it keeps the steps it claimed, and the next wake, or your next prompt, resumes it; **Stop Pilot** is how you stop it.
For `self`, it applies `set-pilot` with `null` and a `log` line, so the page offers **Start Pilot** again. When the ending session held undone steps of a project whose Pilot is not paused, it queues a wake that names those steps free again, unless that project's Pilot ended it (`endingFor`). A wake the Pilot refuses, as while it is still resuming, goes again once after `WAKE_RETRY_MS`.
`set-pilot` reaches the list only from the page and `startPilot`: `ProjectsInbox` sets it aside, so `project_update` cannot make a session a Pilot.
`start_sessions` in `src/server/session-starts.ts` skips its card when the caller is a project's Pilot, not paused, and every proposal names that project: it starts as many as keep `stepSessionsRunning` (the running sessions in the project or holding its steps left, less the Pilot) at or under `maxSessions`, and answers the rest as not started at the cap.
`end_sessions` in `src/server/pilot-ends.ts` lets a project's Pilot, not paused, end its own project's step sessions, those `stepSessionsRunning` counts and this server started, as **End session** does with the `pilot` cause, logging each on the project; any other caller is refused, so the Pilot frees the cap from a session that landed but sits idle, or one that is stuck.
`ProjectPilots.changed`, which the dashboard calls on every push of the project list, so on a change from the page, from `project_update`'s inbox, or from a merged pull request's tick, reads which steps turned done since its last read; on the owner, it queues one wake per project whose Pilot is not paused, sent once the changes applied together are in, and also wakes a Pilot the user resumed.
The wake is a `[omp-agents]` follow-up to the Pilot session, resuming it when it ended, that names the steps done, the step sessions still running though every step they claimed is done, which the Pilot ends with `end_sessions` once they sit idle, and the free steps left (`freeSteps`: not done, held by no running session), or says every step is done; a step wakes the Pilot once per server run, and a wake that fails adds a log line.
Of those free steps, one still claimed by a session that is not running, other than one the wake names free again, is listed apart as held by that session, which the Pilot resumes with `resume_session` rather than starting another session for the step.
The brief ends with what the session does in the project: a Pilot session gets its duties, or that the user paused it; a session holding an undone step is a step session, told to end itself with `end_session` in the turn its work lands, without asking, and, when the project has a Pilot, that it reports to the Pilot, not the user, so it sends questions and approvals with `resume_session` naming its own id; any other session gets the general rules. `start_sessions` also appends `STEP_DUTIES` to every step session's first message, so a Pilot's own prompt cannot drop those duties.
A paused Pilot starts nothing without the card and gets no wake.

A change the inbox sets aside, malformed or refused, adds a log line to the project it names, if that project exists, and raises a `set-aside` notice in the bell.
