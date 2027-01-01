# Conversations

- Opening a live session or subagent puts the cursor in the focused pane's composer once it accepts messages, so you can type right away.
  A session that reconnects takes the cursor back the same way.
- A dashboard session's title controls include **Set goal** (target icon); the command menu's **Set or edit goal** opens the same editor for the focused live dashboard session.
  Enter an objective and an optional token budget: None, 100k, 500k, 1M, or Custom.
  Its header pill opens the full objective, token count, elapsed time, and Pause, Resume, Edit, or Clear.
  Clear asks you to click **Clear goal?** to confirm; clicking elsewhere or pressing Escape cancels it.
  A finished goal stays marked **Done** until cleared; a goal at its budget offers **Raise budget**.
  Editing or raising the budget replaces the goal and resets its token and time counts.
  By default the goal advances when you send a prompt, not on its own; automatic continuation requires `"rpc"` in omp's `goal.continuationModes`.
  Stop pauses the goal, and Resume in its pill lets it run again.
  `/goal <objective>`, `/goal show`, `/goal pause`, `/goal resume`, `/goal drop`, and `/goal budget <count|none>` in the composer use the same controls.
- While `/loop` is on in a dashboard session, its title bar shows a **Loop** badge: whether the loop waits for a prompt, runs, or is paused, how many repeats it made or how much time it has left, and the command it checks before each repeat.
  Point at the badge to read it all; `/loop off` ends the loop.
- **Show the trajectory** in the ⋯ menu right after a session's title, or in the command menu, switches the pane between the transcript and **Trajectory**; a live session keeps its composer under either.
  **Trajectory** is a ledger of the conversation's turns, one row per prompt you or a skill sent, with a row first for what came before your first prompt.
  Its columns are the prompt's first line with its skill, the turn's model requests and tool calls, its input, output, cache-read, and cache-write tokens, and its cost, underlined by the turn's share of the session's cost; a last row adds up every turn.
  Open a row for each step in order, its tokens in the same columns: what omp injected before or during the turn, such as a skill's body, a system reminder, or a rule, each named by its source; model and thinking-level changes; each model request with its model, time, and stop reason; the thinking and the reply; each tool call with its result size and time; side calls such as auto-thinking; and compactions.
  A turn's tokens add up its requests and its side calls, each from the usage omp recorded for it.
  A subagent's turns show in the subagent's own pane, not its parent's.
  The pane goes back to the transcript when it opens another conversation.
- The transcript fades at its top or bottom edge only while more of it lies past that edge, so a conversation that fits the pane shows no fade.
- Each tool call in a tool group is a line with an icon for its tool, such as a terminal for `bash`, a page for `read`, and a plug for an MCP tool; a tool without its own icon shows a wrench.
  A call that is running shimmers, a call that failed is red, and the group's heading says what the group did, such as **Made 3 edits, ran 2 commands · 1 min 4 s**, then its tool count and failures in grey and red.
  A group you watched run stays open when it finishes, until you leave the session.
  Messages already in a session show at once when you open it; only new ones slide in.
- The model's thinking is a line in that same group, **Thinking** while the model still writes it and **Thought** after, with its text under it; click the line to fold the text.
  A thinking block the provider redacts, which has no text, stays out.
  **Settings → Preferences** has a switch for each, **Show tool calls** and **Show thinking**, which hides the tool rows or the thinking text in every pane; the heading stays.
  The choice is saved in the app.
  Cmd+Shift+E shows or hides the tool rows, and Alt+T (Option+T on macOS) shows or hides the thinking.
  Cmd+E still opens or closes the group.
- A tool call whose result returned images, such as a browser screenshot or a `read` of an image file, shows them as thumbnails under its row; click one to open it large, with the tool and what the call said it did.
  The arrows, or the Left and Right keys, step to the previous and next image of the conversation, across calls and the images your messages carried, and the external-link button opens the image in your default browser.
  An image you sent opens the same way from its thumbnail above your message, captioned "Your message".
  A tool group that returned images stays open.
  Hiding tool calls hides them too; the **Images** section of the sidebar's **Overview** still lists every one.
