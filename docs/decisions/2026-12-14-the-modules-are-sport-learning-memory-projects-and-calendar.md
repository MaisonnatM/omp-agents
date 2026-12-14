---
status: accepted
date: 2026-12-14
decision-makers: Maxence Maisonnat
governs:
  - src/modules.ts
  - web/modules.ts
  - web/components/calendar/**
supersedes:
  - 2026-12-14-the-modules-are-sport-learning-memory-and-projects
coexists:
  - 2026-12-07-one-space-and-sessions-load-sport-while-its-module-is-on
  - 2026-11-16-a-module-turns-off-in-settings-modules
  - 2026-12-07-sessions-waiting-on-ci-or-a-scheduled-send-share-one-waiting-section
---

# The modules are Sport, Learning, Memory, Projects, and Calendar, in a build-time list

In the context of the unattended work, whose routine runs, coming routine slots, and scheduled sends each show only on their own page or row, facing a request to see them together on a calendar, we chose to add Calendar as a fifth entry of `SERVER_MODULES` and `WEB_MODULES` that stores nothing and derives its week on the page from the routines and scheduled sends the core already sends, over a server route that projects calendar events and over a calendar file of its own.
The core stays the one owner of routines and scheduled sends, and the calendar can never disagree with the Routines tab or the Scheduled group, accepting that `CoreData` grows by those two lists and that the page recomputes a week each minute.

- The superseded record's reasons for one build-time list still hold.
- Its server half has only its id, so Settings › Modules turns it off on every machine like the others.
- A week shows each routine's kept runs, its coming slots from now on, folded into one item past three a day, and each scheduled send; sessions waiting on CI have no time, so they show in a strip above the week.
- Sport workouts, Learning exercises, and project steps stay on their own pages: none of them runs unattended at a set time.

## Confirmation

`web/components/calendar/week.test.ts` checks the days, slots, folding, and sends; `web/sidebar-tabs.test.ts` checks the tab order.
