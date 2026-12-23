# Agent guide

- Before you finish, run `bun run test:agent` with the test files of what you changed, `bun run typecheck`, and `bun run lint`; `land` runs the whole suite, which takes minutes, and refuses a `web/` change until you screenshot it with `bun scripts/smoke-server.ts --port <port>` and `bun scripts/browse.ts <url>`.
- Landing on `main` needs new `CHANGELOG.md` lines, written as `CODING_STANDARDS.md` says, whatever the global "no changelog by default" rule says.
- Name things with the words in `GLOSSARY.md`.
- When a commit changes or deletes a test `main` already has, put `test-change: <reason>` on its own line of the commit body, as in `d.commit("subject", ["- what changed", "", "test-change: <reason>"])`, never as a `- ` bullet: the `commit-msg` hook refuses the commit without it.
- This repository lands on `main` with `land` and opens no pull requests: never call `ship_stage` here; if a run started one, call `ship_stage({stop: true})`, then `land`.
