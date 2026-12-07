---
status: accepted
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - scripts/evals/pull-candidates.ts
supersedes:
  - 2026-11-23-yampa-eval-tasks-are-linear-tickets-checked-by-their-pull-requests-tests
---

# yampa eval prompts add the pull request's scrubbed description, and runs are scored by fail-to-pass tests

In the context of evaluating the harness on yampa, facing tickets that say less than the change needed, so a correct change failed tests that pin what only the pull request said, we chose to append the merged pull request's description to the ticket's text under `## What the change did`, scrubbed of what gives the solution away, over the ticket alone.
We also score each run by the share of the pull request's fail-to-pass tests it passes, over a single pass or fail, so a run that gets most of the change right counts as more than nothing.
We accept that the prompt now says what the change did, which the superseded record turned down as a leak; only the scrub stands between the prompt and the approach.

- `changeSummary` in `scripts/evals/pull-candidates.ts` drops code blocks, diffs, images, checkboxes, and every line `leaks` flags: a hidden test's name, a hidden file's path, or the pull request's number.
- `--verify` keeps only the pytest node ids that fail at the base and pass at the merge commit, and the check runs only those.
- `run.ts` records `testsPassed` and `testsTotal` for each run, and its summary prints the mean share beside pass@k.
- The rest of the superseded record holds: merged pull requests that name one Linear ticket, the ticket text from a file the session fills, the set kept in `~/.cache/omp-evalset/`, and the check against the main checkout's Postgres.

## Confirmation

`scripts/evals/pull-candidates.test.ts` covers the selection filter, the scrub, the leak check, and the pass@k math.
