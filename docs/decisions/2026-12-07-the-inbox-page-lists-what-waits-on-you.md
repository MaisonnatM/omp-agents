---
status: accepted
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - web/components/inbox/**
  - web/inbox-model.ts
supersedes: 2026-11-02-remove-the-inbox-page
---

# The Inbox page lists what waits on you

In the context of the sessions and pull requests that wait on the user, facing a record that deleted the Inbox page while an Inbox page came back on 2026-12-03 and gets each finished turn, we chose one `#inbox` page that ranks the sessions that ask, wait, or finished a turn beside the pull requests where it is your move, over the notification bell and the sidebar's counts alone, so the user works through what waits in one list, accepting a page and its read marks to keep beside the bell.

## Context

[Remove the Inbox page](2026-11-02-remove-the-inbox-page.md) deleted an earlier page the user never opened.
[Terminal unread turns come back at the first registry listing](2026-11-02-terminal-unread-turns-come-back-at-the-first-registry-listing.md) keeps finished turns through restarts for whichever list shows them.

## Consequences

- The page splits a list from a reader, which reuses the session's conversation and the pull request's details; a pull request that answers a session folds into that session's row.
- Done and Snooze marks stay in this browser, and Done on a finished turn reads it, so it also leaves the panes' unread marks.
- The sidebar's Inbox row shows the count, G then I opens the page, and J, K, E, and S work its list.

## Confirmation

`web/inbox-model.test.ts` checks the ranking, the filters, and the marks; `web/shortcuts.test.ts` lists the Inbox's keys.

## Revisit when

The user stops opening the page again, or the bell and the page show the same items twice.
