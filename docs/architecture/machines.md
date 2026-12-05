# Machines

How this computer's server pairs with another computer's omp-agents server and checks that it answers; see [the decision](../decisions/2026-12-05-machines-are-federated-servers.md).
This covers the machines list, each machine's link, the roster merge, and the relay that opens a remote session through its own server.

`Machines` in `src/server/machines.ts` keeps `{ machines: [{ id, name, url, token, mediaKey, addedAt }] }` in `machines.json` beside the token file (`machinesFile` in `src/paths.ts`), written with mode 0600.
The file is a `JsonFile` with the `secret` option, which treats one other accounts can read as missing, as a token file is, so the next save replaces it at 0600.
`token` and `mediaKey` are the device key the remote's Phone access gave this computer, never the remote's main token.
Settings sync never carries the file, and no route or socket frame sends `token` or `mediaKey`: `Machines.list` answers `{ id, name, url, state }` only.

To add a machine, the page sends the remote's Phone access pairing link, `https://<dns>/#pair=<code>`, which `parsePairingLink` in `src/shared/machines.ts` splits into the `https://` origin and the code.
`pairWith` posts `{ code, name }` to the remote's `POST /api/phone-access/pair` with `Origin` set to the remote's own origin, as a phone's page would, naming this computer after its host name.
A 401 means the code was used, expired, or mistyped; a 403 means the remote's Phone access is off; a failed connection or a 10 s wait names the host it could not reach.
The `id` is a slug of the name, unique on this computer, and never holds `~`.

Each machine has a `MachineLink` in `src/server/machine-link.ts`, which owns its state.
Once `Machines.start` runs, the link keeps a socket open to the remote's `wss://<dns>/ws` with `Origin` equal to its host and the subprotocols `omp-agents` and `bearer.<token>`, which the remote's `admitSocket` accepts.
A first frame that is the `build` frame of the page build this server serves makes the machine `online`; any other first frame makes it `needs-update`, clears its rows, and closes the socket, so nothing from another build reaches a page.
A refusal, an error, a dropped socket, or 10 s without a first frame makes it `offline`, with the time the machine last answered since the server started, and keeps its rows.
The link reconnects 1 s after a failure, doubling each time up to 60 s, and back to 1 s once the machine answers; it logs one line when the state changes and raises no notice.
**Add** starts the machine's link and waits for its first state, so the answer shows it.

## Roster merge

The link keeps the `roster` frames the remote pushes to every socket, whole or as changes, by the remote's `instanceId`, leaving out a row whose `machine` is set, which another machine owns. `parseRemoteHost` in `src/server/remote-host.ts` checks each row and drops a malformed one.
`MachineLink.rows` gives them to this server's page with `instanceId` as `remoteId(<machine id>, <instanceId>)`, `<machine id>~<instanceId>`, from `src/shared/machines.ts`, whose `splitRemoteId` splits it back, and `machine` set to `{ id, name, lastSeenAt }`: `lastSeenAt` is `null` while online, and while offline when the rows were last heard.
It gives none while the machine needs an update or was never reached.
`sessionId`s are already unique and stay as they are; this computer's own rows have `machine: null`.
`Dashboard` takes `Machines` in its constructor, and its roster source of `Broadcasts` appends `Machines.hosts` to the local rows in the same `HeardList`; `Machines`' required `onChange` calls `Dashboard.rosterChanged`, which pushes the roster debounced.
The remote's `past` list is not merged yet.

On the page, the `roster` case in `web/dashboard-state.ts` splits remote rows into `remoteHosts`, apart from `hosts`, so they stay out of the workspaces, pins, counts, Board, alerts, palette, and mentions; `machineGroups` in `web/sessions.ts` gives the roster one folder per machine, and the Inbox lists them with the machine's name in their place.

## Relay

`MachineRelay` in `src/server/machine-relay.ts` takes every socket message about a `<machine>~<instanceId>` session: its `handler` wraps the socket's own handlers and asks `remoteMessage` first, which strips the prefix from the view, scope, or `instanceId` of `prompt`, `dequeue`, `promote`, `interrupt`, `cancel-agent`, `resync`, `complete`, `flush`, `edit-prompt`, `end`, `read`, the model, thinking, fast, context, auto-compaction, advisor, and goal changes, and `answer`.
`rename-session` and `dismiss-interrupted` name their session by `sessionId`, which is the same on both computers, so `route` finds the machine whose rows hold it and sends the message unchanged.
`MachineLink.request` sends it with the link's own `ack` and settles on the remote's `done`, its error included; a machine that is not online refuses at once with `<name> is offline`, or that it runs another build, and nothing is queued. A request with no `done` within the link's wait fails with `<name> did not answer`.
On connecting, the link sends the remote an empty `resume`, which its request ledger needs, then the last `watch`.

