# Projects

A **Project** is a named effort that spans sessions and workspaces, with a goal, a checklist plan, decisions, and a dated log that every session in it receives at start.
It is a stored module: `PROJECTS_MODULE` in `src/projects-module.ts` and `PROJECTS_PAGE` in `web/components/projects/module.ts`; see [Modules](modules.md).

## The file

The name is not `projects.json`, which an older version kept the workspaces in.

## The agent side

The kit keeps its own copy of the shape, the changes, and the reducer, which `templates/omp/project-brief.test.ts` holds to the dashboard's; the dashboard and its page import `src/shared/projects.ts` from over 20 files, so folding both into one file the kit ships means moving that module under `templates/` and changing every importer.

A new start's `stepIds` (empty unless it names a `projectId`) are claimed after the join through `StartEnv.claimSteps`, which applies `claim-steps`; a refused claim is logged and leaves the join in place.
`project_update`'s `claim` leaves a `claim-steps` for the step it names and its sub-steps left to do, and refuses when another session holds one of them, read from the list with the waiting inbox folded in, so two sessions told to continue take different steps; the reducer itself lets the page's **Start session** hand a held step to a new session.

## Pilot

A project's `pilot`, `{ sessionId, paused, maxSessions }` with `maxSessions` from 1 to 12 and `DEFAULT_PILOT_SESSIONS` (4) by default, names the session that drives its plan to done; `set-pilot` sets, changes, or clears it, and settings sync carries no Pilot, so each machine keeps its own, as it keeps its sessions.
`POST /api/projects/pilot`, with `{ projectId }`, is `PROJECTS_MODULE`'s route; `startPilot` in `src/server/project-pilot.ts` starts a new session joined to the project through `ModuleCore.startSession`, with the kickoff `pilotKickoff` writes, then applies `set-pilot` naming it, not paused, keeping the cap the project had, `set-notify-when-done` on, so the done notice fires once the Pilot finishes the plan, and a `log` line; it answers `PilotStart`, `ok: false` when the session did not start or the list refused `set-pilot`.
The session starts in the project's Workspace, else in the Workspace of the newest of its sessions the dashboard knows, and refuses when neither exists, so a Pilot never starts somewhere the project never worked.
A Pilot before it runs on until it ends.
`ProjectPilots.ended`, which `Dashboard.#ended` calls with the `EndCause` of every session the dashboard ends, keeps a Pilot whose session ends for any cause but `self`: the dashboard's own stops (`idle`, `memory`, `discard`) and your archive only stop it, it keeps the steps it claimed, and the next wake, or your next prompt, resumes it; **Stop Pilot** is how you stop it.
For `self`, it applies `set-pilot` with `null` and a `log` line, so the page offers **Start Pilot** again. When the ending session held undone steps of a project whose Pilot is not paused, it queues a wake that names those steps free again, unless that project's Pilot ended it (`endingFor`). A wake the Pilot refuses, as while it is still resuming, goes again once after `WAKE_RETRY_MS`.
`set-pilot` reaches the list only from the page and `startPilot`: `ProjectsInbox` sets it aside, so `project_update` cannot make a session a Pilot.
A paused Pilot starts nothing without the card and gets no wake.
