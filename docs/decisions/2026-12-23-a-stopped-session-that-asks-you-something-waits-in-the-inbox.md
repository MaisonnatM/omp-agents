---
status: accepted
date: 2026-12-23
decision-makers: Maxence Maisonnat
governs:
  - src/left-request.ts
  - web/inbox-model.ts
  - web/use-session-lists.ts
coexists:
  - 2026-12-07-the-inbox-page-lists-what-waits-on-you
---

# A stopped session that asks you something waits in the Inbox

In the context of sessions that ask the user for something in their reply, facing discards, idle stops, and interruptions that took them out of the Inbox while they still waited, we chose to keep such a session in the Inbox until Done, and there only, over listing every stopped session there or leaving it in its workspace's folder, so no request is lost when its omp stops, accepting that the request is read from the reply's own words.

## Context

An open question keeps a session from being discarded, but a request written in the reply, such as a "Needs you" line, does not.
On 2026-12-23, 6 of the 10 discarded sessions with a file ended on such a line.
[An idle session is discarded and stays in its workspace](2026-12-04-discard-idle-sessions.md) and [A session ends on its own only at the idle hours or a discard](2026-12-07-a-session-ends-on-its-own-only-at-the-idle-hours-or-a-discard.md) stay in force for when a session ends; a stopped session that asks nothing keeps its row in its workspace.

## Consequences

- A request is the unanswered question an interruption cut, else the reply's "Needs you" line, else a reply whose last line is a question.
- The sidebar leaves such a session to the Inbox, but its search and the command palette still find it.
- Done sends it to Past for every page. Done or Snooze on the running session holds once it stops, in this browser.
- A session's notification opens the Inbox on that session, or the session itself once nothing there waits.

## Confirmation

`src/server/session-files.test.ts` checks which stopped sessions hold a request, `web/inbox-model.test.ts` that one stays through the stop until Done, and `web/attention.test.ts` where a notification leads.

## Revisit when

Stopped sessions pile up in the Inbox, or replies ask in words this does not read.
