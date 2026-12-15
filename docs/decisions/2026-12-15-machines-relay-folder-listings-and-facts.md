---
status: accepted
date: 2026-12-15
decision-makers: Maxence Maisonnat
supersedes:
  - 2026-12-05-machines-are-federated-servers
coexists:
  - 2026-12-15-agents-start-and-drive-sessions-on-other-machines
  - 2026-11-09-phone-access-goes-through-tailscale-serve-with-per-device-keys
governs:
  - src/server/machines.ts
  - src/server/machine-link.ts
  - src/server/machine-routes.ts
  - src/server/system-routes.ts
  - src/server/system-facts.ts
  - src/shared/machines.ts
  - src/paths.ts
  - src/server/phone-access-routes.ts
  - src/server/socket.ts
  - web/components/settings/machines-tab.tsx
---

# Machines stay federated servers, and the laptop also relays a machine's folder listings, workspace adds, and facts

In the context of starting sessions on a freshly paired machine from the laptop, facing a directory picker that offers only the workspaces the machine already lists and no way to know which tools it has, we chose to keep every rule of [machines-are-federated-servers](2026-12-05-machines-are-federated-servers.md) and add three relayed reads and writes through the laptop's server: a listing of the machine's folders, an add or create of a workspace on it, and the facts it reports of itself; over opening the machine's own page in a second window and over an agent on the machine that answers file questions. The page keeps one origin and one token, at the cost of a laptop that can list the folder names of each paired machine's disk.

## Context

- The superseded record kept file reads (`/api/file` and the like) on each server, never relayed, so the laptop could not see a machine's folders.
  On a new machine the New session picker therefore offered nothing, and creating a folder there was refused.
- The laptop already holds a device key that can start, steer and end every session on each machine, and relays its models and project trust (`MACHINE_MODELS_PATH`, `MACHINE_TRUST_PATH`).
- The user asked for a way to see which tools each machine has, such as git, and how to install the missing ones.

## Decisions

- Everything in the superseded record still holds, except that these now go through the relay:
  - Each server answers `GET /api/directories?path=` with the folders directly inside a path on its own disk, and the laptop relays it as `MACHINE_DIRECTORIES_PATH`. It lists folder names only, never file contents; `/api/file`, the terminal and worktrees stay on each server.
  - The laptop relays `PUT MACHINE_WORKSPACES_PATH` to the machine's own `PUT /api/workspaces`, accepting only an add, with or without creating the folder.
  - Each server answers `GET /api/system/facts` with its system, its omp version, and the version of each tool in `MACHINE_TOOLS`. The machine's link reads it each time it connects and keeps the last good answer while the machine is offline, so Settings › Machines, the sidebar and the session header show the machine's system icon, and Settings › Machines shows the install command for each missing tool.
- A machine's answers are parsed field by field (`parseDirectoryListing`, `parseMachineFacts`) before the page sees them, as rows already are.

## Options considered

- Relay through the laptop's server (chosen): one origin, the existing device key, and the same checks as the other relays.
- Open the machine's own dashboard in a second window to pick folders: rejected, since it needs a second sign-in and loses the New session draft.
- Leave folders out and type paths blind: rejected, since a typo starts a session in a folder that does not exist and a fresh machine still offers nothing.

## Consequences

- A fresh machine shows its home folders in the picker at once, and a folder can be created there from the laptop.
- The laptop's key can now read the folder names of each machine's disk; a stolen laptop key exposes those names on top of the sessions it already drove.
- Both computers need this build: an older machine is marked Needs update and answers none of these routes.

## Confirmation

- `src/server/machine-link.test.ts`: the link reads a machine's facts after connecting, rows carry its system, malformed facts stay unknown.
- `src/server/machine-routes.test.ts`: the folder and workspace relays forward to a fake machine and refuse while it is offline.
- `src/server/system-routes.test.ts`: the folder listing lists only folders, resolves `~`, refuses relative and non-folder paths, and the facts route answers.
- `src/server/machines.test.ts` and `src/server/machine-relay.test.ts`: the relay rules the superseded record named, and no answer holds a machine's `token` or `mediaKey`.

## Revisit when

- A machine should expose file contents to the laptop, or a machine joins that the user does not own.
