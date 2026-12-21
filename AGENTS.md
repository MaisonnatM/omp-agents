# Agent guide

- Before you finish, run `bun run test:agent` with the test files of what you changed, `bun run typecheck`, and `bun run lint`; `land` runs the whole suite, which takes minutes, and refuses a `web/` change until you screenshot it with `bun scripts/smoke-server.ts --port <port>` and `bun scripts/browse.ts <url>`.
- Landing on `main` needs new `CHANGELOG.md` lines, written as `CODING_STANDARDS.md` says, whatever the global "no changelog by default" rule says.
- Name things with the words in `GLOSSARY.md`.
- This repository lands on `main` with `land` and opens no pull requests: never call `ship_stage` here; if a run started one, call `ship_stage({stop: true})`, then `land`.
