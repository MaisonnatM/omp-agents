---
status: accepted
date: 2026-12-24
decision-makers: Maxence Maisonnat
governs:
  - web/components/session-overview.tsx
  - web/components/session-details.tsx
  - web/components/overview-section.tsx
supersedes: [2026-11-13-the-session-card-moves-to-an-overview-tab]
coexists: [2026-11-11-a-new-artifact-version-opens-the-artifacts-tab, 2026-11-11-the-todos-card-drops-the-todo-list-and-ship-steps, 2026-11-16-subagents-show-and-open-in-the-right-sidebar, 2026-11-19-the-linear-tab-opens-behind-the-tab-on-screen-when-a-session-links-an-issue]
---

# Each Overview section scrolls past a maximum height

In the context of the **Overview** tab, the first and default tab of the session details sidebar, facing long lists that push the sections under them out of sight, we chose to cap each section's body at one shared maximum height past which it scrolls on its own, over letting the tab scroll as a whole, so every section stays in reach, accepting a scroller inside the tab's own scroller.

## Context

The record of 2026-11-13 moved the Session card's sections into this tab, each under a filled header that folds, and let their lists grow without limit.
That tab, its place, and its folding headers stay as that record chose them; only the unlimited height changes, at Maxence's request.

## Consequences

A long list shows its first rows, and its cut edge fades to say there is more.
A short list looks as before.
An unfolded job's output scrolls inside the Jobs section, which itself scrolls, so that output is short enough for the whole job to fit in the section.

## Confirmation

A review of `web/components/overview-section.tsx`, the one place that sets the height, and a screenshot of a session with many changed files.

## Revisit when

People miss rows below the cut, or want one section to take the whole tab.
