# Machines

How this computer's server pairs with another computer's omp-agents server and checks that it answers; see [the decision](../decisions/2026-12-05-machines-are-federated-servers.md).
This covers the machines list, each machine's link, and the roster merge; nothing a page sends to a remote session is relayed yet, so its rows are read only.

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
`MachineLink.rows` gives them to this server's page with `instanceId` as `remoteId(<machine id>, <instanceId>)`, `<machine id>~<instanceId>`, from `src/shared/machines.ts`, whose `splitRemoteId` splits it back, and `machine` set to `{ id, name, lastSeenAt }`: `lastSeenAt` is `null` while online, and while offline when the rows were last heard, which marks them read only.
It gives none while the machine needs an update or was never reached.
`sessionId`s are already unique and stay as they are; this computer's own rows have `machine: null`.
`Dashboard` takes `Machines` in its constructor, and its roster source of `Broadcasts` appends `Machines.hosts` to the local rows in the same `HeardList`; `Machines`' required `onChange` calls `Dashboard.rosterChanged`, which pushes the roster debounced.
The remote's `past` list is not merged yet.

On the page, the `roster` case in `web/dashboard-state.ts` splits remote rows into `remoteHosts`, apart from `hosts`, so they stay out of the workspaces, pins, counts, Board, palette, and mentions; `machineGroups` in `web/sessions.ts` gives the roster one folder per machine, and the Inbox lists them with the machine's name in their place and offers no action that needs the remote.

## Routes

`GET /api/machines` goes through `admitMain`, which Phone access's read shares, so a paired phone's token gets 403.
`PUT /api/machines` takes `{ op: "add", link, name }`, `{ op: "rename", id, name }`, or `{ op: "remove", id }` through `writeBodyLocal`, so only this computer's own page changes it, and answers the list after the change.
`parseChange` checks the whole change: it splits the link, gives an empty `name` on add the first label of the remote's DNS name, and holds every name to `DEVICE_NAME` in `src/shared/access.ts`, the rule a phone's name at pairing follows: 1 to 60 letters, digits, spaces, and `.'_-`.
Remove forgets the key here only: the remote's device routes take its own main token, so the remote's Phone access lists this computer until it is removed there.