- Each artifact the agent saves shows as a card between the tool groups, with its kind's icon, its title, and its kind, version number, and note; click it to show that version in the sidebar's **Artifacts** tab; see [Artifacts](artifacts.md).
  While the tab shows that version, the card reads **Showing**.
  A save whose bytes equal the version before it names that version's number.
  Hiding tool calls keeps these cards.
- A code block in a message names its language above the code, colors it, and has a copy button; a block with no language shows the button when you hover or focus it.
  A command block (`sh`, `bash`, `zsh`, or `shell`) in an agent's settled message also has **Run**, which opens the [terminal](terminal.md) on a new tab in the session's directory and starts the command.
  A session on another computer, and a paired phone, show no **Run**.
- In a session's conversation, a `mermaid`, `chart`, or `skill-map` code block in a message draws as a diagram, a chart, or a skill map once the message settles; while a reply streams, it shows as code.
  A `mermaid` block draws a flowchart (`graph` or `flowchart` with a direction such as `TD` or `LR`), a `sequenceDiagram`, a `stateDiagram-v2`, a `classDiagram`, or an `erDiagram`, named on its first line, in up to 20,000 characters.
  A `chart` block holds one JSON object: `{"type": "bar" | "line" | "area" | "pie", "title"?, "description"?, "x", "series": [{"key", "label"?}], "data": [...]}`.
  Each row holds the `x` key, text or a number, and each series key, a finite number, and nothing else; a chart has 1 to 5 series and 1 to 500 rows, and a pie exactly one series, whose `x` names each slice.
  A `skill-map` block holds one JSON object: `{"topic", "subskills": [{"name", "level", "focus"?}], "note"?}`, with 1 to 12 subskills, each at a whole level from 0 to 5.
  It shows the topic as its title, the overall progress as a bar and a percentage, and each subskill with five segments, its level out of 5, and what the level means: 0 unaware, 1 heard of it, 2 can follow along, 3 can do with help, 4 independent, 5 can teach it; the focus subskill is highlighted, and the note shows under the map.
  The block's header switches between **Preview** and **Source**, copies the block's exact text, and expands the visual into a dialog for a narrow pane, where it zooms as an image does.
  A block that breaks these rules, such as a pie or gantt diagram, an unknown key, or a value that is not a number, shows its text with a note that says why.
  Each session the dashboard starts, resumes, or forks is told these three formats in its system prompt; a terminal session is not.
- A subagent's header trail names the session's title and the subagent's id, then the subagent's type as a badge, as in `Fix login / 0-Explore` `explore`.
  Click the session's title to open the session's main agent in the pane, or focus the pane that already shows it.
- In a subagent of a terminal session, Enter queues a follow-up that waits in the dashboard until the subagent stops running, and Cmd+Enter (Ctrl+Enter on Linux and Windows) steers the running subagent.
  A message prompts an idle subagent and revives a parked one.
  In a subagent of a session that the dashboard started, a message steers a running subagent at its next step, through omp's RPC `steer_subagent`.
  omp's RPC mode reaches only a running subagent, so the composer offers no follow-up there and is disabled once the subagent stops.
  The composer is also disabled for aborted subagents and read-only rooms.
- The stop button after a running subagent in the **Overview** tab cancels it, as the kill in omp's Agent Hub does, and leaves the session's own turn running.
  The subagent's task ends with an aborted result; since omp 18.12.3, a message or a revive in omp resumes it from its transcript, while the dashboard's composer stays disabled for it.
  It is offered in every room that the dashboard can write to.
- The conversation follows new output while you are at the bottom.
  Scrolling up pauses that follow; the down-arrow button jumps back to the latest message.
- Cmd+F opens a find bar at the top right of the focused pane's conversation, filled with the text you selected in it, if any.
  Every match on screen is highlighted, the current one more strongly, and the bar counts them, such as `3 of 12`; it starts at the first match from where you are reading.
  Enter and Shift+Enter, or the bar's arrows, step to the next and previous match and scroll the conversation to it; Esc or the close button closes the bar.
  It searches the text the conversation shows, so folded tool calls and hidden thinking are left out, and it keeps counting as new output streams in.
  Focusing another pane closes it; while no conversation shows, Cmd+F keeps the browser's own Find.
