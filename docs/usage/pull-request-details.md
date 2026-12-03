# Pull request details

- A pull request's header starts with its repository and a state-colored `#number` link to GitHub.
  Its **Check out** menu, primary action, and `⋯` menu sit at the right.
  Below them are the title, author, last update, copyable `gh pr checkout <number>` command, branches, file count, and lines added and removed.
  The file count and the lines count source files alone; their tooltip says how many tests, lockfiles, and generated files are left out.
  A pull request of more than 100 files counts every file.
  Hover the title for **Edit title**, or focus its pencil with the keyboard.
  Enter saves the title and Escape cancels the edit.
  Clicking the head branch copies its name and removes the linked worktree that has it checked out.
  A stacked base is amber.
  When GitHub reports that the branch is behind its base, the base turns orange and gains a warning icon.
  Hover or activate the warning for the commit count and **Update branch** or **Update with rebase**.
  Tab reaches both update actions; Escape closes the popover and returns focus to the warning.
  **Check out** offers **In a separate worktree** and **In this repository**, for the checkout of the pull request's repository that the details know from a session or the selected host.
  With no such checkout, both items are off and say why.
  **In a separate worktree** fetches the head into a local branch of the same name, or `pr-<number>/<branch>` for a fork's head, adds a worktree for it beside the repository, and opens a new session there that sums up the pull request.
  A linked worktree that already has the branch is reused as it is, and one in the main checkout is refused.
  **In this repository** runs `gh pr checkout <number>` in that checkout, and refuses while tracked files have uncommitted changes.
  A toast follows the checkout, and warns when the branch is not at the pull request's latest commit, as a reused branch with local commits is not.
  While its rebase is queued or runs, or while a quick action's session starts on it, a badge before **Check out** reads **Queued to rebase**, **Rebasing**, or **Starting** with the quick action, such as **Starting Fix CI**, beside a spinner; a narrow header shows only the spinner.
  On an open or draft pull request you did not open, **Approve** comes before the primary control and posts an approval with no summary at once.
  It goes away once your latest review approves the pull request, and comes back after a later review of yours that does not.
  GitHub refuses an approval from the pull request's author, so your own pull requests do not offer it.
  The primary control shows **Merged** or **Closed** for a finished pull request, **Resolve conflicts** for conflicts, and **Ready for review** for a draft.
  Otherwise it offers the selected merge method, such as **Squash and merge**, or that method **when ready** while GitHub holds the merge.
  The first click arms **Confirm merge?**, and a second click within three seconds sends the merge to the server.
  Escape, blur, or a click outside disarms it.
  The merge is pinned to the head commit the header showed.
  The server updates a stale branch, waits for checks and reviews, and merges once GitHub allows it, even with the page closed.
  The armed merge shows **Auto-merge** with its method, or **Merge stopped** after a failure.
  Its tooltip says what it waits on or why it stopped.
  The `⋯` menu offers **Cancel merge when ready** or **Dismiss stopped merge**.
  On an open or draft pull request, the `⋯` menu's **Merge when approved** switch, also in a row's `⋯` menu and in a session's **PRs** tab, merges it once it is out of draft, approved, and its checks pass or it has none.
  It takes the merge method a confirmed merge would use, and the header and the row show **Merges when approved** until it merges or stops.
  A push after the approval waits for a new one, a close drops the merge, and turning the switch off cancels it.
  Once a pull request merges through the dashboard, the plan step that the session which opened it holds, and any open step whose text names it, such as `acme/app#7875`, or `#7875` in a project one of whose sessions worked on it, are ticked, with a line in the project's log.
  Rows keep their popover confirmation and **Queued** or **Stopped** badge.
  The server keeps merges in `merges.json` beside its access token and resumes them after a restart.
  The `⋯` menu starts with the quick actions, including fixes for CI, conflicts, and review comments.
  On your own open pull request without conflicts that the Pull requests page lists as behind its base, **Rebase on main**, named after its base, follows them, as in a row's `⋯` menu, and the details read the pull request again once it ends.
  **Explain this PR** and **Ask a question** come after: each opens New session, in the pull request's checkout when it has one, with a draft you still send.
  Next come the merge methods, **Approve** where the header offers it, **Ready for review** or **Convert to draft**, a link to GitHub, **Copy link**, and **Copy PR number**.
  A method picked there applies to this pull request's merge button; **Last selected** in Settings remembers it only once you confirm a merge with it.
  **Close pull request** or **Reopen pull request** comes last and asks for a second click, with the same disarm behavior as merging.
  The header condenses after the details scroll beyond its expanded body and expands again at the top; scrolling the file list or a diff inside **Code** leaves it as it is.
  In a narrow panel, action labels hide but their tooltips and accessible names remain.
