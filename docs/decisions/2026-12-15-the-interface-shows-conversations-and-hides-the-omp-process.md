---
status: accepted
date: 2026-12-15
decision-makers: Maxence Maisonnat
governs:
  - src/shared/sessions.ts
  - src/server/session-reach.ts
  - web/components/roster.tsx
  - web/components/session-row.tsx
supersedes:
  - 2026-12-04-discard-idle-sessions
  - 2026-12-07-sessions-waiting-on-ci-or-a-scheduled-send-share-one-waiting-section
---

# The interface shows conversations and hides the omp process

In the context of a sidebar that lists live, idle, interrupted, discarded, and past sessions with Resume, Resume all, Move to past, and Archive session, facing a user who finds the session system too complicated, we chose one conversation identity keyed by its session id, whose composer always shows and whose first message wakes omp through `reach`, over adding a composer to past sessions while keeping two view kinds, to make the dashboard read like a chat app, accepting a migration of every view caller and a few seconds of waking on the first message to a sleeping conversation.

## Context

The server already resumes a session by id through `reach` in `src/server/session-reach.ts` for scheduled sends and the `resume_session` tool; only the interface asked the user to resume by hand.
A view was a live view keyed by an omp instance or a past view keyed by a session id, so a conversation changed identity when it woke.

## Options considered

- Composer on past sessions, two view kinds kept: cheap, but the pane remounts when the conversation wakes and every component keeps its live or past branch. Rejected.
- One conversation view keyed by session id. Chosen.

## Consequences

- The sidebar lists the conversations in one flat list sorted by last activity, the latest prompt or reply, whether omp runs them or not, so the one you just messaged goes to the top: no date headers, no Waiting section, no Past section, no Resume buttons, and no interrupted or discarded icons.
- Archive hides a conversation from the list and stops its omp; a private session's archive still deletes it.
- The discard after `discardIdleAfterMinutes` stays, but its row no longer shows a moon: discarded, interrupted, and past are server states only.

## Confirmation

`web/sessions.test.ts` checks that Recents is one flat list sorted by last activity, with a live conversation below a past one active since and those waiting on a scheduled check among the others, and that no row exposes the process state; the server tests check that a prompt to a sleeping session resumes it and delivers the text.

## Revisit when

Waking takes long enough that users notice it on most first messages, or omp can suspend a session without ending its process.
