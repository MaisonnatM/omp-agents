# Impossible list

Tasks agents in this repository tried and could not finish, with the check that failed.
Rerun each entry when a new model or a new check arrives, with a better input or a better check: many entries are underspecified, not impossible.
When an entry passes, delete it, and put what it taught in `LEARNINGS.md` or `docs/agent-smoke.md`.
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
