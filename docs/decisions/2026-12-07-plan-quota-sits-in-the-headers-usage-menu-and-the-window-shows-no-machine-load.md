---
status: superseded
superseded-by: 2026-12-23-plan-quota-sits-at-the-sidebars-foot-and-the-page-takes-the-headers-row
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - web/components/usage-menu.tsx
  - web/components/header-controls.tsx
supersedes:
  - 2026-11-13-plan-quota-and-machine-load-move-to-the-sidebars-foot
  - 2026-11-02-put-storage-cleanup-in-settings
---

# Plan quota sits in the header's usage menu, and the window shows no machine load

In the context of the window's chrome, facing ring tiles at the sidebar's foot that took room from the roster and hid with the sidebar, we chose to show plan quota in one **UsageMenu** at the right end of the window header, and to remove the Mac's CPU, memory, and disk readings altogether, over keeping them at the sidebar's foot or moving them to the header beside the quota.
The roster gets the sidebar's full height and quota shows with the sidebar closed, accepting that the dashboard no longer tells the user when the Mac runs low.

- The sidebar's foot is gone; `UsageMenu` in `web/components/header-controls.tsx` opens the plan rows its list draws.
- The machine stats first moved to the header's right end, then were removed the same day.
- Storage cleanup stays the Settings › Storage section the superseded record chose, with its rules, kept reasons, and confirmation, but no disk card links to it: Settings' section list and its search, by words such as disk, space, or cleanup, reach it.
- The terminal panel still opens only from the details sidebar's **New terminal**, as the superseded record chose.

## Confirmation

`web/components/usage-menu.test.tsx` checks the plan rows the menu lists.
