---
status: superseded
superseded-by: 2026-12-14-the-modules-are-sport-learning-memory-projects-and-calendar
date: 2026-12-14
decision-makers: Maxence Maisonnat
governs:
  - src/modules.ts
  - web/modules.ts
supersedes:
  - 2026-12-07-the-modules-are-sport-memory-and-projects
coexists:
  - 2026-12-07-one-space-and-sessions-load-sport-while-its-module-is-on
  - 2026-11-16-a-module-turns-off-in-settings-modules
---

# The modules are Sport, Learning, Memory, and Projects, in a build-time list

In the context of the optional pages, facing a new Learning page that keeps the user's tracks, each with a first try, a mistakes file, and weekly tests filled by agents, we chose to add Learning as a fourth entry of `SERVER_MODULES` (`src/modules.ts`) and `WEB_MODULES` (`web/modules.ts`), built like Sport with a store, an inbox for agent changes, and a `learning` tool, over folding it into Sport or keeping it in Memory notes.
Learning turns on and off on its own and its store is checked like Sport's, accepting a second set of reducer, parser, and extension files.

- The superseded record's reasons for one build-time list still hold.
- Learning lists its own tracks inside its page (`listsItself`), like Projects, so it needs no sidebar view.
- Agents may add and edit a track's content through the inbox but may not remove a track, a source, or a mistake; the first try is saved once and never overwritten.

## Confirmation

`src/modules.test.ts`, `src/learning.test.ts`, `src/omp/learning-extension.test.ts`, `web/components/learning/module.test.ts`, and `web/sidebar-tabs.test.ts` check the module list, the store's rules, the tool, the routes, and the tab order.