- In a live session, the **Subagents** section of the [session details sidebar](session-details-sidebar.md)'s **Overview** tab lists the session's subagents; the conversation does not list them under the `task` call that started them.
  A subagent that another subagent started sits indented under it.
  Each row shows a robot icon with the subagent's status dot on its corner (none while running, blue idle, hollow parked, red aborted), then its id and what it is doing now.
  A second line names its model after the logo of the org that makes it, labeled as the composer labels models, then its type and how long it has run, such as `Haiku 5.5 · task · 5m`; the time counts up while the subagent runs and stops when it does.
  An eval run that the session or one of its subagents started with `scripts/evals/run.ts` sits under it with the type `eval run`: while it runs it shows the task's first line, then how it ended, such as `passed, $0.09, 0.4 min`; it is red when its model could not answer or its runner stopped before it finished, has no stop button, and opens the run's own conversation.
  A subagent the dashboard did not see start, or saw stopped without seeing when, shows no time; hover a row for its full activity.
  The section's title counts the subagents, and how many are running.
  Click a row to open the subagent's conversation in a sidebar tab named after it, beside the session's own in the pane, Cmd-click (Ctrl-click on Linux and Windows) to open it in a split beside the conversation, or middle-click to open it in the app window in place of what it shows.
  A subagent's own view lists only the subagents it started, and theirs; a past session shows no section, because the dashboard opens subagents only of a running session.
  When the agent gives two or more subagents the same task and records them with the kit's `arena` tool, those runners show above the other rows in an **Arena** box with the task, as cards side by side lettered A, B, C in the order it started them.
  Each card shows the runner's id, its status, what it is doing, and the same model, type, and time line as a row; the judge, once the agent records one, sits on a row under the cards.
  Once the agent records its pick, the card it kept turns green with a **Base** badge, a runner it took something from shows **Graft** and what it took, and the others show **Not used**.
  Click a card to open that runner, as with a row; hover a running one for its stop button.
  The section starts open, and the app remembers whether you folded it.
- ⌥H, or **Jump to a prompt** in the command menu, opens **Chat history** once a session has two prompts: it blurs the conversation and gathers every prompt you sent into one column over it, newest at the bottom, with a filter under it.
  Prompts that were in view slide from their place into the column.
  Type to filter the prompts, ↑ and ↓ to move the highlight, and Enter or a click to close the history, scroll the conversation to that prompt, and briefly outline its bubble; ⌥H again, Escape, or a click on the blur closes it where you were.
- On macOS, ⌃⌥↑ and ⌃⌥↓ step to the previous and next turn; **Jump to latest** in the command menu, or the arrow button at the bottom, jumps to the latest message.
- In a session the dashboard started, a prompt sent to an idle session shows at once, dimmed, at the end of the conversation, and the session shows as working.
  That covers a new session's first message, a suggested prompt, and an edited prompt.
  omp takes up to a few seconds before its turn starts, and the prompt shows in full once it does.
  A prompt that ends without a turn, such as one a usage limit refuses, takes the dimmed prompt away.
  Stop before its turn starts takes it away too and puts it back in the composer, with its images.
  omp's own `/` commands, such as `/model` or `/rename`, show no dimmed prompt; a `/skill:` prompt does.
- User and assistant messages render GitHub-flavored Markdown, including tables, task lists, fenced code, and links.
  Images in agent text show as links rather than loading remote images; only inline `data:` images show in place.
  GitHub and Slack links show only their title and service icon, in conversations and rendered GitHub text.
  Bare GitHub pull request URLs resolve to the PR's actual title through your signed-in GitHub CLI.
  Explicit Markdown labels and link titles stay as written.
  While a PR title loads, or if GitHub cannot read it, its repository and number stay visible; a bare Slack link reads **Slack message**.
  The link still opens its original address in your default browser.
  Other HTTP and HTTPS links keep their original label, with no icon.
  Link labels are semibold (font weight 600) and underlined beside their icons, without underlining the icons.
  A link loads nothing before you click it: a favicon fetched from the link's host, or from a favicon service, would send that hostname out the moment the text rendered, and a prompt-injected agent can write a secret into a hostname.
  For the same reason, resting the pointer on it shows only its address in the link preview card, and the server reads neither its page nor its icon.
