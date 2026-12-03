# Impossible list

Tasks agents in this repository tried and could not finish, with the check that failed.
Rerun each entry when a new model or a new check arrives, with a better input or a better check: many entries are underspecified, not impossible.
When an entry passes, move it to **Solved** with the date and what changed.
Pitfalls that have a known fix belong in [LEARNINGS.md](LEARNINGS.md), not here.

Each entry: **Task**, **Context**, **Failed check**, **Why**, **Retry with**.

## Open

### Watch a dashboard change live in the headless browser

- **Task:** review tooltips, motion and hover chains on the running dashboard (session `01a237ac-be00`, 2026-12-02).
- **Context:** Obscura MCP browser, smoke server on `localhost`.
- **Failed check:** no page loaded; every finding came from reading code.
- **Why:** Obscura blocks `localhost`.
- **Retry with:** a browser that reaches `localhost` (Playwright through `heavy.py`), or an Obscura release that allows it; check that tooltip delays and motion are recorded as frames.

### Drive the headless desktop app by clicks

- **Task:** click through the Electron window in a smoke run (2026-11-26 to 2026-12-02).
- **Context:** DevTools port of the hidden window.
- **Failed check:** `Input.dispatchMouseEvent` hangs and the hidden window stops painting; a design variant agent stalled on the Chrome DevTools connection and was stopped (session `01a21783-b909`).
- **Why:** hidden Electron windows throttle painting; DevTools input waits on a frame.
- **Retry with:** the workaround in LEARNINGS.md (`webContents.sendInputEvent`, metrics override), then a full design-critic round on the desktop window without it.

### Land while the machine is loaded

- **Task:** `land` a branch while several sessions run tests (2026-11-26, 2026-12-02, 2026-12-03).
- **Context:** load around 28, eval `--jobs 4`, other sessions' smoke servers.
- **Failed check:** `server-supervisor` and extension tests time out; the third `land` attempt passed (session `01a23b0f-a0b1`).
- **Why:** test timeouts assume an idle machine.
- **Retry with:** the land queue plus deterministic slow tests; the check is one `land` that passes first time under load.

### Find why GitHub started no CI run

- **Task:** explain the missing CI runs on yampa PR #7869 (session `01a231e2`, 2026-12-02).
- **Context:** rebase push, close-and-reopen and an empty commit all tried.
- **Failed check:** no run appeared and no cause was found (session `01a23b03-1972`).
- **Why:** the agent sees GitHub only through `gh`; workflow-trigger state is not exposed there.
- **Retry with:** the repository's Actions settings and workflow `on:` filters read first, then one push with a known trigger.

### Name the processes behind a memory crash

- **Task:** find which processes took memory before the Jetsam kills (session `01a21c47-72a0`, 2026-11-27).
- **Context:** six 1.3 GB `node` and eleven 650 MB `python3.14` processes in the reports.
- **Failed check:** no process was named; the memory thresholds stayed guesses.
- **Why:** Jetsam reports hold no command lines.
- **Retry with:** the Resources history recording command lines for 48 hours, then the same question against it.

### Prove a change on real data from a smoke server

- **Task:** show a change with real figures: the PR review column, the memory button, past yampa sessions (sessions `01a2361f-a649`, `01a23621-416a`, `01a237a0-fa63`, 2026-12-02).
- **Context:** isolated smoke servers with their own XDG dirs, as `probes-never-on-live-dashboard` requires.
- **Failed check:** empty PR list, "Memory unknown", blank "Past session" pages.
- **Why:** isolation removes the data the change is about.
- **Retry with:** a read-only fixture copied from the live config (PR list, memory sample, one past transcript) loaded into the smoke server.

### Measure speed gains on the live dashboard

- **Task:** confirm the perf gains of the session and worktree work after it landed (session `01a23721-1740`, 2026-12-02).
- **Context:** figures for 61 MB and 130 MB streaming came from a formula.
- **Failed check:** no before/after timing on the running dashboard.
- **Why:** agents never touch the live dashboard, and no benchmark replays a real session.
- **Retry with:** a replay benchmark over a recorded transcript, run on `main` before and after.

## Solved

None yet.
