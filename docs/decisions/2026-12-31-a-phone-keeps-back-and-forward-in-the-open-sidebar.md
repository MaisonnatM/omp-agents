---
status: accepted
date: 2026-12-31
decision-makers: Maxence
governs:
  - web/components/header-controls.tsx
coexists:
  - 2026-11-27-the-main-content-has-no-tabs
---

# A phone keeps Back and Forward in the open sidebar

In the context of the dashboard on a phone, facing two bars stacked over every page, we chose to drop the window's top row there and keep Back and Forward in the open sidebar only, over keeping them in a bar at the top of the page, to give the page the whole screen under one bar, accepting that going back takes one more tap when the sidebar is closed.

## Context

2026-11-27-the-main-content-has-no-tabs keeps a top row that shows Back and Forward while the sidebar does not hold them.
That row stays on a computer and on a phone held sideways.
On a phone held upright, it took height above the page's own header.
The rest of that record stands: the main content has no tabs, and one page shows at a time.

## Options considered

- Back and Forward in the phone's top bar: one tap away on every page, but they take room from the title or need a second bar.
- Back and Forward in the open sidebar: the title keeps the bar, but a closed sidebar hides them.

## Consequences

- `WindowHeader` in `web/components/header-controls.tsx` does not show on a narrow touch screen, the `handheld` variant of `web/globals.css`.
- `HistoryButtons` in `web/components/header-controls.tsx` shows in the open Sessions sidebar.
- Someone on a phone opens the sidebar first, then taps Back or Forward.

## Confirmation

`web/components/sidebar-panel.test.tsx` passes, which covers the sidebar a phone opens; a screenshot of a page at 390 by 844 with touch shows one bar with no Back or Forward, and the open sidebar shows both.

## Revisit when

People on a phone go back often enough that the extra tap slows them down.
