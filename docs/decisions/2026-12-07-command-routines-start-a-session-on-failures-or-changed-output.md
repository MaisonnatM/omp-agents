---
status: accepted
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - src/routines.ts
  - src/server/routine-runner.ts
supersedes:
  - 2026-11-04-command-routines-can-post-only-failures
---

# Command routines start a session only on failures, or also on changed output

In the context of command routines, which now end in a new session in their Workspace rather than a Bot's turn, facing checks whose output matters only when it differs from the last run's, we chose a second opt-in value, `post: "changes"`, beside `post: "failures"`, over a separate change-detection routine kind and over leaving such checks to start a session every run.
A cheap command gates the model's turn, accepting that a run whose output did not change leaves no session to read.

- `COMMAND_POSTS` in `src/routines.ts` is `["failures", "changes"]`; any other value is refused.
- `failures` starts a session only when the command did not exit 0; `changes` also starts one when it exited 0 with output other than the last run's; no `post` starts one every run.
- A stop at the time limit or from the dashboard, and a failure to start, still start a session, as before.

## Confirmation

`src/routines.test.ts` checks that both values round-trip and another value is refused; `src/server/routine-runner.test.ts` checks when each starts a session.
