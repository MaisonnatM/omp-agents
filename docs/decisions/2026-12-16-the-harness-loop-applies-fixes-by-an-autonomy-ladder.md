---
status: accepted
date: 2026-12-16
decision-makers: Maxence Maisonnat
governs:
  - scripts/harness-ladder.ts
  - src/server/built-in-routines.ts
  - src/server/session-routines.ts
  - templates/omp/agent/extensions/bash-guard/rules.ts
coexists:
  - 2026-11-23-the-harness-review-replays-its-failures-and-upgrades-unedited-prompts
---

# The harness loop applies fixes by an autonomy ladder

In the context of the harness retro, which proposed fixes every Friday and applied none until Maxence picked them, facing a user who was the bottleneck of every harness fix, we chose a daily loop that applies a fix itself when an autonomy ladder computed from evidence lets the fix's change class, over pricing each change by how easily it is undone and over a track record alone, and over keeping every routine propose-only.
Fixes land without him for the classes that have earned it and he steps in only where a person must, accepting that a bad fix can reach `main` before anyone reads it, caught by reverts, a freeze, and the revert rate.

## Context

The weekly blameless retro (`harness-retro-weekly`) found failures, assigned each to a layer, and proposed fixes with regression cases, but every fix waited on Maxence's reply, so most never landed.
An agent that grades its own work would promote itself, so its permissions must come from facts it cannot write.
Some acts can never be undone by a revert: posting as Maxence, spending money, and anything another person reads.
Two other walls also made him approve by hand: a force-push to `main` and a delete under the harness's own folders, each of which bash-guard asked him about.

## Options considered

- Price each change by how easily it is undone, and apply every cheap one: it needs no history, but it trusts a class that keeps breaking as much as one that never does, and nothing stops a run of bad memories.
- A track record alone, with every class starting at "ask first": it is safe, but it starts where the retro was, with Maxence approving every fix for weeks before anything moves.
- Keep every routine propose-only, as the retro was: no fix lands unseen, and he stays in the loop for every fix.
- A ladder that starts each class at a rung set by its undo price and moves it by its record: chosen.

## Decision

- The change classes are memory, prompt, lint, gate-tighten, gate-loosen, and code. Rung 0 proposes and waits, rung 1 applies and lists the fix in the run's reply, which is its Inbox notice, and rung 2 applies and lists it only in the Friday digest; the ceiling is 2.
- The starting rungs are memory 1, prompt 1, lint 1, gate-tighten 1, gate-loosen 0, and code 0.
- The loop also proposes product changes to the dashboard, from its activity events and Maxence's sessions, in six classes: feature, qol, removal, copy, polish, and perf. All start at rung 0; feature and removal stay there, and qol, copy, polish, and perf climb to rung 1 at most. It replaces the read-only Feature ideas routine.
- An apply is a commit on `main` with a `Harness-Change: <class>` trailer and the loop session's `Omp-Session` trailer, or a memory commit on `refs/omp/memory` from a loop session. It is clean once 7 days pass with no revert or correction. Five clean applies in a row move a class up a rung; a revert, or a message saying "undo" or "wrong" within 7 days of an apply, moves its class down one, and each resets the streak.
- Two reverts or corrections within any 7 days freeze the ladder, every class at rung 0, until Maxence writes "unfreeze" in a loop session.
- `scripts/harness-ladder.ts` computes every rung from git and the sessions each run; no agent writes a rung or a streak.
- A gate-loosen fix applies only when `scripts/gate-eval/run.test.ts` passes with no floor lowered and a `task` subagent on another model family signs off on its diff and cases; otherwise it is a proposal.
- A routine run session may create routines that expire within 14 days, at most 3 live ones per Workspace, and may change or delete only routines that expire.
- bash-guard no longer asks before a force-push to `main` that first pushes the remote tip to a `refs/backup/` ref and uses `--force-with-lease`, and refuses one without that backup; it refuses `rm` under `~/.omp` (except `~/.omp/wt/`) and `~/.config/omp-agents` with the recipe `trash <path>`. An undoable act replaces the explicit approval.
- What stays with Maxence at every rung: posting or sending as him, spending money or changing a subscription, and anything a person other than him reads; drafts are fine.

## Consequences

Success is fewer interventions by Maxence per week, his prompts across all sessions, which the Friday digest compares with the week before, guarded by the 7-day revert rate: fewer interventions bought with more reverts is a failure.
A bad fix can land and stay up to the next run; the trailer, the backup ref, and the Trash keep each one undoable.
Every loop commit must carry its trailer, or the ladder never counts it and its class never climbs.

## Confirmation

`scripts/harness-ladder.test.ts` checks the rungs, streaks, demotions, and freeze computed from commits and messages; `src/server/session-routines.test.ts` checks the walls on routines a routine run makes; `src/server/built-in-routines.test.ts` checks the Daily harness loop and its prompt; `templates/omp/bash-guard.test.ts` checks the force-push backup and the `trash` recipe.

## Revisit when

Confidence is moderate: the thresholds of 5 clean applies, 7 days, and 2 reverts are first guesses.
Revisit when the revert rate rises while interventions fall, when a class sits frozen or at rung 0 for a month, or when a fix that only a person should see reaches someone else.
