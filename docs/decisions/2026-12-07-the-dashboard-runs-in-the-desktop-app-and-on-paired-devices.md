---
status: accepted
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - web/api.ts
  - web/components/signed-in.tsx
  - src/server/phone-access.ts
  - src/server/auth.ts
supersedes: 2026-10-26-the-dashboard-runs-only-in-the-desktop-app
---

# The dashboard runs in the desktop app and on paired devices

In the context of where the dashboard's page runs, facing a desktop-only rule that Phone access and federated machines both broke on purpose, we chose to sign in two kinds of page, the desktop window with the Mac's token and a browser that traded a pairing link for a key of its own, over keeping the dashboard desktop-only and over letting any browser tab sign in with the Mac's token, so a phone and another machine reach the sessions while no address carries the Mac's token, accepting a second kind of page that must hide what acts only on the Mac.

## Context

[The dashboard runs only in the desktop app](2026-10-26-the-dashboard-runs-only-in-the-desktop-app.md) kept the page, its shortcuts, and its notifications to one surface.
[Phone access goes through Tailscale Serve, with a key per phone](2026-11-09-phone-access-goes-through-tailscale-serve-with-per-device-keys.md) then served the page to a phone's browser, and [Machines are federated servers](2026-12-05-machines-are-federated-servers.md) pairs a laptop's server with each remote as a device.

## Consequences

- The desktop window still gets the Mac's token from the shell's main process; no address carries it, and `/?token=` signs nothing in.
- A browser signs in only by opening a `#pair=<code>` link from Settings › Phone access, which `exchangePairingCode` in `web/api.ts` trades once for the device's own key; the server keeps only the key's hash, and **Remove** signs that device out alone.
- A paired page is marked as one, and hides what acts only on the Mac.
- A browser tab with no key shows the notice in `web/components/signed-in.tsx`, which sends the user to the desktop app or to pairing.
- A paired machine never runs a page against the remote: the laptop's server relays, so pages still talk only to their own server.

## Revisit when

A device needs to reach the dashboard without Tailscale, or a paired page needs something only the Mac's token allows.
