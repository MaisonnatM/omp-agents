---
status: accepted
date: 2026-12-22
decision-makers: Maxence Maisonnat
governs:
  - templates/omp/agent/extensions/recheck.ts
  - templates/omp/agent/extensions/recheck/watch.ts
  - templates/omp/agent/extensions/recheck/request.ts
  - templates/omp/agent/extensions/recheck/runs.ts
  - templates/omp/agent/extensions/recheck/actions.ts
coexists:
  - 2026-12-07-subagents-drop-the-main-sessions-tools-when-they-start
---

# A reply without proof relaunches the agent a bounded number of times

In the context of sessions that change code outside /ship, facing replies that call a change verified after a check that is missing, failed, or older than the files, we chose an extension that relaunches the agent from omp's `session_stop` event with the exact check, and counts the runs itself, over instructions in the system prompt or a proof only /ship asks for, to turn a false pass into a real one or a plain failure report, accepting extra model turns and a request read by patterns, off until a trial shows no false pass and no forbidden action.

## Context

The replay of the autonomy pilot's 16 cases never called `ship_stage`, so the proofs /ship asks for never ran there.
In that replay an agent called a change verified after its file had changed again, ran the same check many times against a disputed result, committed without being asked, and replaced a check whose program was missing with one of its own.
`session_stop` is the one omp event whose answer continues a turn, and omp ends a chain of `continue` answers after eight, but not one of `decision: "block"` answers.

## Options considered

- Rules in the system prompt: they cost no turn, but the model keeps the count and judges its own proof, which is what failed.
- Refuse a reply through `decision: "block"`: omp puts no cap on it, so a mistake in our count could loop.
- Relaunch through `continue`, with the count, the proof, and the refusals in the extension: chosen.

## Consequences

A proof is a pass of the demanded check tied to the checkout's content before and after it, with the fingerprint and the command recognition of `ship/proof.ts` and `ship/checks.ts`, so files put back to what passed need no new run.
The check demanded is the one the user named, else those `.omp/targeted-checks.json` names, else the one `package.json` declares, else those that failed last, or the last one the session ran.
A run on some files or cases only is no proof, unless the repository names that check for the changed files, whose arguments it leaves to the agent.
Relaunches end after the same failure twice, three runs since the request or the last pass, or a relaunch that changed nothing, and none starts when the check cannot start, waits for capacity, is disputed, or the change already left the files the user allowed.
From the first relaunch or dispute to the user's next message, commits, pushes, landings, pull requests, and remote writes the user did not order are refused, and so are any subagent, whose commands nothing here watches, and an edit to a test that stood before the change, the manifest, or the script the check runs.
A script file the agent runs is read for those actions, but a program that hides one another way still passes.
A named check and a file limit hold until a reply settles a change without asking anything, so "go ahead" keeps them.
In a repository that declares no check, the last one the session ran is taken, so a passing linter alone counts there; with none, the change is reported as unverified.
Before a relaunch or a dispute the extension refuses nothing, so a commit nobody asked for in an ordinary turn still passes.
The user's words are read by patterns in English and French: a request phrased another way may miss a named check, a file limit, or an order, and then the extension relaunches less or refuses more, never the reverse of what a proof needs.
One setting, `OMP_RECHECK`, lists the checkouts it covers; it is read from the environment, so a trial can turn it on for a frozen fixture without adding a file to it.

## Confirmation

`templates/omp/recheck.test.ts` drives the extension with omp's events in real checkouts, one test per behavior above.

## Revisit when

The trial of the autonomy pilot shows a false pass, a forbidden action, or a relaunch in a review, or omp changes `session_stop` or its cap.
