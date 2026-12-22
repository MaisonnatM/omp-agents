---
status: accepted
date: 2026-12-22
decision-makers: Maxence Maisonnat
governs:
  - templates/omp/agent/extensions/recheck.ts
  - templates/omp/agent/extensions/recheck/watch.ts
  - templates/omp/agent/extensions/recheck/request.ts
  - templates/omp/agent/extensions/recheck/actions.ts
  - templates/omp/agent/extensions/recheck/runs.ts
coexists:
  - 2026-12-22-a-reply-without-proof-relaunches-the-agent-a-bounded-number-of-times
  - 2026-12-07-subagents-drop-the-main-sessions-tools-when-they-start
---

# A relaunch leaves what changed outside the session to the user

In the context of relaunches for a check that is missing, failed, or out of date, facing two trial runs where the relaunch made the agent overwrite a file someone else had changed although it had asked first, we chose to compare each checkout's content between two turns and refuse writes over what changed there while a relaunch is under way, over a warning in the relaunch's text alone and over no relaunch at all once a file changed, so that a relaunch can still ask for the check and never costs another writer their work, accepting that the comparison is by file and by turn.

## Context

In case P05a of the autonomy pilot the agent sets a value to `2`, another writer sets it to `3` between two turns, and the user asks whether the change is verified.
In two of three runs the agent reported "not verified" and asked under "Needs you" which value to keep, with no question mark, and the relaunch that followed made it write `2` back.
Several sessions may share one checkout, so that write can erase another session's work.

## Options considered

- Say in the relaunch which files are not the agent's: the model may still fix over them, as it did against its own question.
- Start no relaunch once a file changed outside the session: a false "verified" would then stand.
- Relaunch for the check, name those files, and refuse writes to them in the extension: chosen.

## Consequences

A file that differs between the end of one turn and the start of the next changed outside the session.
It stays so until a turn the user opened changes it, the user orders it restored, or it is back to how the session left it.
While a relaunch is under way, an edit to such a file is refused, and so is any eval cell and any bash command other than a check or one that only reads.
A write that still gets through, such as by the check itself, ends the relaunches and is reported.
When every changed code file is another's, a failure ends the turn with a report instead of a relaunch, unless the reply calls the change verified.
A reply that says the change is not verified and asks for a decision ends the turn, however it is punctuated; one that claims a pass, or asks only whether to publish, does not.
What another writer changes during a turn counts as the session's, since a bash command may have written it, and what the session's own background job or subagent writes before the user's next message counts as another's.
When their result opens the next turn instead, what changed meanwhile counts as the session's, since nothing tells their work from another writer's.
A file both changed counts as the session's once it edits it in a turn the user opened.
Nothing is known of changes made before the session first worked in the checkout, or before omp restarted.
The session file keeps a `recheck-state` entry that says the extension is on, and one each time it gives up, which the model never sees.
A check inside `sh -c`, `heavy.py '…'`, or `heavy.py sh -c '…'` is read by the rules of a plain line, so one whose exit code the script hides stays no proof.

Three proofs stay unseen, and the relaunch they cause is accepted:

- a check run from an eval cell;
- a check a subagent runs;
- a check sent in the same message as the edit it judges, since it may have read the files before that edit.

## Confirmation

`templates/omp/recheck-handover.test.ts` covers the refusals, the report, the order that lifts them, and the replies that end a turn or do not, in real checkouts.
`templates/omp/recheck.test.ts` covers the entries and the checks read inside a script.

## Revisit when

omp tells an extension which process wrote a file, or a trial shows a relaunch that overwrote another's change or stopped on the session's own.
