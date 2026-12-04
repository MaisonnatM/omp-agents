# Inbox

- The **Inbox** tab of the left sidebar opens the Inbox page, at `#inbox`, with a count of what waits on you.
- It lists the sessions that ask you something, those waiting for your next message, those whose last turn finished, read or not, and the pull requests where it is your move.
  A finished session stays until you mark it **Done** here or it starts working again, even when you already read it in its pane.
  Questions come first, then pull requests in the order of their move (**Review**, **Merge**, **Fix CI**, **Rebase**, **Reply**), then sessions waiting for you, then finished turns; the newest comes first within each.
- A pull request whose session asks about it shows once, on that session's row, with its number.
- **All**, **Sessions**, and **Pull requests** above the list filter it, each with its count.
- Each row shows an icon for a session or a pull request and the item's title; below them, its status as a colored badge, its Workspace or repository, why it waits, and its age at the end.
  Each status has its own color, and **Asks you** and **Fix CI**, the most urgent, are the strongest; a dot marks an item you have not opened yet, or for a finished turn, one you have not read anywhere.
- Click an item to open it beside the list: a session's conversation, with its question and composer, or a pull request's details, with its actions such as **Merge**.
  **Open** in the bar above it goes to the session or the pull request's own page.
  For a pull request, the bar also shows its row's actions, such as the quick action for its move, **Approve**, and **Merge**, and a **Quick actions** menu with every quick action that applies, such as **Fix CI**, **Resolve conflicts**, or **Review**.
- **Done** takes the item out of the list until it waits on something new, such as another question; for a finished turn it also marks the session read, everywhere.
  **Snooze** hides the item for an hour.
  Either opens the next item, and both stay in this browser.
- J and K open the next and the previous item, E marks the open one done, and S snoozes it.
- With nothing left, the page says **Nothing needs you**.
