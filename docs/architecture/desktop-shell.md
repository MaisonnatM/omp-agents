# Desktop shell

`desktop/` is the desktop app: an Electron main process, `desktop/main.ts`, in its own package, so the root `bun install` never fetches Electron.
Electron's main process runs on Node, which cannot load omp's TypeScript modules or the server's `Bun.*` calls, so the shell runs the server as a child process on Bun and never imports it: `bun src/server.ts` from a checkout, and in the packaged app the Bun binary it ships in `Contents/Resources/server/bin/bun` on the bundled `server.js`, with `OMP_AGENTS_RESOURCES` naming that directory (`src/server/resources.ts`) so the server reads its prebuilt page and the starter kit from it.
omp's sessions run on that same Bun, through `process.execPath`.
It imports from `src/` only `src/shared/` and the Node-safe helpers the `desktop-seam` lint rule lists; `bun build` bundles them into `desktop/dist/main.cjs`, and `desktop/preload.ts` into `desktop/dist/preload.cjs`.
`src/server/address.ts` holds what the two processes must agree on: the port from `PORT`, the host names the server answers to, the line it prints once it listens, and the line it prints before it restarts in place.
`OMP_AGENTS_HEADLESS=1` keeps the window hidden and the app out of the Dock, shows no notification, badge, or sound, and a Dock click or a second launch does not show the window; agents' smoke checks drive it over CDP ([Agent smoke checks](../agent-smoke.md#desktop-smoke)).

- At launch it calls `loadToken`, as the server does, so whichever runs first creates the token file, and asks `GET /api/hello?nonce=<nonce>` on the port with a fresh random nonce.
  Only an omp-agents server that holds this token can answer with `helloProof`, the HMAC of the token, the port, and the nonce, so the shell sends the token nowhere else.
  A refused connection starts a server.
  Any other answer means the port is taken, and the window says so.
- The shell takes the server as started once it prints `listeningLine` (`omp-agents (omp v…) on http://127.0.0.1:<port>`), not once the port answers: another server that took the port while this one built its page would answer too, and the shell would then own a server that is about to fail.
- It spawns the server with `OMP_AGENTS_PARENT=stdin` and an open stdin pipe that it never writes to.
  The server calls its `shutdown()` when that pipe ends, which it does however the shell exits, `SIGKILL` included, so no server outlives the app and holds the port.
  On a normal quit, the shell sends `SIGTERM` and waits up to 10 seconds for the server to write its stores and let go of its sessions.
  Quitting leaves the sessions the server started running, as a restart or a crash does: the server cannot tell a quit from a restart, **Restart to Install** quits too, and the next launch shows them live again, while **End session** stays the one way to stop a session.
- **Update dashboard** runs the server again inside the same process ([Updating the dashboard](updating-the-dashboard.md)), so the shell keeps its child, its pipes, and the window; the page in the window reloads itself once its socket hears a new build.
- `desktop/server-supervisor.ts`, free of Electron so a test runs it on Bun, starts the server and follows it; `desktop/main.ts` only turns what it reports into the window's page: the dashboard once a server listens, unless the window shows it already, the error page with the server's last 40 lines and **Retry**, or the missing-omp notice.
  A server that prints no listening line within 60 seconds of its start, or of the `restartingLine` it prints before `process.execve`, is stopped and counts as stopped.
  The window keeps its page while the server is away, and the page reconnects by itself.
  Quitting and **Restart to Install** stop the server, a rollback's `bun install`, and a wait before a restart alike, so nothing starts again after them.
  The packaged app runs from no checkout, so it restarts its server but never rolls back.
- The window loads `http://127.0.0.1:<port>/`, a navigation that sends `Sec-Fetch-Site: none`, so `servePage` answers it with the page, and the socket's `Origin` matches its `Host`.
  A custom scheme for the page would fail that check.
