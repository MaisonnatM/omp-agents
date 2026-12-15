---
status: accepted
date: 2026-12-15
decision-makers: Maxence Maisonnat
governs:
  - src/server/session-starts.ts
  - src/server/session-resumes.ts
  - src/server/session-waits.ts
  - src/server/machine-relay.ts
  - src/server/machine-link.ts
coexists:
  - 2026-12-05-machines-are-federated-servers
  - 2026-11-09-a-session-waits-on-another-through-a-host-tool
---

# Agents start and drive sessions on other machines through the relay

In the context of an agent, such as a project's Pilot, that should start and follow a session on another computer in Settings › Machines, facing host tools that only knew this computer's sessions, we chose to give `start_sessions` a `machine` per proposal and to send remote starts, resumes, and messages through the same relay the page's `start` and `prompt` messages use, with `wait_for_session` reading the merged roster, over a separate agent channel to each remote and over running the tools on the remote itself, so that one relay and one roster serve both the page and the agents, accepting that a remote session cannot reach this computer's projects or Pilot, so the Pilot ticks its step.

## Context

- Decision 5 of [machines-are-federated-servers](2026-12-05-machines-are-federated-servers.md) lets the page start a session on a remote with `start` and `machine`; the host tools `start_sessions`, `resume_session`, and `wait_for_session` still saw only local sessions.
- The remote owns its sessions, its projects, and its files; the laptop sees a remote session only through its roster row, whose `lastTurn.reply` holds its last reply.

## Decisions

1. Each `start_sessions` proposal carries `machine`: `null` for this computer, else a machine's id.
   The tool's description lists every machine with its name and state, and the tool refuses before the card a machine that is unknown, offline, or on another build, naming the reason.
2. A remote start goes through `MachineRelay.startOn`, the page's start path, with `cwd` the remote's own path, never translated.
   The card and the Pilot's cap apply as for a local start; the cap counts remote sessions too.
3. A remote step session joins its project and claims its steps on this computer under its omp session id.
   The remote holds no copy of the project, so the session starts without `projectId` and gets duties that tell it to report in its final reply; the Pilot waits on it and ticks the step.
4. `resume_session` first asks the relay: a session that runs on a machine gets the message there, and one the machine no longer runs is resumed there first.
5. `wait_for_session` reads the merged roster, answers with the remote row's last reply, and ends with a reason when the session's machine goes offline.
6. A remote that cannot take a call, being offline, gone, or on another build, refuses it with that reason; no tool answer carries a machine's token or media key.

## Consequences

- An agent drives a remote session with the same three tools and the same ids it gets back.
- A remote step session cannot call `project_update` or reach the Pilot; the Pilot must wait on it.

## Confirmation

- `src/server/session-starts.test.ts`: the description lists machines, refusals before the card, the remote start and its card row, and a Pilot's remote step session joining its project.
- `src/server/session-resumes.test.ts`: a message to a remote session, and a refusal when its machine is offline.
- `src/server/session-waits.test.ts`: a wait on a remote session ends with its reply, and with a reason when its machine goes offline.
- `src/server/machine-relay.test.ts`: `startOn`, `sessionIdOf`, `promptOn` on a live and a resumed session, and refusals while offline or on another build.

## Revisit when

- A remote can hold a copy of this computer's projects, so its step sessions could tick their own steps.