The socket's `watch` handler splits the page's views with `splitWatch`: this computer's own go to `Views`, which streams their files, and the machines' to the relay, which keeps them in the socket's `data.machines`, so a reply finds the page, and subscribes their topics.
The relay sends each machine one `watch` with the bare ids of every view some page shows on it. A view a second page begins to show changes no machine's `watch`, so the relay sends that machine a `resync` of it, which sends its items again from scratch.
Every frame the remote sends past its roster and `done` goes through `parseRelayed`, which checks it as `parseRemoteHost` checks rows, drops anything malformed or of another kind, and prefixes its ids again.
`items`, `work`, `media`, and `turns` go to the view's topic, as `Views` publishes this computer's own; `withdrawn`, `completions`, and `models` go to the page whose request is still waiting for them.
An image the remote serves, `/api/image?…` or `/api/media?…`, becomes `/api/machine-media?machine=<id>&url=<its address>`; an inline `data:` image or video stays, and any other address, in an item's images or in the Overview's media, is dropped, so a page never loads from elsewhere.
This server answers `/api/machine-media` through `admitMedia` by fetching the address from the remote with the machine's `mediaKey`, following no redirect and waiting no longer than the link's wait, and passes on the body and type only, with `X-Content-Type-Options: nosniff`, when the type is an image or a video; anything else is a 502. Pages never talk to the remote, and no frame or answer holds `token` or `mediaKey`.

A `start` whose `machine` names a paired machine goes to `MachineRelay.start`, which sends it to that machine as a start of its own, `machine: null`, under the relay's own `reqId`, and refuses at once while the machine is not online; the paths are the machine's own, never mapped to this computer's. `parseClientMsg` takes `machine` on a new session's start only.
The machine's `started` goes to the page that asked, under the page's `reqId`, through `startResult`: a new session's `instanceId` comes back prefixed, so the page opens its pane, and a refusal keeps its error and `trust`, never an `owner`.
A start waits `START_WAIT_MS`, 2 minutes, for the machine, far past a request's wait, since omp starts and checks out there first. One that fails waiting tells the page its session may still start, and the relay keeps hearing that machine's `started` for as long again: a late one reaches the page, whose `settleStart` opens it in place of the failure.
The link keeps the machine's `workspaces` frame, and `MachineView.workspaces` lists its sessions' directories then its added workspaces, less the hidden ones, for the new-session draft.
`GET /api/machine-models?machine=&which=connected|roles&cwd=` (`admitMain`) and `PUT /api/machine-trust` with `{ machine, change }` (`writeBodyLocal`) go through `Machines.api`, which calls the machine's own `/api/models/<which>` or `/api/project-trust` with its device key. The models route checks every model or role and answers `{ models }` or `{ roles }` with their fields alone; the trust route answers `{}`; a refusal or an answer it cannot read is a 502 with the machine's error.
`machineRefusal` in `src/shared/machines.ts` is the one reason a machine refuses, which the link's `refusal` and the draft's machine menu both give, and `MACHINE_GONE` the one text for a machine that left the list.
On the page, `draftPlace` in `web/new-session-place.ts` builds the draft's place once, this computer or a machine, with what it may do there. The composer's machine chip, left of the directory, lists **This computer** then every machine, those not online disabled with the reason; picking one lists its workspaces in the directory picker, with no **Create folder**, reads its models once it has a directory, and hides the branch, the skill toggle, dictation, and scheduling. A machine that leaves the list puts the draft back on this computer.

On the page, a remote row opens its conversation in a pane, whose header names the machine, and the Inbox reads it, with the composer, questions, approvals, and **Stop**; the Inbox's **Open** opens its pane. Archive stays on the machine's own dashboard, in the header as in the Inbox. While the machine is offline, the header shows an amber **Offline** badge with how long since it was last heard, and the composer takes nothing. What runs on this computer stays off: forks, threads, moving the directory, dictation, scheduled sends, and file links, which stay text.

## Routes

`GET /api/machines` goes through `admitMain`, which Phone access's read shares, so a paired phone's token gets 403.
`PUT /api/machines` takes `{ op: "add", link, name }`, `{ op: "rename", id, name }`, or `{ op: "remove", id }` through `writeBodyLocal`, so only this computer's own page changes it, and answers the list after the change.
`parseChange` checks the whole change: it splits the link, gives an empty `name` on add the first label of the remote's DNS name, and holds every name to `DEVICE_NAME` in `src/shared/access.ts`, the rule a phone's name at pairing follows: 1 to 60 letters, digits, spaces, and `.'_-`.
Remove forgets the key here only: the remote's device routes take its own main token, so the remote's Phone access lists this computer until it is removed there.
