# Machines

How this computer's server pairs with another computer's omp-agents server and checks that it answers; see [the decision](../decisions/2026-12-05-machines-are-federated-servers.md).
`token` and `mediaKey` are the device key the remote's Phone access gave this computer, never the remote's main token.
Settings sync never carries the file, and no route or socket frame sends `token` or `mediaKey`: `Machines.list` answers `{ id, name, url, state }` only.
Each machine has a `MachineLink` in `src/server/machine-link.ts`, which owns its state.

## Relay

An image the remote serves, `/api/image?…` or `/api/media?…`, becomes `/api/machine-media?machine=<id>&url=<its address>`; an inline `data:` image or video stays, and any other address, in an item's images or in the Overview's media, is dropped, so a page never loads from elsewhere.
This server answers `/api/machine-media` through `admitMedia` by fetching the address from the remote with the machine's `mediaKey`, following no redirect and waiting no longer than the link's wait, and passes on the body and type only, with `X-Content-Type-Options: nosniff`, when the type is an image or a video; anything else is a 502. Pages never talk to the remote, and no frame or answer holds `token` or `mediaKey`.
A start waits `START_WAIT_MS`, 2 minutes, for the machine, far past a request's wait, since omp starts and checks out there first. One that fails waiting tells the page its session may still start, and the relay keeps hearing that machine's `started` for as long again: a late one reaches the page, whose `settleStart` opens it in place of the failure.

## Routes

Remove forgets the key here only: the remote's device routes take its own main token, so the remote's Phone access lists this computer until it is removed there.
