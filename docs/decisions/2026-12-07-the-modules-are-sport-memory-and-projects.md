---
status: superseded
superseded-by: 2026-12-14-the-modules-are-sport-learning-memory-and-projects
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - src/modules.ts
  - web/modules.ts
supersedes:
  - 2026-11-13-optional-pages-are-modules-in-a-build-time-list
---

# The modules are Sport, Memory, and Projects, in a build-time list

In the context of the optional pages, facing a record that still named Calendar, Email, and Tickets after they were deleted with Gmail, Google Calendar, Google accounts, and the Linear tickets page, while Memory and Projects joined as modules, we chose to keep one module definition per page, listed in `SERVER_MODULES` (`src/modules.ts`) and `WEB_MODULES` (`web/modules.ts`), with Sport, Memory, and Projects as its entries, over going back to hand wiring or to plugins loaded at runtime.
TypeScript still checks that every page is handled and the app ships as one bundle, accepting that adding a module still needs a rebuild.

- The superseded record's reasons against hand wiring and runtime plugins still hold.
- Sport, Memory, and Projects each have a server half with a store; the shared files read the lists rather than naming the pages.
- A module page may list itself (`listsItself`) or split its list from its open item (`split`), which the page's list column reads.

## Confirmation

`docs/architecture/modules.md` lists the contract; `src/sport-module.test.ts`, `web/components/sport/module.test.ts`, and `web/dashboard-state.test.ts` check the routes and state messages.