- Under the header, a compact segmented control splits the details into **Summary**, **Timeline**, **Code**, and **Review draft** while a review draft is kept.
  Option+Shift+1 to Option+Shift+4 pick the tabs in order, and **C** opens the comment and review composer; the tabs' and the composer's tooltips show their keys.
  Tabs have no count badges; their accessible names still include timeline and pending-finding counts.
  Left and Right arrow keys select adjacent tabs, and Home and End select the first and last.
  Where the details are narrower than 480 px, as in the sidebar at its default width, each tab shows its icon alone and names itself in a tooltip.
  The tab bar's right end sums up the head commit's checks, such as `1 of 3 running`, `2 of 5 failing`, `15 of 25 passing`, `All checks passed`, or `No checks reported`.
  Only successful checks count as passing, not skipped ones.
  Click the status icon to open the checks popover: checks needing attention come first, then running checks, then completed checks.
  **Show all** reveals completed checks when other checks are failing or running, and **Show less** hides them again.
  Each row names its status and links to the check run through **Details** when GitHub provides a link.
  A failed check says why under its name: the first error it reported, such as a failing test's message, else its title or summary; hover for the whole line.
  In a narrow panel the checks label hides, but the status icon's accessible name keeps the summary.
- Cmd+F opens a find bar over the tab bar's right end, on the Pull requests page and in the details docked beside its list, but not in a session's **PRs** sidebar, where Cmd+F finds in the conversation.
  It finds text in the header and the open tab, highlights every match, counts them, and steps through them with Enter and Shift+Enter, scrolling the tab to each; Esc closes it.
  It searches only what shows: a collapsed section, or a file diff the **Code** tab has not loaded yet, is left out until it opens.
