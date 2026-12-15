---
status: superseded
superseded-by: 2026-12-15-the-interface-shows-conversations-and-hides-the-omp-process
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - web/components/roster.tsx
supersedes:
  - 2026-11-24-sessions-waiting-on-ci-get-a-group-in-their-workspace
---

# Sessions waiting on CI or a scheduled send share one Waiting section

In the context of the sessions sidebar, facing sessions that wait on CI or on a scheduled send scattered across every Workspace folder, so the user had to open each folder to see what was parked, we chose one top-level **Waiting** section, after the Workspaces and Routines and before Past, holding every such session from every Workspace, over a Waiting on CI group last in each Workspace folder.
The user sees everything parked in one place, accepting that a waiting session leaves its Workspace folder while it waits.

- The roster gathers every session `awaitsScheduled` holds into the section, and a row names its Workspace when the sidebar shows all of them.
- A session waiting on CI still shows one line per watched pull request under its row, and leaves the section by itself when its watched pull requests all pass or have no checks, as the superseded record chose.
- A session waiting on a scheduled send shows the send's clock instead of a dot.
- The keys that walk the sessions follow the sidebar's order, so they reach the section after the folders.