- Clicking a link to a page on this computer, such as `http://localhost:5173`, in a conversation first checks that its server still answers, then opens it as any other link.
  When nothing answers, a message says so, and **Start again** starts the session's dev server on that same port, as **Start dev server** does, and opens the page.
  When the dashboard cannot tell how to start it, it asks the session to start the server it had at that address.
  A session that has ended shows what to do instead: resume it, then click the link again.
  The check connects only to this computer and runs only on a click.
  A click with ⌘, Ctrl, Shift, or Option, a link in a paired machine's session, and a link on your phone open without it.
- A path to a text file in agent text opens the file in a dialog: `.md`, `.markdown`, `.txt`, `.log`, `.csv`, `.tsv`, `.json`, `.jsonl`, `.yaml`, `.yml`, `.toml`, `.xml`, `.diff`, or `.patch`.
  An absolute or `~/` path opens from plain text, inline code, or a link, `file://` included; a relative one opens from inline code or a link, against the linked worktree the session works in, else the session's directory.
  A `:line` suffix, as in `docs/usage.md:12`, is dropped; hover the path to read the file it opens.
  Markdown renders as the agent's messages do, under its frontmatter's keys and values, a TSV or CSV file as a table of its first 1,000 rows, and anything else as numbered lines that wrap, colored by its type; **Show source** shows a rendered file's text.
  A path in an open Markdown file opens in the dialog's place, relative to that file.
  The dialog shows the first 1 MB of a larger file and says so; it refuses a file whose real path, past any link, has another extension, and a file that is not UTF-8.
- An image or video on this computer that a prompt or the agent's text names shows in the message: `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.avif`, `.svg`, `.mp4`, `.m4v`, `.webm`, or `.mov`.
  Its path is found as a text file's is, and opens the file dialog with the image large or the video playing.
  Written as an image, `![alt](path)`, it shows in place and opens large on click, and a video there plays in place.
  Otherwise each one the text names shows once as a thumbnail under the text, a video by its first frame: a video opens the dialog, and an image opens large, where the arrows, or the Left and Right keys, step through the message's images, those in place and the thumbnails alike.
  A remote image, `![](https://…)`, stays a link, so a prompt-injected address never loads.
  A path to a missing file, or to one in a directory that does not open, shows no thumbnail.
- An image opened large, a chart or diagram expanded, and the dialog's image zoom as a browser page does: the header's − and + buttons or the − and + keys zoom out and in, the level between them or the 0 key fits it to the window again, a pinch or Cmd/Ctrl with the scroll wheel zooms around the pointer, and dragging moves a zoomed image.
  Zoomed in, the arrow keys move the image once it has focus, which Tab gives it in the image viewer, where the Left and Right keys then no longer step to other images; Cmd+ and Cmd− still zoom the whole desktop window.
- While the session has a question open for you, an image of its conversation or its **Overview** tab opened large shows the question under it, so you compare the images and answer without closing them.
  What you picked or typed so far is the same there and above the composer.
- Every prompt has a copy button.
  Among the agent's messages, only the reply that ends each turn has one, not the messages it writes between tool calls.
  A turn still running shows none until it ends.
- A prompt that invoked a skill shows the skill as a chip with its name (`/skill:poteto-mode do X` reads **Poteto Mode** then `do X`), not the skill's text that omp sends the model.
  That covers skills sent from the dashboard, from omp's terminal, and to a subagent, in live and past sessions.
  Copy copies the prompt as typed.
  File commands show their expanded text, because omp records only that.
