# Agent smoke checks

Every check starts with [Server lifecycle and authentication](#server-lifecycle-and-authentication); add [Browser smoke](#browser-smoke) or [Desktop smoke](#desktop-smoke) for the surface you verify.

## Server lifecycle and authentication

`bun start` serves `http://127.0.0.1:4317` with no window; the user's own desktop app usually runs its server there.
Other agent sessions run smoke servers at the same time, so pick a random smoke port between 20000 and 39999 for the whole session, and check it is free with `lsof -nP -iTCP:<port> -sTCP:LISTEN || echo free`, which prints `free` for a free port instead of failing with `lsof`'s exit code 1.
Start the server with `bash` as a background job: `command: "PORT=<port> bun src/server.ts"`, `async: true`, `timeout: 0`, and `notify: "The access token is in"`, which reports the token line once the server answers.
Finite checks use `async: true` too, with a finite `timeout` and no `notify`.
Do not start a server as a named service (`name` and `ready`): a named service runs in a sandbox that answers "Operation not permitted" for the user's other repositories, such as `~/code/yampa`, so their git probes fail, their workspace and past sessions vanish, and `#past/<id>` stays blank (2026-12-03).
The call prints the job's id, such as `bg_12`; stop only that job with `write({path: "proc://<job id>/kill"})`, omitting `content`; reading that path does not stop it.
`kill $(lsof -ti tcp:<port>)` also kills every process connected to the port, such as another session's desktop window.
The user's own dashboard runs routines and the file inboxes; a server started from an omp session (`PI_SESSION_ID` set) never runs routines or the file inboxes, even after the user's dashboard exits.

Every request needs the access token, stored in `~/.config/omp-agents/token`, or `$XDG_CONFIG_HOME/omp-agents/token` when that is set; the server prints no sign-in address, and `/?token=` signs nothing in.
The page reads the token from its origin's `localStorage`, which only the desktop window's preload fills, so a browser smoke seeds the same entries itself, `pageAccess(token)` from `src/server/auth.ts`, as [Browser smoke](#browser-smoke) shows.
A smoke server that keeps the user's token is safe to hand off by its dashboard address, such as `http://127.0.0.1:<port>/#past/<id>`, in a reply or a `review-pages` list: the user's desktop app opens it signed in, in a window of its own; one on isolated state, with a token of its own, opens in the default browser, signed out.
A desktop smoke can open the window on such a server with `bun launch.ts http://127.0.0.1:<port>/#<route>` in `desktop/`, which starts no server of its own.
For curl, send `Authorization: Bearer <token>` and a matching `Host` header.
The server does not reload and serves the page bundle built at startup.
Restart it after editing `src/` or `web/`.
A session started from the smoke dashboard is a real omp session.
Open `#new/%2Ftmp` to start one in `/tmp`, use a prompt such as `Reply with just the word ok. Use no tools.`, and end it with **End session**.

## Isolated state

A smoke server reads and writes the user's own state: `routines.json`, `token`, and the rest under `~/.config/omp-agents`, and the settings sync's repository under the data directory.
When a check changes that state, such as adding a workspace, start the server with temporary `XDG_CONFIG_HOME` and `XDG_DATA_HOME` (`src/paths.ts`), each a fresh `mktemp -d`.
Its token is then in `$XDG_CONFIG_HOME/omp-agents/token`.
The omp sessions it starts still use the user's omp directory, so they still run with the user's models and sign-ins.
Each session's socket lives under `$XDG_CONFIG_HOME/omp-agents/sessions/<port>/`, and the server refuses a socket path past 103 bytes (`MAX_SOCKET_PATH_BYTES` in `src/keeper-link.ts`), so a smoke that starts sessions needs a short `XDG_CONFIG_HOME` such as `mktemp -d /tmp/oa-c.XXXX`; under macOS's default `$TMPDIR`, starting a session fails with "The session socket path is too long".

For first-launch Get started, isolate `HOME` as well as omp itself with a fresh `PI_CODING_AGENT_DIR`, and use the fresh desktop port's origin/storage.
Keep the config path short, for example `/tmp/oa-c.<suffix>`, and the home, data, and agent paths separate, such as `/tmp/oa-h.<suffix>`, `/tmp/oa-d.<suffix>`, and `/tmp/oa-a.<suffix>`.
Set `OMP_PACKAGE_DIR` to the absolute installed omp package before changing HOME, and omit inherited auth-broker, provider credential, and `PI_CONFIG_FILES` overrides so the smoke does not borrow a real sign-in.
Launch the target checkout through `desktop/launch.ts` (`bun run desktop` from its root), with `OMP_AGENTS_HEADLESS=1`.
The page's onboarding keys are `omp-agents.get-started-dismissed`, `omp-agents.get-started-minimized`, and `omp-agents.get-started-step`; remove all three on the smoke origin to exercise the automatic dialog from the welcome screen again, without clearing the token.
Use `#get-started` to open the dialog and walk all five steps on an existing setup without changing its dismissal.

To exercise the pre-server missing-omp page, start a separate hidden desktop on a free port with `OMP_PACKAGE_DIR` set to a nonexistent package directory, for example `/tmp/oa-no-omp/package`.
Do not point it at a malformed manifest, which intentionally remains an ordinary startup error.
Wait for the data-page heading instead of a server listening line.
The page is owned by `desktop/main.ts`, needs no token, and offers Copy, Retry, and Technical details.
For Retry, let the login shell resolve the newly installed package or update only its discovery variables; HOME, XDG paths, and PORT must stay at their launch values.
These are real installation/configuration paths: never run the kit installer or terminal-publishing mutation on the user's agent directory for a visual-only check.

The server strips its own `PORT` and `OMP_AGENTS_PARENT` from the sessions, shells, and commands it starts (`childEnv` in `src/proc.ts`), so a smoke server an agent starts takes the port it is given and does not exit when its stdin ends.

## Browser smoke

Obscura, the MCP browser every session has, refuses `localhost` and `127.0.0.1` unless its MCP mount sets `OBSCURA_ALLOW_PRIVATE_NETWORK=1` or `--allow-private-network`, with which it opens a smoke server.
Otherwise use `scripts/browse.ts`, which opens any local page in the `playwright-core` Chromium, or prove a dashboard route's texts with [Smoke proof](#smoke-proof), which also checks that the server serves this checkout as it is now.
omp's own `browser` is turned off for now (`browser.enabled = false`); eval has no `browser` global.
The page first loads without a token and says to open the omp agents app; sign it in with `scripts/smoke-sign-in.ts`, which prints only the path of the script it writes, so the token, or anything derived from it, never shows in a tool's output, since transcripts stay on disk.
Never print the token or `pageAccess`'s entries, and never paste them into a script you evaluate.
For Storage cleanup, a real agent directory is safe only for the dry-run preview.
Exercise every apply with `PI_CODING_AGENT_DIR` and `OMP_WORKTREE_DIR` pointed at fixture directories, along with isolated XDG config and data.
Do not apply cleanup to the user's sessions during a smoke.

## Activity reconcile

`scripts/activity-reconcile.ts` starts no server; start a smoke server first.
A smoke server records only while it holds `server.lock`, so run it against a server on isolated state.

## Smoke proof

A smoke server serves the code it started with, so a check against a server started before the last edit, or from another worktree, proves nothing about the edit.
The server prints what it serves at startup, as `Serving <checkout> <branch>@<commit>, tree <tree>, page <page>`, and answers it at `GET /api/dashboard/build`.
`scripts/smoke-proof.ts` checks that first, then opens a route and waits for texts to show or go away.
It reports one of these verdicts for the server's checkout:
- `match`: the server serves this checkout as it is now, and the run goes on.
- `stale`: the checkout changed since the server started; restart the smoke server and run again.
- `other-checkout`: the server runs from another checkout, which the report names; start a smoke server from this one.
- `unknown`: the server names no git checkout, as a packaged app does; start a smoke server from this checkout.

Anything but `match` exits 1 before a browser opens.
A text counts as visible when an element whose whole text is exactly it, case and all, shows inside the viewport, so a longer title holding it or a row scrolled out of view does not count.

## Smoke server

`scripts/smoke-server.ts` is the default way to start a smoke server: it rebuilds the fixture in `oa-smoke-<port>` beside the checkout, since the page lists no session that ran under `/tmp` and the checkout's workspace would claim a fixture repository inside it, links it as `/tmp/oa-f<port>`, short enough for session sockets, then serves this checkout on that port with the fixture's `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, and `PI_CODING_AGENT_DIR` through that link.
It builds the fixture from the live setup, or with `--snapshot`, or when the computer has no omp-agents config as in CI, from the snapshot committed in `fixtures/smoke/`.
Start it as the background job of [Server lifecycle and authentication](#server-lifecycle-and-authentication), with `command: "bun scripts/smoke-server.ts --port <port>"`, `async: true`, `timeout: 0`, and `notify: "The access token is in"`; it takes `--workspace` and `--session`.
It drops the `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_<n>`, `GIT_CONFIG_VALUE_<n>`, and `GIT_CONFIG_PARAMETERS` it inherits, since an eval harness's leftovers there rewrite every remote to `/nonexistent/model-replay-has-no-remote/`, and a leftover `GH_CONFIG_DIR` would point `gh` at a signed-out eval fixture, so every repository showed unmatched.
The page then lists the fixture's workspaces, their pull requests read live from GitHub, their project memory, and its past sessions, each moved into its workspace's fixture repository; Claude Code's and Codex's sessions stay out, as the server gets empty `CLAUDE_CONFIG_DIR` and `CODEX_HOME`.
Its token is in `/tmp/oa-f<port>/config/omp-agents/token`, so run [Smoke proof](#smoke-proof) and `scripts/smoke-sign-in.ts` with `XDG_CONFIG_HOME=/tmp/oa-f<port>/config`.
Start `bun src/server.ts` yourself only for a check that needs the user's own state, such as their routines.

## Parity harness

`scripts/pr-parity.ts` compares the pull request panel with T3 Code's, so a change to it shows its screenshots before and after.
Start a smoke server from this checkout first; the harness starts nothing, and exits 1 with the reason unless the server serves this checkout as it is now, as [Smoke proof](#smoke-proof) checks.

## Desktop smoke

The desktop shell opens a real window on the user's screen unless `OMP_AGENTS_HEADLESS=1` keeps it hidden, out of the Dock, and without notifications or sounds, so every desktop smoke sets it.
After `bun run build` in `desktop/`, start a named service on your smoke port with `OMP_AGENTS_HEADLESS=1 PORT=<port> bun launch.ts --remote-debugging-port=<page port> --inspect=<main port>` and `ready: {port: <port>}`, since its server's `The access token is in` line does not reach the service's log.
Its server runs in the named service's sandbox, which hides the user's other repositories, so check a route that needs them, such as `#pull-requests` or `#past/<id>`, with [Smoke proof](#smoke-proof) against a [Smoke server](#smoke-server) instead.
The hidden window still renders, and `Page.captureScreenshot` captures it.
Only a check of what reaches the user's screen, such as notifications, the Dock badge, sounds, window position, or full screen, runs without `OMP_AGENTS_HEADLESS`, and only once the user agrees to a window opening.
The window signs itself in, so it needs no token from you.
Pick both debugging ports the same way as the smoke port, each free.
Drive the window through the Chrome DevTools Protocol: `osascript` keys go to the user's frontmost app, not the target window.

- Page: `http://127.0.0.1:<page port>/json` lists it; `Runtime.evaluate` runs JS and `Page.captureScreenshot` captures it.
- Main process: `http://127.0.0.1:<main port>/json` lists it; evaluate `process.mainModule.require("electron")` to reach `app`, `BrowserWindow`, and `Menu`.
  `BrowserWindow.getAllWindows()[0].close()` is what Cmd+Shift+W does, `app.emit("activate")` a Dock click, which shows the window only without `OMP_AGENTS_HEADLESS`, and `app.quit()` Cmd+Q.
  Replace `shell.openExternal` with a function recording its address to verify links without opening the user's browser.

Evaluate through a helper that throws when the script throws.
`Runtime.evaluate` reports a page exception in `exceptionDetails` and still answers, so a helper returning `result.result.value ?? result` hands the caller an object instead of the value.
The page's content security policy limits `fetch` to its own origin, so `fetch` of a `blob:` image URL fails.
Read such an image by drawing it on a canvas and calling `toDataURL()`.

The page's `window.close()` destroys the window and quits the app, unlike Cmd+Shift+W.
