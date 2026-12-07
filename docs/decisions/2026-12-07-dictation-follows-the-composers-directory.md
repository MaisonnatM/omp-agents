---
status: accepted
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - src/server/session-routes.ts
  - src/server/wire.ts
  - web/dictation.ts
supersedes: 2026-11-02-dictation-settings-follow-the-composers-directory
---

# Dictation follows the composer's directory

In the context of omp's `stt` settings, which a project's config or an environment variable can override, facing a record that still kept `GET /api/dictation/settings` after [a capture says dictation is off](2026-11-02-a-capture-says-dictation-is-off-instead-of-a-settings-read.md) dropped it, we chose to have the page send the composer's directory with each capture and with **Enable dictation**, over naming the session's live view, since a new-session draft has a directory but no session yet, accepting that the server must check a directory the page names before it reads settings there.

## Consequences

- `dictation-start` carries `cwd`, which `src/server/wire.ts` refuses when empty, and the capture answers `off` with that directory's settings when dictation is off there.
- `PUT /api/dictation/settings?cwd=` in `src/server/session-routes.ts` turns dictation on and answers the directory's settings after; no route reads them on their own.

## Revisit when

A composer appears that has no directory.
