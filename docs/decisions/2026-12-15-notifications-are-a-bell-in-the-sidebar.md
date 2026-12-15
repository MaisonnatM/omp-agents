---
status: accepted
supersedes: 2026-11-13-notifications-are-a-sidebar-page
date: 2026-12-15
decision-makers: user
governs:
  - web/components/notices.tsx
  - web/components/sidebar-nav.tsx
  - web/components/app-sidebar.tsx
---

# Notifications are a bell in the sidebar

In the context of the sidebar reworked to look like ChatGPT's and Claude's, with only a few rows at its top and the other pages folded into **More**, we chose to replace the **Notifications** page and its row with a bell at the right of the sidebar's omp row, its unread count on it, whose popover, opened by hovering or clicking it or by G then N, holds the same list, tabs, filters, and search, over keeping a page in **More**, so notices are read without leaving the page on screen, accepting that the list is narrower than a page and that `#notifications` no longer opens anything and falls back to the home.

## Consequences

The `notifications` page kind, its route, and its view key are gone; the `notices.open` activity control records the bell.
Toasts still show new notices over any page.

## Confirmation

The bell shows the unread count, and hovering it or pressing G then N opens the popover with the notices.

## Revisit when

The user asks for a full page of notices again, or to move the bell.
