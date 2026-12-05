# Machines

How this computer's server pairs with another computer's omp-agents server and checks that it answers; see [the decision](../decisions/2026-12-05-machines-are-federated-servers.md).
This covers the machines list and its checks only: no roster or prompt is relayed yet.

`Machines` in `src/server/machines.ts` keeps `{ machines: [{ id, name, url, token, mediaKey, addedAt }] }` in `machines.json` beside the token file (`machinesFile` in `src/paths.ts`), written with mode 0600.
The file is a `JsonFile` with the `secret` option, which treats one other accounts can read as missing, as a token file is, so the next save replaces it at 0600.
`token` and `mediaKey` are the device key the remote's Phone access gave this computer, never the remote's main token.
Settings sync never carries the file, and no route or socket frame sends `token` or `mediaKey`: `Machines.list` answers `{ id, name, url, state }` only.

To add a machine, the page sends the remote's Phone access pairing link, `https://<dns>/#pair=<code>`, which `parsePairingLink` in `src/shared/machines.ts` splits into the `https://` origin and the code.
`pairWith` posts `{ code, name }` to the remote's `POST /api/phone-access/pair` with `Origin` set to the remote's own origin, as a phone's page would, naming this computer after its host name.
A 401 means the code was used, expired, or mistyped; a 403 means the remote's Phone access is off; a failed connection or a 10 s wait names the host it could not reach.
The `id` is a slug of the name, unique on this computer, and never holds `~`.

Each machine has a `MachineLink` in `src/server/machine-link.ts`, which owns its state; step 3.3 replaces its probe with a persistent socket that retries with backoff, behind the same state.
`probeMachine` opens the remote's `wss://<dns>/ws` with `Origin` equal to its host and the subprotocols `omp-agents` and `bearer.<token>`, which the remote's `admitSocket` accepts, reads the first frame, and closes.
A `build` frame whose `id` is the page build this server serves is `online`; any other first frame is `needs-update`; a refusal, an error, or 10 s of silence is `offline`, with the time the machine last answered since the server started.
The server probes every machine when it starts and after each add, then each link probes once a minute, and logs only when a machine's state changes.

`GET /api/machines` goes through `admitMain`, which Phone access's read shares, so a paired phone's token gets 403.
`PUT /api/machines` takes `{ op: "add", link, name }`, `{ op: "rename", id, name }`, or `{ op: "remove", id }` through `writeBodyLocal`, so only this computer's own page changes it, and answers the list after the change.
`parseChange` checks the whole change: it splits the link, gives an empty `name` on add the first label of the remote's DNS name, and holds every name to `DEVICE_NAME` in `src/shared/access.ts`, the rule a phone's name at pairing follows: 1 to 60 letters, digits, spaces, and `.'_-`.
Remove forgets the key here only: the remote's device routes take its own main token, so the remote's Phone access lists this computer until it is removed there.