- No address carries the token.
  The preload, before the page's scripts run, asks the main process over the synchronous `ACCESS_CHANNEL`, and writes each entry of the answer into the page's `localStorage`.
  The main process answers `pageAccess(token)`, the token and the media key, only when the message comes from the window's own dashboard frame, and `null` otherwise, so the shell's own notice pages get nothing.
- `setWindowOpenHandler` denies every new window: it loads the dashboard's own page, with the address's hash, in the window itself, and hands other `http:` and `https:` addresses, `/api/` media links included, to `openOutside`; `will-navigate` hands any address outside the dashboard's origin to `openOutside` too.
  `openOutside` gives `openOwnApp` the first try and `shell.openExternal` the rest.
  An empty `window.open`, which a page opens before it knows the address, returns `null`, so the MCP sign-ins in `web/use-sign-in.ts` then open the address themselves once the server names it.
- The page runs with context isolation and the sandbox on, and gets no Node or Electron API.
  Its `openDashboard`, absent in an app built before it, which **Review visuals** calls for each listed page, invokes `OPEN_DASHBOARD_CHANNEL` with the address, and the main process answers whether `openOwnApp` took it, only for the window's own dashboard frame.
- The session's permission handlers grant only clipboard writes and full screen, and only to the dashboard's own page; every other request is refused.
  Session notifications come from the main process, so the page needs no notification permission.
- The app keeps its data, its localStorage, window bounds, and single-instance lock, in `port-<port>` under Electron's `userData`, so a smoke run on another port is an instance of its own beside your app.
- `openOwnApp` opens the page of another omp-agents server on this computer, such as an agent's smoke server, in an instance of its own, since no browser tab or Browser guest gets the token.
  It takes only `http://127.0.0.1:<port>/` or `http://localhost:<port>/` with any hash, on a port other than the app's own, and only once `probe` gets that port's `helloProof` for this token; it then spawns the app, `process.execPath` with the app's directory when unpackaged, with the page's address as its argument.
- The page's **Browser** is a `<webview>` of a session's dev server, which `webviewTag` allows ([Browser](../usage/browser.md)).
  `desktop/browser-guests.ts` owns its guests: `will-attach-webview` refuses one that a page other than the dashboard adds, or whose address is not on this computer (`isLoopbackUrl` in `src/shared/desktop-bridge.ts`), and forces its preload, context isolation, the sandbox, no Node, and the `persist:omp-preview` partition, so the app's cookies and storage outlive a launch apart from the dashboard's.
  Each attached guest follows any `http:` or `https:` navigation and redirect in place, so a sign-in round trip through a provider ends in the guest, and refuses other schemes.
  The partition's permission handlers grant only `clipboard-sanitized-write`, for the app's own Copy buttons, and only to a guest of the dashboard.
  Any script in the app can post the picker's and Canvas's messages or replace their scripts, so the app can change what one **Attach** appends to the composer, never send it, and `resolveSelection` in `web/use-webview.ts` reads nothing unless the guest's page is on this computer, so a site the app signs in through cannot append either.
- The packaged app, launched by Finder or at login, gets no shell environment, so `desktop/shell-env.ts` runs the login shell (`$SHELL -ilc`) once at startup and merges its environment into `process.env` before the server starts; omp, `gh`, and `git` are then found as in a terminal.

## Packaging and releases

`.github/workflows/release.yml` runs on every push to `main`, one run at a time with a newer push cancelling an older run, in four jobs.
`test` runs the checks with a read-only token and no secret.
`build` sets `desktop/package.json`'s patch version to the run number, keeping its major and minor, and builds arm64 and x64 on an Apple silicon runner; the signing secrets reach only its signing step, and its token only reads.
`build-linux` sets the same version and builds the x64 and arm64 AppImages, unsigned, with a read-only token.
`publish`, the one job whose token can write, downloads the artifacts and creates a GitHub Release tagged `vX.Y.Z` with every one, running no code from the checkout.
Every action is pinned to a commit, with its tag in a comment, and no checkout keeps its token in `.git/config`.
