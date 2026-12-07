---
status: accepted
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - desktop/browser-guests.ts
supersedes: 2026-10-28-preview-embeds-the-session-app-in-a-webview
---

# The Browser embeds the session's app in a webview

In the context of the details sidebar's **Browser** tab, once called **Preview**, facing a record that still refused every address off this computer and used react-grab's interface, which two later records replaced, we chose to keep the Electron `<webview>` over an `<iframe>` and over a `WebContentsView`, so the app renders as a real top-level page that the dashboard lays out as one element, accepting a desktop-only feature and Electron's `webviewTag`, which the main process locks down itself.

## Context

An `<iframe>` needs the dashboard's CSP opened to every loopback port, breaks on apps that refuse framing, and cuts off the app's cookies; a `WebContentsView` must follow the sidebar through IPC and cannot sit under the dashboard's menus and dialogs.
[Browser follows sign-ins off this computer](2026-10-28-browser-follows-sign-ins-off-this-computer.md) let the guest follow any web address, and [Browser's Select runs in the app with react-grab's primitives](2026-10-28-browser-select-runs-in-the-app-with-react-grab-primitives.md) replaced react-grab's interface; both stay in force.

## Consequences

- `desktop/browser-guests.ts` forces the guest's preload, sandbox, context isolation, and `persist:omp-preview` partition in `will-attach-webview`, and starts it on a loopback address.
- The guest follows any web address in place; the address field loads and saves loopback addresses only, and a pick reaches the composer only from a loopback page.
- A browser tab and a paired device get no Browser tab, since only the desktop bridge offers it.
- The tab stays mounted once shown, so switching tabs does not reload the app.

## Revisit when

Electron deprecates `webviewTag`, or the Browser must run outside the desktop app.
