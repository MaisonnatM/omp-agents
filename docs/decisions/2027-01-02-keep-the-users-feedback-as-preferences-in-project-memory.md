---
status: accepted
date: 2027-01-02
decision-makers: Maxence Maisonnat
governs:
  - templates/omp/agent/extensions/project-memory/preferences.ts
---

# Keep the user's feedback as preferences in project memory

In the context of feedback on design, patterns, and ways of working, facing agents that lost it in a long session and asked for it again in the next one, we chose `pref-` project memories that return to the context after every compaction, over a rules file per repository and over a review at night alone, so feedback given once holds from the next step on.
We accept a few more lines in every session and subagent, and one more model step when an agent forgets to save.

## Context

The memory index reached a session once, at its first prompt, and a session never heard about the memories it saved itself.
One session compacted 83 times, and the user repeated a rule he had given it the day before.
Maxence asked that feedback be systematic in every project, so that he never says it again.

## Options considered

- **A rules file in each repository.** Loads whole, but it is committed, so teammates would get one person's taste.
- **A nightly review alone.** Costs nothing during work, but the same session keeps making the mistake until the next day.
- **Preferences in project memory.** Personal, shared by every worktree, and synced between the user's computers, with lines of at most 120 characters.

## Consequences

- Every session and subagent of a repository reads its preferences, and reads them again after a compaction.
- Word patterns in English and French spot feedback, so some is missed and some ordinary messages match; a match costs a short note, and the nightly memory dreaming looks for what was missed.
- Preferences count toward the limit on a repository's memories.

## Confirmation

`templates/omp/preferences.test.ts` replays real corrections through a save, a compaction, a new session, and a subagent.

## Revisit when

The list of preferences grows too long to read in every session, or omp keeps such rules across compactions itself.
