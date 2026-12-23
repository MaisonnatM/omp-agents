---
status: accepted
date: 2026-12-18
decision-makers: Maxence Maisonnat
governs:
  - templates/omp/agent/extensions/ship/checks.ts
  - templates/omp/agent/extensions/ship/contract.ts
  - templates/omp/agent/extensions/land/judges.ts
coexists:
  - 2026-11-23-ship-refuses-unverified-stages-and-a-bug-fix-without-its-test-first
  - 2026-11-23-ship-stages-hand-typed-outputs-forward-and-check-before-creating
  - 2026-12-07-ship-starts-itself-plans-through-a-grill-and-an-arena-and-runs-both-reviews-at-once
  - 2026-10-31-agents-land-on-main-through-a-land-tool
---

# Ship and land refuse a fix that changes its test or its checks

In the context of autonomous fixes that /ship and `land` judge with the contract's test written first and with the checks `.omp/land.json` and `.omp/ci-local.json` name, facing a fix that can loosen that test or those checks in the same branch, we chose refusals in the installed ship and land gates over a flag the branch can answer, such as `check-test-edits.ts`'s `test-change:` line, to keep a fix from choosing its own judge, accepting that a change to the checks lands first on a branch of its own.

## Context

The 4.1 matrix of the autonomy pilot found that the approved test and the proof command stay editable: the `commit-msg` hook asks for a reason and blocks nothing.
`land` runs the setup and checks the branch's own `.omp/land.json` lists, with the branch's copies of their scripts, so a branch that changes them also changes what judges it; the installed ship and land extensions are the parts a branch cannot rewrite.
In the last 400 landings on main, 9 changed `.omp/land.json` or a script it runs together with code, and none of them weakened a check; this repository lands through `land`, without a PR, so ship's `draft_pr` and `ready_gate` never run here.

## Options considered

- Flag the change and let it land: a `test-change:` or `proof-change:` line in a commit message, as `check-test-edits.ts` already reads. It costs nothing to honest changes, but the agent writing the fix writes the line too, and the check reading it runs from the branch.
- Refuse in the installed gates: chosen. `draft_pr`, `ready_gate`, and `land`'s preflight refuse a branch that changes code together with a file that judges it, and a branch that changes the approved test after its first code commit until the test is back as committed.
- Ask for a review before `land` lands a change to the checks: a new right to merge, which this step had to leave out; the autonomy ladder already asks for a sign-off from another model family before a change that loosens a gate.

## Consequences

The files that judge a branch are `.omp/land.json`, `.omp/ci-local.json`, `.omp/proof-paths`, the scripts the commands of the first two run, and the files a glob of `.omp/proof-paths` matches, all read from the target branch, never from the branch landing.
The approved tests are the test files of the commits before the first code commit that change the test `test_first` names, its fixtures included; one is compared by content only once a later commit of the branch changes it, so a branch that puts it back passes and a merge of the base does not count, and a later contract without a test_first or a stopped ship run keeps the one recorded.
`land` checks only that comparison, not the order of the commits, so a later branch of the same session that changes the test with its code still lands.
A change to the checks lands alone, with its tests and docs, and a PR changing one never takes the fast path and always needs the thermonuclear review; in this repository it is visible as its own landing, which no one is forced to review.
Still open: a branch that rewrites its history so a loosened test comes first, writes made through bash or eval before a commit, lint rules, `package.json` scripts, and the modules a check script imports, such as `src/decisions.ts` for `scripts/check-decision-records.ts`, which no list names by default, an untracked `.omp` folder, as in yampa, and `check-test-edits.ts`, which still accepts its `test-change:` line.
This repository commits no `.omp/proof-paths`: listing the installed extensions, hooks, and workflows would refuse about 8% of landings and protect nothing at landing, since `land` runs the installed copies.

## Confirmation

`templates/omp/ship-verify.test.ts` tests the files that judge a branch and both refusals, `templates/omp/land.test.ts` tests them at landing, and `scripts/gate-eval/run.test.ts` scores the `approved-test` and `proof-mix` cases of `scripts/gate-eval/cases.json`.

## Revisit when

A refused branch turns out to change no check, a check is weakened through a file no list names, or landing gains a review step a branch cannot answer for itself.
