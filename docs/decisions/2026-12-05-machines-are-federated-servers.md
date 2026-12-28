---
status: accepted
date: 2026-12-05
decision-makers: Maxence Maisonnat
governs:
  - src/server/machines.ts
  - src/shared/machines.ts
  - src/paths.ts
  - src/server/phone-access-routes.ts
  - src/server/socket.ts
  - src/server/machine-routes.ts
  - web/components/settings/machines-tab.tsx
  - src/server/ssh-access-routes.ts
---

# Machines are federated servers the laptop's server reaches over Tailscale

In the context of showing every machine's sessions in one sidebar, facing sessions that belong to the server that started them, we chose to keep one omp-agents server per machine and have the laptop's server pair with each remote as a device and relay its socket to the page, over running omp on the remote through SSH and over pages that connect to each remote themselves, so that each session keeps one owner and the page keeps one origin and one token, accepting a relay in the laptop's server and a laptop that holds a key to drive every session on each remote.

## Context

- The user settled that each machine runs its own omp-agents server and owns its sessions, keepers, routines, and files ([one-server-owns-the-unattended-work](2026-10-20-one-server-owns-the-unattended-work.md)); the laptop only reads rosters and sends prompts.
- A server binds `127.0.0.1` only (`HOSTNAME` in `src/server/address.ts`).
  Phone access already makes one reachable from the tailnet: Tailscale Serve proxies `https://<dns name>` to the loopback (`src/server/tailscale.ts`), and `guardsFor` in `src/server/http.ts` accepts that Host while Phone access is on ([phone-access-goes-through-tailscale-serve-with-per-device-keys](2026-11-09-phone-access-goes-through-tailscale-serve-with-per-device-keys.md)).
- A paired device gets its own token from `POST /api/phone-access/pair` (`src/server/phone-access-routes.ts`); the remote keeps only its hash in `phone-access.json`.
  That token opens `/ws` and every `admit` route, and is refused by `writeBodyLocal` and the loopback-only routes (`program-status-routes.ts`, `routine-routes.ts`).
- `admitSocket` wants an Origin equal to the Host, and the page keeps its token in localStorage for its own origin ([the-page-keeps-the-token-in-localstorage-not-a-cookie](2026-10-26-the-page-keeps-the-token-in-localstorage-not-a-cookie.md)).

## Decisions

### 1. The machines list

- It lives in `machinesFile = join(configDir, "machines.json")` in `src/paths.ts`, beside `tokenFile`, written with mode 0600 in the 0700 directory as `loadToken` in `src/server/auth.ts` does, and read back only when no other account can read it.
- Each entry: `id` (a short slug picked when added, unique on this laptop), `name` (shown in the sidebar), `url` (`https://<remote dns name>`), `token` and `mediaKey` (what the pairing returned), `addedAt`.
- The token is a paired-device key, never the remote's `~/.config/omp-agents/token`.
  To add a machine, the user turns on Phone access on the remote, clicks **Pair**, and pastes the `https://<dns>/#pair=<code>` link into the laptop's Settings → Machines.
  The laptop's server posts the code to the remote's `/api/phone-access/pair` with `Origin: https://<dns>`, names the device after the laptop, and stores what comes back.
  **Remove** on the remote signs the laptop out alone.
- The file is a machine file: Settings sync never carries it.
  Pages never see `token` or `mediaKey`; they get `{ id, name, url, state }` only.

### 2. Transport: the laptop's server relays

- The laptop's server opens one socket per machine to `wss://<dns>/ws`, with `Origin: https://<dns>` and the subprotocol `bearer.<token>`, which `admitSocket` already accepts.
  It sends `watch` for what its own pages watch, and relays frames both ways.
- Pages keep talking only to `127.0.0.1` with the laptop's token; nothing about the page's auth changes.
- The remote needs no new listener, bind address, or Origin rule: Tailscale Serve plus Phone access is the whole remote setup, and its tailnet TLS certificate is what proves the laptop reached the right machine.
- Version skew: the remote's `build` frame must match the laptop's; a mismatch marks the machine **Needs update** and relays nothing, since `ServerMsg` shapes change between builds.

### 3. Roster merge

- Remote `instanceId`s go to the page as `<machine id>~<instanceId>`; one helper in `src/shared/` builds and splits them, and the relay strips the prefix on the way out and adds it on the way in.
  omp `sessionId`s are already unique and stay as they are.
