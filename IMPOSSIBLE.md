# Impossible list

Tasks agents in this repository tried and could not finish, with the check that failed.
Rerun each entry when a new model or a new check arrives, with a better input or a better check: many entries are underspecified, not impossible.
When an entry passes, move it to **Solved** with the date and what changed.
Pitfalls that have a known fix belong in [LEARNINGS.md](LEARNINGS.md), not here.

Each entry: **Task**, **Context**, **Failed check**, **Why**, **Retry with**.

## Open

### Name the processes behind a memory crash

- **Task:** find which processes took memory before the Jetsam kills (session `01a21c47-72a0`, 2026-11-27).
- **Context:** six 1.3 GB `node` and eleven 650 MB `python3.14` processes in the reports.
- **Failed check:** no process was named; the memory thresholds stayed guesses.
- **Why:** Jetsam reports hold no command lines, and the Resources history (`~/.config/omp-agents/resources/<day>.jsonl`) keeps only per-class byte totals and the largest Jetsam process name. The 2026-12-02 17:04 event's `node` and `python3.14` PIDs had exited before the rerun, and the unified log holds nothing for them.
- **Retry with:** the Resources history's `owners` and `processes` fields, which since 2026-12-03 record each minute's top memory owners and the 15 biggest processes with command lines (`docs/architecture/session-processes.md`); ask the same question against the next Jetsam event, reading the line kept before the one that holds it. `amfid` lines in `log show` give a venv path hint for `python3.14` for about a day.
- **Last rerun:** 2026-12-03, `anthropic/claude-fable-5-2`; named only `com.apple.Virtualization.Virtual` (4.1 GB, by PID).

## Solved

### Measure speed gains on the live dashboard

- **Task:** confirm the perf gains of the session and worktree work after it landed (session `01a23721-1740`, 2026-12-02).
- **Failed check:** no before/after timing on the running dashboard.
- **Solved:** 2026-12-03, `anthropic/claude-opus-5-5`.
- **What changed:** tool. `scripts/replay-bench.ts` grows a real 33.7 MB session into synthetic 61 MB and 130 MB ones, then times the load into the page's store, one streamed reply through the server's live path, and a list of 60 worktrees, on `bcde906f` and on `main` in both run orders.
  - The worktrees list got 7–10× faster (171–278 ms to 25–27 ms), so that gain holds.
  - Loading a 61 or 130 MB session is no faster (about 370 and 520 ms on both); the earlier difference was run order.
  - A streamed reply sends 15–19× fewer socket bytes (0.29–0.38 MB to 0.02 MB) but takes the same processor time, so the 61 MB and 130 MB speed figures are not confirmed.
  - Not measured: the keeper's relay and how the page draws rows.

### Watch a dashboard change live in the headless browser

- **Task:** review tooltips, motion and hover chains on the running dashboard (session `01a237ac-be00`, 2026-12-02).
- **Failed check:** no page loaded; every finding came from reading code.
- **Solved:** 2026-12-03, `anthropic/claude-fable-5-2`.
- **What changed:** tool and check. Headless playwright-core Chromium, signed in through `scripts/served.ts`, loaded a smoke server; an in-page `requestAnimationFrame` sampler timed the sidebar's "Command menu" tooltip (mounted 220 ms after `pointerenter`, fully visible at 382 ms, 4px slide) and frame screenshots showed it mid-fade. Obscura still refuses `127.0.0.1` unless its MCP mount sets `OBSCURA_ALLOW_PRIVATE_NETWORK=1` or `--allow-private-network`. Screenshots take 35–150 ms under load, so time motion with the page sampler and keep screenshots as visual proof.

### Drive the headless desktop app by clicks

- **Task:** click through the Electron window in a smoke run (2026-11-26 to 2026-12-02).
- **Failed check:** `Input.dispatchMouseEvent` hangs and the hidden window stops painting.
- **Solved:** 2026-12-03, `anthropic/claude-fable-5-2`.
- **What changed:** tool and input. Launched with `--no-sandbox --disable-gpu` and driven through a hand-rolled CDP websocket with per-command timeouts instead of the chrome-devtools MCP connection: `webContents.sendInputEvent` drove 5 of 5 navigations, and plain `Input.dispatchMouseEvent` answered in 1–94 ms in 6 of 6 clicks, at load 36, with every screenshot painted and no metrics-override nudge. Which difference mattered is unknown. The desktop service's readiness is `ready: {port}`; the server's access-token line does not reach its log.

### Land while the machine is loaded

- **Task:** `land` a branch while several sessions run tests (2026-11-26, 2026-12-02, 2026-12-03).
- **Failed check:** `server-supervisor` and extension tests time out.
- **Solved:** 2026-12-03, `anthropic/claude-fable-5-2`.
- **What changed:** code. With the deterministic slow tests of `adb0820d`, every `.omp/land.json` check passed first try at a 1-minute load of 48–66 (4272 pass, 0 fail, 86 s).

### Find why GitHub started no CI run

- **Task:** explain the missing CI runs on yampa PR #7869 (session `01a231e2`, 2026-12-02).
- **Failed check:** no run appeared and no cause was found.
- **Solved:** 2026-12-03, `anthropic/claude-fable-5-2`.
- **What changed:** check and input. GitHub's "Incident with Webhooks and Actions" (2026-12-02 16:26–20:51 UTC) delayed the runs by 7–14 minutes, then they appeared on their own; other apps' check suites on the same sha were created on time. The cause shows through `gh` after all: compare push times in `issues/<n>/events` with `created_at` in `actions/runs?branch=`, and read `https://www.githubstatus.com/api/v2/incidents.json` first. During an Actions incident, wait rather than push again: each push cancels the previous sha's runs through the per-PR concurrency group.

### Prove a change on real data from a smoke server

- **Task:** show a change with real figures: the PR review column, the memory button, past yampa sessions (2026-12-02).
- **Failed check:** empty PR list, "Memory unknown", blank "Past session" pages.
- **Solved:** 2026-12-03, `anthropic/claude-fable-5-2`.
- **What changed:** input and launch.
  - Isolation was not the cause: sessions come from `~/.omp/agent/sessions` and memory from the OS.
  - A named bash service is sandboxed out of `~/code/yampa` and inherits `GH_CONFIG_DIR` and `GIT_CONFIG_*` from omp's eval fixtures, and `XDG_CONFIG_HOME` also moves gh's config.
  - The pass ran the server as an `async` bash job with `GH_CONFIG_DIR` and `GIT_CONFIG_COUNT` unset, with copies of `workspaces.json`, `preferences.json`, `source-control.json` and `gh/{config.yml,hosts.yml}` in the isolated config.
  - `scripts/smoke-proof.ts` then showed real rows on `#pull-requests`, real figures on `#settings/resources`, and transcript text on a past yampa session.
  - The header memory button shows only under memory pressure, so prove memory on `#settings/resources`.
