---
status: accepted
date: 2026-12-23
decision-makers: Maxence Maisonnat
governs:
  - web/components/sidebar-usage.tsx
  - web/components/memory-card.tsx
supersedes:
  - 2026-12-07-plan-quota-sits-in-the-headers-usage-menu-and-the-window-shows-no-machine-load
---

# Plan quota sits at the sidebar's foot, and the page takes the header's row

In the context of the window's chrome, facing Maxence's request to move the providers to the bottom of the sidebar and give the room back to the main container, we chose one line at the sidebar's foot, with each provider's logo and percent left, and a page that starts at the window's top while the sidebar is docked open, over keeping the quota in a header row that held nothing else.
We accept that the roster gives up that height, and that the quota hides with the sidebar.

- A provider with several accounts takes one figure, of the account omp routes to, and opens a row per account, so the foot does not grow with the accounts as the ring tiles once did.
- While the sidebar is closed or floats, the window header stays: the sidebar's toggle, Back and Forward, and the desktop window's buttons sit there.
- Notices show under the page's title at every window size, since the row whose middle they used is gone while the sidebar is open.
- The foot shows the computer's memory only while it runs low, and never its CPU or disk.
- Storage cleanup stays the Settings › Storage section, with its rules, kept reasons, and confirmation, and no disk card links to it, as the superseded record chose.
- The terminal panel still opens only from the details sidebar's **New terminal**, as the superseded record chose.

## Confirmation

`web/components/sidebar-usage.test.tsx` checks the figure each provider shows and the notes that stand in for them.
