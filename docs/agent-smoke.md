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

`bun test src/server/application-socket.test.ts` starts the actual application with temporary config and data directories and checks the dashboard socket through its real upgrade route.
It refuses an unauthenticated handshake and a foreign origin, then authenticates with the browser's subprotocols, waits for the initial roster, and checks that the server negotiates only `omp-agents`, never the credential.
This guardrail runs with `bun test` in CI and the pre-push hook; helper-only socket tests do not replace it.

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

Obscura, the MCP browser every session has, refuses `localhost` and `127.0.0.1`, so it never opens a smoke server.
The `chrome-devtools` MCP server is configured but disabled; mounted with `o2ctl mcp mount chrome-devtools`, chrome-devtools-mcp 1.15 answers every page call with "Requesting main frame too early!" against Chrome 158 and against Chrome for Testing 159 (2026-12-03), so do not rely on it.
Use `scripts/browse.ts`, which opens any local page in the `playwright-core` Chromium, or prove a dashboard route's texts with [Smoke proof](#smoke-proof), which also checks that the server serves this checkout as it is now.
omp's own `browser` is turned off for now (`browser.enabled = false`); eval has no `browser` global.

```sh
bun <worktree>/scripts/browse.ts <url> [--dashboard] [--token <token>] [--click <text>]... [--wait <text>]... [--width 1920] [--height 1080] [--timeout <seconds, default 15>] [--out <dir>]
```

