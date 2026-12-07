---
status: accepted
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - desktop/*.ts
supersedes:
  - 2026-10-20-the-desktop-shell-never-imports-the-server
---

# The desktop shell imports only server modules Node can run

In the context of the Electron main process, which runs on Node and starts the server as a Bun child process, facing contracts the shell and the server must agree on, the listening address and line, and the access token, we chose to import the server modules that hold them, `src/server/address.ts`, `src/server/auth.ts`, and `src/server/update-journal.ts`, over a copy of each contract in `desktop/` and over never importing from `src/server/`.
Both sides read one contract, so a change to the port or the token cannot leave the shell behind, accepting that those modules must stay free of `Bun.*` calls and of omp's TypeScript modules, which Node cannot load.

- The server still runs as a Bun child process; the shell never loads its entry point or any module that reaches omp.
- No lint rule checks it: a `Bun.*` call added to one of those modules breaks the shell when it starts.

## Revisit when

A module the shell imports needs Bun: move the part the shell reads into `src/shared/`, which the `shared-seam` lint rule already keeps free of server code.