- `RosterHost` gains `machine: { id: string; name: string } | null`, `null` for this computer.
  `broadcasts.ts` merges each machine's last roster into the same `HeardList`, so sidebar, Inbox, and session header name the machine where a row is remote.
- Offline: after a failed connect or a dropped socket, the machine's rows stay with their last state, read-only, under a **Last seen <time>** marker; prompts are refused with "<name> is offline".
  The server retries at 1 s, doubling to 60 s, logs once when the state changes, and raises no notice per attempt.
  A remote past list (`past`) merges the same way while online.

### 4. Opening a remote session and sending a prompt

- Relayed, by `ClientMsg` `t` in `src/server/socket.ts`: `watch` and `resync` for remote views; `prompt`, `dequeue`, `promote`, `interrupt`, `flush`, `edit-prompt`, `complete`, `answer`, `cancel-agent`, `read`, `end`, `rename-session`, `dismiss-interrupted`; `list-models`, `set-model`, `set-thinking`, `set-fast`, `context`, `set-auto-compaction`, `set-advisor`, `goal`.
  Their replies (`items`, `work`, `media`, `turns`, `models`, `completions`, `withdrawn`, `done`) come back with the prefix added.
- Transcript images load through a laptop route that fetches the remote's `/api/media` and `/api/image` with the stored `mediaKey`; the page never gets the remote's key.
- Stays on each server, never relayed: the terminal panel (`/ws/terminal` socket, `terminal-socket.ts`), file opens and `/api/file`, `/api/worktrees*`, the isolation sweep, dictation capture (its text goes into the prompt), and routines, scheduled sends, notices, pins, and preferences.
  A remote session's row hides **Open terminal** and **Open file**.

### 5. Starting a session on a remote

- The `start` message gains `machine: string | null`; the laptop relays a remote start as is.
- The workspace picker lists the remote's `workspaces` frame when a remote is picked; paths are the remote's own and are never mapped to laptop paths.
- A start refused for untrusted project code (`StartResult.trust`) shows as on a local start; trusting it writes the remote's trust file through the remote.

### 6. Security

- Scope: the laptop's key is a paired device on the remote, so it reaches what a phone reaches: every session there, and any command those sessions run, but not Phone access settings or the loopback-only routes.
- Binding: remotes stay on `127.0.0.1`; only the user's tailnet reaches them, through Tailscale Serve.
- A compromised laptop drives every session on every paired remote as that user until each remote removes the device.
  It cannot pair more devices or read a remote's main token.
- A compromised remote can send the laptop false roster rows and transcripts, nothing more: the laptop never runs what a remote sends, and relays only the `ServerMsg` types above, each parsed before it reaches a page.

### 7. Order of work

- 3.2 Machines list: `machinesFile`, Settings → Machines with Add (pairing link), Rename, and Remove, and a per-machine link that probes the machine's socket once a minute for the online, offline, and **Needs update** states.
- 3.3 Roster merge: the per-machine link becomes a persistent socket with the backoff in decision 3, behind the same state, then the id helper, `RosterHost.machine`, the merge in `broadcasts.ts`, the machine name and offline marker in sidebar and Inbox.
- 3.4 Open and prompt: relay the messages in decision 4 and the media route.
- 3.5 Start remotely: `start.machine`, the remote workspace picker.
- 3.2 must land first; its Settings tab and its server client can be built in parallel.
  Once the id helper and `RosterHost.machine` land as the first commit of 3.3, the rest of 3.3 and the server half of 3.4 run in parallel; 3.5 follows 3.4.

## Options considered

- Remote omp over SSH, driven by the laptop's server: rejected by the user, since a session would belong to the laptop while its files and processes live on the remote.
- Pages connect to each remote directly: the page would hold every remote's token in localStorage, and each remote would have to accept the laptop page's Origin, a new hole in `admitSocket` and `writeBody`.
- The remote's main token instead of a device key: same reach over the tailnet, since `writeBodyLocal` already refuses non-loopback hosts, but removing the laptop would mean rotating the token the remote's own desktop window uses.

## Consequences

- Each machine keeps working alone when the laptop is off; the laptop shows a remote session only while it can reach it.
- The laptop's server carries a relay and a second id space; every new socket message must say whether it is relayed.
- Both machines must run the same build.

