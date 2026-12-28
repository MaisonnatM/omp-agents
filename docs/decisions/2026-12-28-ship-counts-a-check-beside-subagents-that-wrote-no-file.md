---
status: accepted
date: 2026-12-28
decision-makers: Maxence Maisonnat
governs:
  - templates/omp/agent/extensions/ship/checks.ts
  - templates/omp/agent/extensions/ship/proof.ts
  - templates/omp/agent/extensions/ship/runs.ts
  - templates/omp/agent/extensions/ship/test-first.ts
  - templates/omp/ship-verify.test.ts
  - templates/omp/ship-call-order.test.ts
supersedes: 2026-11-23-ship-refuses-unverified-stages-and-a-bug-fix-without-its-test-first
coexists:
  - 2026-11-23-ship-stages-hand-typed-outputs-forward-and-check-before-creating
  - 2026-12-07-ship-starts-itself-plans-through-a-grill-and-an-arena-and-runs-both-reviews-at-once
  - 2026-12-18-ship-and-land-refuse-a-fix-that-changes-its-test-or-its-checks
---

# /ship counts a check run beside subagents that wrote no file

In the context of `/ship`'s two refusals, facing checks that had to run a second time only because reviews ran beside them, we chose to count a check run beside a `task` call when no file of its checkout was written from its start to the stage, over treating every `task` call as an edit, to run checks and reviews at the same time, accepting that ship reads the checkout's files once more around such a check.
The two refusals stay: `draft_pr` and `ready_gate` need a test, typecheck, or lint bash call that passed in the session on the files as they are now; with a contract's `test_first`, `draft_pr` needs a branch commit changing only that test before the first commit changing code.

## Context

Agents used to report a change verified without running anything since their last edit, and wrote a bug fix's test after the fix.
The replaced record counted any `task` call, even a read-only one, as a possible edit, so the checks ran again after every review.

## Options considered

- Trust the agents known to only review: a name does not show what an agent wrote.
- Compare only the files' content at the check's start and end: a file changed and put back in between goes unseen.
- Compare the content and when each file was last written: chosen.

## Consequences

- A check beside a `task` during which a file was written never counts, even when the content is back.
- A file created then deleted at the checkout's root in that time goes unseen, since checks write their own caches there.
- A check beside an edit, another bash command, or an eval still keeps no proof.
- A subagent's own test run still does not count, so the parent session runs the checks once after integrating.
- A check run with `async`, or one whose failure a pipe hides, does not prove a pass.
- `test_first` is the only bug signal; a bug fix planned with `test_first: null` passes.

## Confirmation

`templates/omp/ship-verify.test.ts` tests both refusals, `templates/omp/ship-call-order.test.ts` a check beside subagents, and `scripts/gate-eval/cases.json` holds the calls that started this.

## Revisit when

Agents start wrapping commands to look like checks, or the refusal blocks repositories whose checks it does not recognize.
