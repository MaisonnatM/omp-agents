---
status: accepted
date: 2026-12-07
decision-makers: Maxence Maisonnat
governs:
  - web/components/page-list.tsx
  - web/page-list.ts
supersedes:
  - 2026-11-13-a-pages-own-list-sits-in-a-column-at-the-pages-left
---

# The list column holds Settings' sections and the module pages' lists

In the context of a page's own list, facing a record that named Bots, Todo, Calendar, Email, and Tickets, which are gone, and Pull requests, which draws no column, we chose to keep the column at the page's left for the pages that still have their own list, Settings' sections and a module page's list, over nesting those lists under their sidebar rows again.
The list gets the page's full height and the sidebar keeps the same rows on every page, accepting a column that a short list leaves mostly empty.

- `PageList` in `web/components/page-list.tsx` draws Settings' sections or a module page's navigation; a module that lists itself (`listsItself`) and the pages in `NO_LIST` in `web/page-list.ts`, such as Notifications, Pull requests, and Routines, draw no column.
- The column is 256 pixels until you drag its edge, from 192 to 400, one width for every page.
- While the sidebar floats, or the window leaves the page less than 480 pixels beside the narrowest column, 768 for a module that splits its list from its open item, the list nests under its row as before.

## Confirmation

`web/page-list.test.ts` checks which pages get the column and when the list nests under its row.