- A prompt's references show as chips, as the composer drew them: a leading `/command`, `@` files and folders, the pull requests and sessions the `@` menu inserted, and annotations attached from the Browser.
  Hover a chip for the full path or title, or the start of a Browser annotation's comment and elements.
  A session or pull request chip opens it here in the dashboard.
- A session's header shows its title, as in `Fix login`; a session without a title shows its workspace, the last segment of its working directory (`~/code/webapp` reads `webapp`).
- Right after a session's title, live or past, a ⋯ menu holds **Show the trajectory** (or **Show the transcript**) and **Copy session ID**, which confirms with a toast.
- While the Mac is on its battery and a session works, a line under the header of each session running on it says how much is left and to plug it in, as agents stop if the battery runs out.
  It goes once the Mac is plugged in or no session works, or when you clear its [notice](notifications.md).
- A session's header, live or past, links what it works on, each opening in your browser: its own pull request as `#123`, its Linear issue as `ENG-123` with the issue's title in the tooltip, and **Playground**. A link shows only when the session has one.
- **Playground** opens the newest page whose name or address says playground among the pages the session's replies listed for review, else the playground the session itself serves on this computer, as soon as its server runs.
  When that server stopped, a click runs the command the session started it with again, in the same directory, and opens the page once it answers; a start that fails says why.
  When the session's conversation does not hold a command that is safe to run again, the link stays as it is and its tooltip says the server is stopped.
- **Open pull request** in the command menu acts on the focused pane's session while the panes show, and is offered while that session is running, the dashboard can prompt it, it works on a branch other than its repository's default branch, and GitHub names no pull request from that branch.
  The default branch is the one `origin/HEAD` names, so a repository whose clone never recorded it offers no **Open pull request** until `git remote set-head origin --auto` records it, which a session there notices at its next write.
  **Open pull request** sends the session one prompt: commit the finished work, collect the diff against `origin/<default branch>`, run one `thermo-nuclear-code-quality-review` subagent on it, apply its in-scope findings that keep behavior the same and list the skipped ones with a reason, run the project's checks again, push, open the pull request with `gh pr create`, and report its link.
  The prompt shows in the transcript as yours, and while a turn runs it waits as a queued follow-up, as a message the composer sends then does.
  The command is unavailable from the press until the session is next idle after it took the prompt, through messages you steer or queue meanwhile and questions it asks.
  Taking the queued prompt back out while a turn runs keeps it unavailable until that turn ends.
  It goes once the dashboard learns of the new pull request: as soon as the session's transcript names it, such as by the link `gh pr create` prints, else at the next read of the pull request list; a second send before then reports the open pull request's link and stops.
- The composer names a session's model by its label, next to the logo of the org that makes it (`anthropic/claude-opus-5-5` reads `Opus 5.5` with the Anthropic logo).
  The label leaves out the provider, the vendor prefix, and a release date, joins version parts with dots, and puts a `:` suffix such as a thinking level in parentheses (`Sonnet 5.5 (high)`).
  For a router model such as `openrouter/moonshotai/kimi-k3`, the org is the one the id names.
  Hover it to see the full model selector.
  The settings page labels models the same way.
- Click the branch of a pull request's details to copy it; its icon turns into a check mark for a moment.
  A long branch name keeps its start and end with `…` in the middle, in a branch picker, a pull request's branches, and a stack's base name; its full name shows on hover where the label has no tooltip, and copying still copies the full name.
  Copying the head branch of a pull request's details also removes the linked worktree that has it checked out, so you can check the branch out elsewhere, and keeps the branch.
  It applies the checks of **Settings → Worktrees**: it never removes a repository's main checkout, a locked checkout, one with uncommitted or untracked changes, one a live session or this dashboard uses, or one with a nested repository.
  A toast names the worktree it removed, or the one it kept and why; a branch that no linked worktree has checked out shows no toast.
- A live session's header shows no connection status.
  It says **Connecting…**, **Reconnecting…**, or **Disconnected** only while the pane is not live; the sidebar's status dot tells whether the session works, idles, or waits on a question.