- On an open or draft pull request, **Summary** starts with the **Merge checklist**: how many steps are left before merge, beside its heading, then one line on what clears them, such as **Get bob's approval, fix 1 failing check, and update the branch.**, worded from the details without a model.
  A row follows for each gate, in the order a person clears them: **Draft**, **Reviews**, **Checks**, **Conversations**, **Branch**, and **Files**.
  A failing row opens on what clears it and a passing one folds to a muted line; click a row to open or fold it, and it keeps that until the gate passes or fails again.
  **Draft** offers **Ready for review**, and **Reviews** lists each reviewer with what they did, **Re-request** for one who commented or requested changes, **Request review**, and **Approve** where the header offers it.
  **Checks** lists the checks as the tab bar's popover does, with **Fix CI** while one fails; **Conversations** shows each open thread with its reply box and resolve toggle, marking the ones waiting on you on your own pull request.
  **Branch** offers **Resolve conflicts**, or **Update branch** and **Update with rebase** while the base moved on, and fails while a stacked pull request below it has yet to merge.
  **Files** reads **Reading files…** until the changed files are read and fails until each is viewed, with **Mark viewed** for the first eight; a failed read says why, with **Try again**.
  The header's merge control stays the one way to merge.
  Then comes **What changed**: how many source, test, and generated files the pull request changes, the source areas it changes most with their lines, and its commits grouped by kind, such as **Added** or **Fixed**, read from their conventional-commit prefixes.
  Then come the pull request's labels and, once it is merged or closed, its reviewers.
  **Reviewers** shows overlapping avatars, each with the dot the pull request list marks a review's outcome with; on a closed pull request with no reviewer, a **Reviewer** add button stands in its place, and with no label, a **Label** one.
  Click the row for the people who can review on the repository, with the author left out, each shown with their picture and GitHub profile name, then their login; someone with no profile name shows only their login.
  Type part of a name or a login to filter them.
  Picking a person requests a review, again when they reviewed already, and picking someone already requested withdraws the request.
  **Labels** shows the labels in their GitHub colors; click them for the repository's labels, and pick one to add or remove it.
  The lists of reviewers and labels come from GitHub on the first click of either picker, and the server keeps them for 5 minutes.
  A change shows at once and goes to GitHub in turn after the ones before it; when GitHub refuses one, the details undo it, keep the changes made after it, and say why above the tab.
  The header's linked-sessions count opens a small list of the running sessions on the pull request, each opening through the usual session action.
  When another open pull request stacks with it by base branch, the header's **N/M** menu shows the stack top first on a rail and marks the current layer.
  The menu is the session header's stack popover, with **Merge stack**, the session's other pull requests, and the GitHub links.
  The server reads the repository's open pull requests for it and keeps them for 30 seconds.
  **Merge checklist**, **Description**, and **Comments** are collapsible sections with sticky headings.
  The pencil on **Description** opens a textarea with **Save** and **Cancel**; Escape cancels.
  **Save**, like Enter on the title, shows the change and closes the editor at once; when GitHub refuses it, the details undo it and say why above the tab.
  **Save** refuses when the description changed on GitHub since the editor opened, or when GitHub cannot be read, for example while its quota is spent; reopen the editor to start from the current description.
  Descriptions and comments render GitHub alerts, issue-number and full-commit autolinks, inline-code chips, attachment cards, and authenticated GitHub images and videos.
  Click an image to see it large, with the previous and next buttons and the arrow keys stepping through the text's other images.
  A `diff` or `patch` code block shows as a colored diff, one card per file it changes with the file's path, and line numbers when the block has `@@` hunk headers; the first card's copy button copies the whole block.
  Session transcripts keep their existing Markdown rendering.
- **Comments** inside **Summary** mixes review threads, comments, and review verdicts in cards, newest first, showing ten conversations at a time; on an open or draft pull request, the open threads show in the **Merge checklist** instead.
  **Filter comments** toggles **Bot comments** and **Resolved or dismissed**, both hidden by default and remembered in the app.
  Images in the description and comments load through the app from GitHub's hosts; an image from any other host, or one that fails to load, shows as a link.
  **Newest first** flips to **Oldest first** within the recent conversations shown; **Show older conversations** adds ten more.
  Resolved threads and dismissed reviews start folded.
  **Resolve** resolves a thread and **Unresolve** opens it again, each shown only when GitHub lets you; a refused change is undone.
  A thread you can reply to has a reply box: **Reply**, or Cmd+Enter, Ctrl+Enter elsewhere, sends it, and a refusal keeps the draft.
  Replies go to GitHub as written, up to its 65536 characters, and the details then read the pull request again.
- The round button at the bottom right of the details on the Pull requests page opens the composer, shown only when GitHub lets you comment; a session's **PRs** sidebar has none.
  Its badge counts the Review draft's pending findings.
  **Comment** posts a comment; **Close with comment** asks **Confirm close?** and then posts the comment and closes the pull request, and a closed one offers **Reopen with comment**.
  **Review (N)**, offered on an open or draft pull request, picks **Comment**, **Approve**, or **Request changes**, the last two not on your own pull request, and a summary; **Submit review** accepts every pending finding of an open Review draft and posts it, or posts the review alone.
  An approval needs no summary, a change request needs one, and a comment needs one or a pending finding.
  The trash button dismisses the pending findings, and closing the composer keeps what you typed.