It loads the address, clicks each `--click` text in order, waits for each `--wait` text to show, then writes `screenshot.png` and the page's visible text as `text.txt` to `tmp/browse/<time>/` or `--out`.
It prints the title, the final address, those paths, and every console error or warning, page error, failed request and HTTP 400+ answer, so a blank page or a broken call shows without opening the screenshot.
It works for any app on this machine, such as a yampa dev server; `--dashboard` signs the page in to an omp-agents server first, with `--token` defaulting to the token file, as for [Smoke proof](#smoke-proof), and never prints the token.
Read the screenshot with `read`; for hover, motion or several steps, write a short `playwright-core` script in the same way.

If the `chrome-devtools` tools work again: every page tool takes a `pageId`; `list_pages` names it, and the first page is `1`, which the kit's `chrome-devtools-page` extension fills in when a call leaves it out.
Chrome starts at 800×600, below the layout's desktop breakpoints, so call `resize_page` with `width: 1920, height: 1080` before screenshots.

The page first loads without a token and says to open the omp agents app; sign it in without the token, or anything derived from it, ever showing in a tool's output, since transcripts stay on disk.
Write the sign-in script, which prints only its path:

```sh
bun <worktree>/scripts/smoke-sign-in.ts [--token <token>] [--out <path>]
```

It writes `tmp/smoke/sign-in.js`, readable by you alone, which puts `pageAccess(token)` into `localStorage` and reloads the page; `--token` defaults to the token file the server reads, so against a smoke server run it with that server's `XDG_CONFIG_HOME`.
Then `navigate_page` to `http://127.0.0.1:<port>/`, and `evaluate_script` with `sourcePath` set to the printed path.
Never print the token or `pageAccess`'s entries, and never paste them into `evaluate_script`'s `function`.

Check the result with `take_snapshot` or `take_screenshot`; `list_console_messages` and `list_network_requests` show page errors and failed calls, and `performance_start_trace` with `reload: true, autoStop: true` measures load.

The page routes through the URL hash; `web/routing.ts` parses it.
Besides a live session's own hash, the routes are:

- `#past/<session id>`, `#session/<session id>`;
- `#pull-requests`, `#pull-requests/<owner>/<repo>/<number>`, `#pull-requests/<owner>/<repo>/<number>/files`, `#pull-requests/<owner>/<repo>/<number>/files/<encoded path>`;
- `#sport`, `#sport?day=<YYYY-MM-DD>`, `#sport/journal`, `#sport/journal?open=<log id>`, `#sport/progress`;
- `#routines`, `#routines?workspace=<encoded dir>`, `#routines/new`, `#routines/<routine id>`, `#routines/<routine id>/edit`;
- `#notifications`;
- `#new`, `#new/<encoded cwd>`, `#scheduled/<send id>`;
- `#get-started`, which always opens Get started's setup dialog over the home, even after local dismissal;
- `#settings`, `#settings/<section>`, where `<section>` is `analytics`, `activity`, `preferences`, `keyboard`, `providers`, `integrations`, `mcp-servers`, `source-control`, `workspaces`, `sync`, `phone`, `storage`, `models`, `agents`, `omp`, `omp-memory`, `files`, `extensions`, `workflows`, `decisions`, or `worktrees`.

For Storage cleanup, a real agent directory is safe only for the dry-run preview.
Exercise every apply with `PI_CODING_AGENT_DIR` and `OMP_WORKTREE_DIR` pointed at fixture directories, along with isolated XDG config and data.
Do not apply cleanup to the user's sessions during a smoke.

## Activity reconcile

`scripts/activity-reconcile.ts` checks that Settings › Activity counts exactly what a browser did.
Start a smoke server first; the script starts nothing.

```sh
bun scripts/activity-reconcile.ts --url http://127.0.0.1:<port> [--token <token>] [--agent]
```

It launches Chromium from `playwright-core` without its automation flags, opens six views, presses three shortcuts, runs two palette commands, and starts a session in `/tmp` with one prompt, then waits for the recorder's flush.
It compares `GET /api/activity?range=today` before and after with what it did and prints `reconcile: 0 differences`, or each difference and exits 1.
`--token` defaults to the content of the token file that `src/paths.ts` names, which honors `XDG_CONFIG_HOME`, so against a smoke server on isolated state run the script with the same `XDG_CONFIG_HOME` or pass `--token`.
With `--agent` it keeps the automation flags and passes with `reconcile: 0 rows recorded for automated browser`.
A smoke server records only while it holds `server.lock`, so run it against a server on isolated state.
`scripts/activity-bench.ts --rows <n> --runs <n>` times the store's appends and the 90-day read on a throwaway database.

## Capacity check

`bun run capacity [--duration 30] [--every 3]` samples every omp session's processes (its keeper, omp, and their child jobs), each dashboard server, and the desktop app's window renderers, read-only.
It prints each one's mean and p90 CPU and its memory, the totals, the busy cores, the memory in use, the load average, and the swap.
Its last line estimates how many sessions this computer runs at once with input still answering within 100 ms, with the formula in the script's header.

## Replay bench

`scripts/replay-bench.ts` replays a large live session through the server's transcript path and the page's store, headless, and times the worktrees list.

```sh
bun scripts/replay-bench.ts [--sizes 61,130] [--runs 5] [--seed <omp session .jsonl>] [--tokens 2000] [--token-ms 1] [--worktrees 60]
```

For each size in MB it writes a throwaway session file by repeating the seed's messages with fresh ids and timestamps; the seed defaults to a committed smoke fixture, so it runs on any machine, and a real session under `~/.omp/agent/sessions` makes the bytes more realistic.
It times the file's first read until the page's store holds every item, one reply of `--tokens` tokens streamed as omp's events until the store holds its whole text, and the settle once the finished message reaches the file.
A checkout with the delta assembler streams omp's delta frames through it; an older one gets omp's whole frames, as its server asked omp for.
Every case fails instead of reporting a time when the store holds the wrong item count or reply text, or the list misses a worktree, so an empty pane cannot pass as a fast one.
It prints the median and p90 of `--runs` runs per case, the bytes the socket would carry, and the load average.
To compare two commits, run the same script in a worktree of each, under `heavy.py`, with the same arguments.

## Smoke proof

A smoke server serves the code it started with, so a check against a server started before the last edit, or from another worktree, proves nothing about the edit.
The server prints what it serves at startup, as `Serving <checkout> <branch>@<commit>, tree <tree>, page <page>`, and answers it at `GET /api/dashboard/build`.
`scripts/smoke-proof.ts` checks that first, then opens a route and waits for texts to show or go away.

```sh
bun scripts/smoke-proof.ts --omp http://127.0.0.1:<port> [--token <token>] [--route <hash>] [--expect <text>]... [--expect-absent <text>]... [--timeout <seconds, default 15>] [--checkout <dir>] [--run <name>]
```

`--omp` is the server's origin, without a token.
`--token` defaults to the token file's content, as for [Activity reconcile](#activity-reconcile).
It compares the server's checkout and working tree with this checkout's, or with `--checkout`'s, as `git add -A` would stage it now, untracked files included and ignored ones not.

- `match`: the server serves this checkout as it is now, and the run goes on.
- `stale`: the checkout changed since the server started; restart the smoke server and run again.
- `other-checkout`: the server runs from another checkout, which the report names; start a smoke server from this one.
- `unknown`: the server names no git checkout, as a packaged app does; start a smoke server from this checkout.

Anything but `match` exits 1 before a browser opens.
On `match` it seeds the page's `localStorage` with `pageAccess(token)` before the page loads, opens `--omp` with `--route` as its hash in headless Chromium at 1920×1080, and checks that the tab ran the page the server built, hashing the `index.html` it loaded as the server does.
Once the page has drawn the roster, it polls until every `--expect` text is visible and every `--expect-absent` text is not, or `--timeout` passes, then takes a screenshot.
A text counts as visible when an element whose whole text is exactly it, case and all, shows inside the viewport, so a longer title holding it or a row scrolled out of view does not count.
It writes `tmp/smoke/<run>/report.json`, `report.md`, and `screenshot.png`, prints that directory, and exits 0 only when provenance matches, the tab ran the served page, and every expectation held.
The report holds both identities, the verdict, the address, the route, the page check, each expectation's result, and the time; `<run>` defaults to the local commit and the time.

## Smoke fixture

`scripts/smoke-fixture.ts` copies real data from the live setup into `tmp/smoke-fixture/`, so a smoke check runs on what the user sees rather than on an empty dashboard.
It only reads the live setup: the user's `~/.config/omp-agents`, omp's session files, and each repository stay as they are.

```sh
bun scripts/smoke-fixture.ts [--out <dir, default tmp/smoke-fixture>] [--workspace <dir>]... [--session <file.jsonl>]...
```

`--workspace` defaults to `~/code/omp-agents` and `~/code/yampa`.
For each workspace it writes:

- `repos/<name>/`, a fresh git repository holding only the workspace's `refs/omp/memory`, its project memory, with the workspace's `origin` as its own;
- one past session, copied with its artifacts directory under `agent/sessions/<omp's directory for its cwd>/`: the newest session file of 100 KB to 3 MB that nothing wrote to in the last 30 minutes, or each `--session` instead.

It also writes `config/omp-agents/workspaces.json`, listing the fixture repositories, `pull-requests.json`, the pull request list as `GET /api/pull-requests` answers it for them, read fresh from GitHub, and `manifest.json`, naming each source, its copy, and the counts.
The session copies and the JSON files are read-only.
Every other entry of omp's directory, `~/.omp/agent` or `PI_CODING_AGENT_DIR`, is a link in `agent/`, so a session the fixture's server starts keeps the user's models and sign-ins, and writes its session file into the fixture.
The dashboard modules it loads write into `config/` and `data/` there, never into the user's own; `gh` keeps the user's sign-in through `GH_CONFIG_DIR`, which `scripts/smoke-server.ts` sets to the user's own `~/.config/gh`, or `$XDG_CONFIG_HOME/gh`, whatever `GH_CONFIG_DIR` it inherits.
It prints each workspace's memory and pull request counts, each session's id and title, and the fixture's directory.

### Smoke server

`scripts/smoke-server.ts` is the default way to start a smoke server: it rebuilds the fixture in `oa-smoke-<port>` beside the checkout, since the page lists no session that ran under `/tmp` and the checkout's workspace would claim a fixture repository inside it, links it as `/tmp/oa-f<port>`, short enough for session sockets, then serves this checkout on that port with the fixture's `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, and `PI_CODING_AGENT_DIR` through that link.
It builds the fixture from the live setup, or with `--snapshot`, or when the computer has no omp-agents config as in CI, from the committed [Smoke snapshot](#smoke-snapshot).
Start it as the background job of [Server lifecycle and authentication](#server-lifecycle-and-authentication), with `command: "bun scripts/smoke-server.ts --port <port>"`, `async: true`, `timeout: 0`, and `notify: "The access token is in"`; it takes `--workspace` and `--session` as the fixture does.
It drops the `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_<n>`, `GIT_CONFIG_VALUE_<n>`, and `GIT_CONFIG_PARAMETERS` it inherits, since an eval harness's leftovers there rewrite every remote to `/nonexistent/model-replay-has-no-remote/`, and a leftover `GH_CONFIG_DIR` would point `gh` at a signed-out eval fixture, so every repository showed unmatched.
The page then lists the fixture's workspaces, their pull requests read live from GitHub, their project memory, and its past sessions, each moved into its workspace's fixture repository; Claude Code's and Codex's sessions stay out, as the server gets empty `CLAUDE_CONFIG_DIR` and `CODEX_HOME`.
Its token is in `/tmp/oa-f<port>/config/omp-agents/token`, so run [Smoke proof](#smoke-proof) and `scripts/smoke-sign-in.ts` with `XDG_CONFIG_HOME=/tmp/oa-f<port>/config`.
Start `bun src/server.ts` yourself only for a check that needs the user's own state, such as their routines.

### Smoke snapshot

`fixtures/smoke/` is a small anonymized copy of one smoke fixture, committed so a computer without the user's setup, such as CI, still serves real data: `manifest.json`, `pull-requests.json`, each workspace's project memory in `memory/<name>.json`, and each past session in `sessions/`.
`bun scripts/smoke-snapshot.ts --write` builds a live fixture with `scripts/smoke-fixture.ts`, rewrites the snapshot from it, deletes it, and runs the secret check; `--from <fixture>` takes an existing fixture instead, and `--name` and `--login` add people to hide.
Each copy keeps 16 messages of a session with the rest of their turn's tool results, 12 memories of a workspace, and 5 pull requests of a repository, and cuts every string at 2,000 characters.
It replaces the fixture's directory with `@FIXTURE@`, secrets with the redact-secrets extension's marks, home directories with `/Users/me`, emails, GitHub logins, names, avatars, UUIDs, and Slack and Linear ids with stand-ins, and images with a blank pixel.
The people it hides are the user, by git's `user.name` and email and their computer account, and every author, reviewer, contributor, and recent pull request author of each workspace's GitHub repository, by login and by their GitHub profile's name.
Each stand-in is a keyed hash, so a refresh writes the same stand-in for the same value and the diff stays small; the key is a random file, `smoke-snapshot.key` in the checkout's git directory, which never leaves the computer.
`bun scripts/smoke-snapshot.ts --check` exits 1 naming each file that holds a token, a key the redact-secrets extension finds, an email outside `example.com`, a real home directory or avatar, or a hidden person's name; `scripts/smoke-snapshot.test.ts` runs it on the committed snapshot and boots a smoke server from it.
`--restore --out <dir>` rebuilds a smoke fixture from the snapshot, with `@FIXTURE@` back as `<dir>`, which is what `scripts/smoke-server.ts` runs in snapshot mode.
A monthly routine refreshes the snapshot from the live setup and commits it when it changed and its check passed.

## Parity harness

`scripts/pr-parity.ts` compares the pull request panel with T3 Code's, so a change to it shows its screenshots before and after.
Start a smoke server from this checkout first; the harness starts nothing, and exits 1 with the reason unless the server serves this checkout as it is now, as [Smoke proof](#smoke-proof) checks.

```sh
bun scripts/pr-parity.ts --omp http://127.0.0.1:<port> [--token <token>] [--t3 <url>] [--pr owner/repo#N] [--draft N] [--merged N] [--closed N] [--theme light|dark|both] [--page <hash>]... [--run <name>]
```

`--omp` is the server's origin and `--token` defaults to the token file's content, as for [Smoke proof](#smoke-proof); the harness seeds the page's `localStorage` with `pageAccess(token)` before it loads.
It opens `#pull-requests/<owner>/<repo>/<number>` in headless Chromium at 1440×900 with the panel pinned to 720 pixels, in light and dark, and captures Summary, Timeline, Code, the checks popover, the `⋯` menu, the Check out menu, the open comment and review composer, and the Summary scrolled down; `--draft`, `--merged`, and `--closed` add the Summary of other pull requests of the same repository.
`--pr` defaults to `yampa-ai/yampa#6833`.
A state whose control the app lacks is reported `absent`.
`--page` adds a whole-window capture of another route of the dashboard, such as `settings` or `past/<session id>`.
`--t3` takes a running T3 Code's address, with any query its pairing needs; without it only the dashboard is captured.
Masks cover avatars, `<time>` elements, and labels such as `updated 8m ago` or `Today`, in magenta; add a region to `MASKS` in the script, not to one capture.
Each run writes `tmp/parity/<run>/<theme>/<number>-<state>.<omp|t3>.png`, a `side-by-side` and `diff` image when both apps ran, and `report.md`, which names the checkout, branch, commit, tree, and page the server serves; `<run>` defaults to the local commit and the time.
Chromium is the `playwright-core` build that `~/Library/Caches/ms-playwright` holds; when it is missing, `bunx playwright-core install chromium-headless-shell` fetches it.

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

```ts
const target = (await (await fetch(`http://127.0.0.1:${pagePort}/json`)).json()).find((t) => t.type === "page");
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve) => ws.addEventListener("open", resolve, { once: true }));
const replies = new Map<number, (reply: any) => void>();
ws.addEventListener("message", (event) => {
	const reply = JSON.parse(String(event.data));
	replies.get(reply.id)?.(reply);
	replies.delete(reply.id);
});
let nextId = 0;
const send = (method: string, params = {}) =>
	new Promise<any>((resolve) => {
		const id = ++nextId;
		replies.set(id, resolve);
		ws.send(JSON.stringify({ id, method, params }));
	});
async function ev(expression: string) {
	const { result, error } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
	if (error) throw new Error(error.message);
	const thrown = result.exceptionDetails;
	if (thrown) throw new Error(thrown.exception?.description ?? thrown.text);
	return result.result.value;
}
```

The page's content security policy limits `fetch` to its own origin, so `fetch` of a `blob:` image URL fails.
Read such an image by drawing it on a canvas and calling `toDataURL()`.

The page's `window.close()` destroys the window and quits the app, unlike Cmd+Shift+W.
