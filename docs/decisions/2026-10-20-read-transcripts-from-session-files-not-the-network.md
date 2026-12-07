---
status: accepted
date: 2026-10-20
decision-makers: Maxence Maisonnat
governs:
  - src/server/session-files.ts
  - src/session-formats.ts
  - src/foreign/claude-code.ts
  - src/foreign/codex.ts
---

# Read transcripts from session files, not the network

Every transcript comes from the session files on this machine, through one file watcher per session format.
The files exist for live and past sessions alike, for omp, Claude Code, and Codex, and never depend on a relay.
See Transcripts.
