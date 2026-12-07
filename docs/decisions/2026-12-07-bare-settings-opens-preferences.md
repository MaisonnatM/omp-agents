---
status: accepted
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - web/routing.ts
  - web/use-sidebar-tab.ts
supersedes:
  - 2026-10-28-settings-reopens-the-last-section-this-browser-remembers
---

# Bare `#settings` opens Preferences, and Settings reopens the last section this browser remembers

In the context of the Settings page, whose first section has been Preferences since Models and Preferences merged, facing a bare `#settings` and an unknown section that still opened Analytics, a usage report few visits want, we chose Preferences as the section they fall back to, over Analytics, while Settings keeps reopening the last section this window used.
A link or a key with no section lands on the settings people change most, accepting that Analytics takes one more click.

- `useSettingsRoute` in `web/use-sidebar-tab.ts` keeps the last open section in this window's localStorage under `omp-agents.settings-section`, as the superseded record chose, so two machines or a cleared localStorage still reopen on different sections.
- `settingsSection` in `web/routing.ts` decodes both the hash and the stored value, and falls back to `"preferences"` when neither names a section that exists.
- A hash naming a section still wins over the stored one.

## Confirmation

`web/routing.test.ts` checks that an unknown section and a stored section that no longer exists open Preferences.