- **Timeline** puts the pull request's activity on a vertical rail, newest first, with avatars for conversations and commits and icons for opened, merged, and closed events.
  Consecutive comments and commented reviews fold into conversation groups showing their comment and author counts.
  Reviews show their verdict and words, with verdicts from before the latest commits muted.
  Each commit shows its short hash, time, and lines added and removed; clicking it opens that commit on GitHub.
  The pull request's own commits show, not those of its trunk that its branch took in; a commit counts as its own unless GitHub links it only to other pull requests.
  Review threads include resolved ones, with resolved and dismissed threads folded initially and outdated threads marked.
  The file and line link to the **Code** tab, and **more replies** reveals the loaded replies in place.
  When a thread has more than the 20 comments loaded, **View on GitHub** opens the rest there.
  A red **New** line sits under what happened since you last opened the pull request's timeline, which the app keeps for 30 days.
  Above the rail are the comment count the tab shows, the commit count, and the count of reviewers whose latest verdict approves the newest commit, and **Newest first**, which flips the order without reversing replies within a thread.
- **Code** shows every changed file with omp's diff renderer and a T3-style toolbar, on the page and in the sidebar.
  **All commits** selects the whole pull request or one commit.
  The toolbar counts **N of M viewed** and offers **Hide whitespace changes**, **Stacked diff view**, **Split diff view**, **Wrap lines**, **Collapse all files**, **Expand all files**, and the file tree toggle.
  View preferences persist in the app; narrow panels put layout, wrapping, and whitespace under **Diff options**.
  Files read in source dependency order, then tests in their sources' order, then generated files, under the headings **Changes**, **Tests**, and **Generated** with their file counts when the pull request has more than one kind.
  Generated files, such as lockfiles, snapshots, and built output, start folded; click a file's chevron to show its diff.
  The tree splits into the same headings, alphabetical within each, and ↓ and ↑ follow the diff's reading order.
  Each file's **Viewed** checkbox reads and writes your GitHub viewed state; marking it collapses its diff.
  **Changed** means GitHub reports a push since the file was viewed.
  A failed write restores the previous checkbox and says why.
  Renames show **R**, and binary or very large files say why no diff is available.
  In **All commits**, click a line number, optionally Shift-click another on the same side for a range, then **Add comment**.
  **Add to review draft** saves a pending finding locally, without posting to GitHub; Cmd+Enter or Ctrl+Enter saves, and Escape cancels the editor.
  Open **Review draft** to accept, edit, dismiss, or post the finding.
  A posted draft or one for an older head must be discarded before adding another comment.
  A selected commit that leaves the pull request falls back to **All commits**.
- **Review draft** holds findings from a **Review** session and comments added from **Code**, for you to post as your review.
  It says which commit the session reviewed; when the pull request moved on since, a warning names both commits, and the draft cannot post until a new **Review** session saves a draft of the new head.
  **Verdict** picks **Comment**, **Approve**, or **Request changes**, and **Summary** holds the review's words, kept once the field loses focus.
  **Findings** lists one card per issue the session found, under the file and line it is on, each **Pending** until you **Accept** or **Dismiss** it, which **Unaccept** and **Restore** undo; **Accept N pending** accepts every pending one, and **Edit** changes a finding's file, line, and words.
  **Preview** shows exactly what posting sends: the verdict, the body, and each line comment.
  An accepted finding on a line the diff shows becomes a comment on that line; one on another line, or on no line, joins the body as a list item after the summary, since GitHub takes comments only on lines its diff shows.
  **Post review** reads the pull request again and asks you to confirm, naming the verdict, the count of line comments, and the commit; **Post review** there sends one review on the commit the session reviewed.
  It refuses when the pull request moved on, when nothing is accepted and the summary is empty unless it approves, and when **Request changes** has no summary.
  Once posted, the tab says when, links to the review on GitHub, and takes no more changes; posting again, even after a lost answer, never posts a second review, since the server first looks for the review it would post among yours on that commit.
  **Discard draft** deletes the draft, posted or not.
  The server keeps the drafts in `review-drafts.json` beside its access token, and drops a posted draft two weeks after it posted, the next time a session saves a draft.
- Each opening reads the pull request again; the server keeps its answer for 30 seconds.