## Confirmation

- Tests of the relay with a fake remote socket: id prefixing both ways, refusal while offline, the backoff schedule, a `build` mismatch.
- A test that no page frame or route answer contains a machine's `token` or `mediaKey`.

## Revisit when

- omp itself shares sessions across machines, or the user adds a machine with no Tailscale.

## Amendment 2026-12-16: a paired machine's sessions and projects are controlled from here

- No new socket message: **Archive session** on a remote session sends the `end` already relayed in decision 4, from the Inbox, the session header, and the remote row's right-click menu; Inbox **Done** on a finished turn sends the relayed `read`.
  Both are offered only while the machine is online, since an offline machine's rows are read-only.
- A machine's sidebar folder offers **New session**, which opens the New session dialog on that machine; the start is the relayed `start` of decision 5.
- Each server answers `GET /api/projects` with its project list, to its main token and to paired devices alike, since the list is what a phone's page reads anyway.
  The laptop reads a machine's list through `GET /api/machine-projects?machine=<id>`, main token only: it fetches the remote's `/api/projects` with the device key, parses it with `parseProjectList`, and answers 502 on a list it cannot read and 503 while the machine is offline.
  The Projects page shows each online machine's projects under its name, each row unfolding its plan.
- A machine's projects are read-only here: `module-change` stays unrelayed, so editing a plan, a goal, or a decision happens on that machine's own dashboard.
  The second amendment of 2026-12-21 replaces this for the plan.
- The remote row's menu keeps Open, Open in split, pull request links, Copy path, Copy session ID, and Archive session; it leaves out Pin, Workspace settings, and Move to project, which are this computer's.
  Open terminal and file opens stay local-only, as decision 4 says.

## Amendment 2026-12-21: a paired device may add its own SSH key

- Each server answers `PUT /api/ssh-access/device-key` with `{ key }` to its main token and to paired devices alike, the one SSH access route a paired device may call; reading the SSH server's state, turning it on, and adding or removing other keys stay desktop-only behind `writeBodyLocal` and `admitMain`.
  The key is parsed strictly: one line, a known type, a blob that names the same type, an optional comment.
- This widens a paired device's reach from the sessions to a shell login as the same user.
  Decision 6 already lets a paired device run any command through those sessions, so the reach is the same; the difference is that the key outlives the device token: removing the device under Paired phones no longer signs it out of SSH, and its key must be removed under SSH access too.
- On Windows, for an administrator, the key goes in `C:\ProgramData\ssh\administrators_authorized_keys`, which only an elevated process may write: the route starts an elevated PowerShell that shows UAC on that machine, answers at once with `asksPermission: true`, and the key works once someone accepts the prompt there.
  So a paired device cannot add a key to an administrator's account without a person at the machine.
- The laptop reaches it through `PUT /api/machine-ssh` with `{ machine }`, main token only: it reads `~/.ssh/id_ed25519.pub`, making it with `ssh-keygen` when missing, sends it with the device key, and answers `{ command, asksPermission, running }`; 503 while the machine is offline, 502 on an answer it cannot read.

## Amendment 2026-12-21: a paired machine's plan is edited from here

- A machine's project opens on a page of its own here, whose plan ticks, adds, edits, and removes steps while the machine is online.
- The page sends each change as `PUT /api/machine-projects` with `{ machine, change }`, main token only.
  The laptop checks it with `parseProjectChange` and relays it over the machine's link as the `module-change` a page there would send, so a machine that already greets with this frame protocol takes it with no update.
- The page shows a change at once and reads the list again once the machine answered, so a change the machine refused is undone and says why.
- The rest of the project stays read-only here, and no session or Pilot starts from this page: a project's sessions run on its own machine.

## Amendment 2026-12-28: an agent here messages and starts a session on a paired machine

- No new socket message: `resume_session` sends the `prompt` and `promote` of decision 4 to a machine's live session, and `start_sessions` sends the `start` of decision 5, through `MachineRelay.reach` and `MachineRelay.startFor`.
- An agent starts nothing on another machine without the user ticking it in the card, which names the machine; a Pilot's starts without a card stay on this computer, as do a project's sessions.
- A machine that is not online is refused by name, a start before the card shows.
- Re-opening a machine's archived session and `wait_for_session` stay on each computer: neither the past list nor the reply files are relayed.
