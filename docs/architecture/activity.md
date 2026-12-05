# Activity

Settings › Activity reports how the dashboard is used, so a feature nobody opens can be found and a common path made shorter.
The page records each **activity** event by registry id only: the view it shows, the command that ran, the action it sent, or the tagged control clicked.
A key never holds a title, a path, a session id, or anything the user typed; the server's `ACTIVITY_KEY` in `src/shared/activity.ts` allows only lowercase ids, route paths, and spaces, and refuses the whole batch otherwise.

## What the page records

`web/activity.ts` holds the recorder, which `web/use-dashboard.ts` installs once per page load under a fresh client id from `crypto.randomUUID()`.

- A **view** is `viewOf(cover, layout)`, a key of `VIEWS` in `web/activity.ts` or `settings/<section>`: a page's kind, `<kind>/item` when it opens one item, or `pull-requests/files`; with no page, `home` for no panes, `session` or `past` for one, and `split` for more.
  `viewOf` returns a `ViewKey`, so a view missing from `VIEWS` is a type error, and the hook records it whenever it changes.
- A **command** is a shortcut that took its key, recorded in `dispatch` in `web/shortcuts.ts` with `via: "keyboard"`, or a palette command, recorded in `web/components/command-palette/command-palette.tsx` with `via: "palette"`.
  Its key is the shortcut id in kebab case, `newSession` as `new-session`, so both channels share one key.
- An **action** is a socket message `ACTION_MESSAGES` marks as the user's, keyed by its `t` and recorded by `recordAction`, or a write through `putJson` in `web/api.ts`, keyed by its path without the query, such as `put /api/settings`.
  The page sends `watch`, `complete`, `read`, `list-models`, `notice`, and `activity` on its own, so they are not actions.
  Every `PUT` caller in `web/` runs from a click, a submit, or a paste, so no write is excluded.
- A **control** is a click inside an element tagged with `activityControl(id)`, which one capture-phase listener on `document` reads through `controlOf` from the nearest `[data-activity]` ancestor; ids come from `CONTROLS` in `src/shared/activity.ts`, so a typo is a type error.
- A **presence** event marks the tab coming to the foreground or leaving it, on `visibilitychange`, `focus`, and `blur`.

A browser with `navigator.webdriver` set records nothing, so an agent's smoke run never counts as use.
The browser relay drives your own Chrome without that flag, so a relay-driven session does count; Activity cannot tell it from you.

## Delivery

The recorder keeps each event in an outbox, numbered within its page load, capped at 5,000 with the oldest dropped first.
It saves the outbox to `localStorage` (`omp-agents.activity-outbox`) as each flush starts, after each batch leaves it, and on `pagehide`, not on each event.
It keeps an event only if `isActivityEvent` in `src/shared/activity.ts`, the check the server's parser uses too, passes it, and a kept outbox loads without any entry that check refuses, such as one an older version kept.
Every 10 seconds, when the tab hides, and when the socket opens, it sends each contiguous run of at most 500 events as one acknowledged `activity` message (see [Socket requests](socket-requests.md)).
While the socket is closed, every batch stays for the next flush.
A batch leaves the outbox once the server answers `done`: stored, or refused with an error, so a batch the server refuses never holds back the ones after it.
A page load resends what an earlier one left under that load's own client id and sequence.

## Storage

`src/server/activity-store.ts` keeps the events in `activity.db` in the dashboard's data directory, a SQLite table keyed by client id and sequence, so a batch sent twice is stored once.
Only the server holding `server.lock` stores events; another server, such as a smoke server on your state, acknowledges a batch and drops it.
That server prunes rows older than 400 days at start and once a day.
Deleting `activity.db` while the server is stopped clears the history; settings sync never carries it.

## The report

`GET /api/activity?range=<range>`, in `src/server/activity-routes.ts` (see [HTTP API](http-api.md)), reads the range's rows and folds them with `foldActivity` in `src/activity.ts`.
Uses count per feature over the range, with the days used and, for a command, the keyboard and palette split.
Each page load's time between two events counts toward the view it showed, up to five minutes a gap and only while in the foreground; a page load's last event counts up to now.
A visit starts after 30 minutes without use or on a new local day.
`lastUsed` is each feature's latest row whatever the range, which the store's `lastUsed()` answers in SQL, so a feature unused in the range still shows when it was last used.
`web/activity-report.ts` builds the inventory from `VIEWS`, `SETTINGS_SECTIONS`, `SHORTCUTS`, `CONTROLS`, `ACTION_MESSAGES`, and the server's `PUT` routes.
It splits it into used, rarely used (once or twice), and never used, and lists the 20 most used.

## Coverage

One row per bullet of the Interface map in `docs/code-layout.md`, with how Activity observes it and the key it records.
A view key is what `viewOf` returns, a command key is the shortcut or palette command in kebab case, an action key is the socket message type or the `PUT` route, and a control key is an id in `CONTROLS`.
"Not observed" marks a part with nothing to click, or one only dragging or hovering uses.

| Part | Observed by | Key |
| --- | --- | --- |
| Composer | action | `prompt` (sent, steered, or queued), `edit-prompt` |
| Composer's directory, branch, and context ring | control, command, action | `composer.directory`, `composer.branch`, `composer.context-ring`; command `directory`; actions `context`, `set-auto-compaction`, or `prompt` (`/move`) |
| Rows above the composer | control, action | `composer-queue.send-now`, `composer-queue.edit`, `composer-queue.remove`, `composer-suggestions.pick`; actions `dequeue`, `promote`, `prompt`, `schedule`, `answer` |
| Overview tab's Jobs section | control | `overview.jobs.fold`, the section folded or unfolded; `overview.job`, a job's row, its output unfolded or folded |
| Overview tab (Files, Images, and Sources sections, FileChangesDialog) | control, action | `changes-card.files.fold`, `changes-card.images.fold`, `changes-card.sources.fold`, `changes-card.file`, `changes-card.image.select`, `changes-card.image.clear`, `changes-card.image.to-pull-request`, `changes-card.source`, ids kept from the card the sections first lived in so recorded use stays counted; sending images is a `PUT` |
| `/`, `$`, and `@` menus | control | `completion.pick` (a click; picking by keyboard records nothing) |
| Model and thinking switch | control, command, action | `composer.model`, `composer.advisor`, `composer.extra-usage`; command `model`; actions `set-model`, `set-thinking`, `set-fast`, `set-advisor` |
| Session goal | control, action | `header.goal`; action `goal` from the pill, dialog, or composer |
| Conversation pane, pane grid, and divider | view, control | views `session`, `past`, `split`, `home`; maximize and close change the hash, so they show as views; `trajectory.toggle`; dragging the divider is not observed |
| Desktop link address | not observed | display only |
| Transcript (code blocks, session visuals, minimap, chat history, image viewer) | control, command | `transcript.activity-group`, `transcript.subagents` for the Overview tab's Subagents fold, kept from when the section sat in the transcript, `minimap.jump`, `minimap.step`, `prompt-history.jump`, `media-viewer.open`, `media-viewer.step`, `media-viewer.new-tab`, `viewer.zoom` for the zoom buttons of the image viewer, an expanded visual, and the file dialog's image; Option+H records the `promptHistory` command; the viewer's arrow and zoom keys, a pinch, and a drag record nothing; code block copy and session visuals are not observed |
| Find bar, in a conversation or a pull request | control, command | `find-bar.step`, `find-bar.close`; Cmd+F records the `find` command; Enter, Shift+Enter, and Esc in the field record nothing |
| Trajectory | control | `trajectory.toggle`, `trajectory.turn`, `trajectory.step` |
| Scroll-to-bottom arrow | control | `transcript.scroll-to-bottom` |
| Left sidebar | view, command, control | each page row's page view; page and toggle shortcuts; `sidebar.left.toggle`, `sidebar.workspace`, the workspace picker, `sidebar.command-menu`, which opens the command palette as command `switcher` does; untagged roster rows open a session, which records its view |
| Right sidebar (session details, Images) | control | `sidebar.right.toggle`, `session-details.tab.overview`, `session-details.tab.subagent`, `session-details.tab.diffs`, `session-details.tab.pull-requests`, `session-details.tab.browser`, `session-details.tab.artifacts`, `session-details.tab.review`, and `session-details.tab.linear`, `linear.issue`, the Linear tab's menu picking another linked issue, `linear.open`, its field opening an issue by id or link; images use the `media-viewer.*` controls |
| Review, the right sidebar's tab | control | `review.change`, its menu picking another change, `review.tweak`, **Add to composer**, and `review.revert`, **Ask to revert**; the wipe line, pins, and typed text are not observed |
| Right sidebar's tab row | control, command | `details.tab.add`, the + that opens the menu of tabs, whose rows record the tab's own control, as the tab itself does; `details.tab.close`, a tab's ×; a middle-click, or Delete or Backspace on a focused tab, closes it and records nothing; ⇧⌘G and ⇧⌘L record their shortcut's command key |
| Right sidebar's + menu sections | control | `details.menu.subagent`, a subagent's row, which also records the view it opens; `details.menu.new-terminal`, **New terminal** |
| Browser, the right sidebar's tab | control | `browser.back`, `browser.forward`, `browser.reload`, `browser.server`, `browser.start-server`, `browser.stop-server`, `browser.select-element`, `browser.screenshot`, `browser.review-visuals`, `browser.screen-size`, `browser.rotate`, `browser.pick.select`, `browser.pick.region`, `browser.pick.draw`, `browser.pick.erase`, `browser.annotation.attach`, `browser.open-in-browser`, `browser.tab`, `browser.canvas`; an address loaded with Enter, a pick in the app, the screen size picked in its menu, the marks drawn, and the comment typed beside them are not observed |
| Canvas, opened from the Browser | control, command | `canvas.close`, `canvas.mode.select`, `canvas.mode.interact`, `canvas.mode.hand`, `canvas.add-frame`, `canvas.remove-frame`, `canvas.zoom-in`, `canvas.zoom-out`, `canvas.zoom-fit`, `canvas.undo`, `canvas.redo`, `canvas.only-here`, `canvas.field`, `canvas.reset-field`, `canvas.remove-change`, `canvas.check`, `canvas.apply`; Esc, V, I, H, ⌘Z, and ⇧⌘Z record their shortcut's command key; an element picked in a frame, a pan, a zoom with the wheel, a frame dragged, and the values typed are not observed |
| Artifacts, the right sidebar's tab, and their lines in a conversation | control | `transcript.artifact-open`, `artifacts.artifact`, `artifacts.version`, `artifacts.latest`, `artifacts.rendered`, `artifacts.source`, `artifacts.copy`, `artifacts.download`, `artifacts.open-in-browser`; a save opening the tab and clicks inside an HTML artifact are not observed |
| Pull request details (tabs, composer, header, checkout menu, checks, timeline) | view, control, action | views `pull-requests/item`, `pull-requests/files`; `pr-details.tab.summary`, `pr-details.tab.timeline`, `pr-details.tab.code`, `pr-details.tab.ci`, `pr-details.tab.comments`, `pr-details.tab.review`, `pr-details.checkout`; on the page the Code tab also sets the hash, so it shows as view `pull-requests/files`; images in its Markdown use the `media-viewer.*` controls; edits, comments, merges, and checkouts are `PUT`s or action `review-draft` |
| Sidebar status, the left sidebar's foot | not observed | plan quota is display only; `sidebar.cpu` and `sidebar.disk` stopped on 2026-11-16 with the machine's stats, `status-bar.cpu` and `status-bar.disk` before 2026-11-13; `status-bar.terminal` and command `terminal` stopped on 2026-11-13, with the bottom strip |
| Files: the Overview tab's Files section | control | `changes-card.file`, `changes-card.files.fold` |
| Files: the session changes dialog | control | `changes-dialog.scope.all`, `changes-dialog.scope.session`, `changes-dialog.refresh` |
| Files: Settings › Files | view | `settings/files` |
| Settings › Storage | view, control, action | `settings/storage`; `storage.stop` stops between steps; previews and applies use `PUT /api/storage/cleanup`; rule changes use `PUT /api/settings/agent` |
| File dialog | control | `file-dialog.open`, `file-dialog.open-attached`, `file-dialog.source`, `file-dialog.copy-path`, `file-dialog.copy-text` |
| Dictation | action, command | actions `dictation-start`, `dictation-stop`, `dictation-discard`; command `dictate`; Enable dictation is `put /api/dictation/settings` |
| Command palette | command | the command each item runs |
| Keyboard shortcuts | command, control, view | each shortcut's command key; `settings/keyboard`; `shortcuts.open`, the sidebar's Keyboard shortcuts link, before 2026-11-13 |
| Header tabs | view, control, command | a tab's click records the view or page it opens; `header.tab.close`, the ×, a middle-click, or **Close tab** in a tab's menu; `header.tab.move`, a drag or Alt+Shift+← or → that reorders the tabs; `header.tab.pin`, **Pin tab** or **Unpin tab** in a tab's menu; commands `reopen-closed-tab` and `pin-tab`, their keys; `header.back` and `header.forward`, Back and Forward at the start of the header's tabs, which go back and forward as commands `back` and `forward` do |
| Pages: Notifications | view, control | `notifications`; `notices.view`, `notices.filter`, `notices.filter.source`, `notices.filter.received`, `notices.filter.clear`, `notices.display`, `notices.display.grouping`, `notices.search`, `notices.read-all`, `notices.clear-all` for **Clear all**, `notices.item`, `notices.update`, `notices.clear`; the `notice` message is not an action, so these need the tags; `notices.open` and `header.settings` before 2026-11-13 |
| Settings › What's new | view | `settings/whats-new`; `header.whats-new` before 2026-11-13 |
| System notifications and Dock badge | presence, action | clicking one brings the window to the foreground (presence); their switches and sound in Settings › Preferences are action `preference` |
| Pages: New session | view, control | `new`; a starter's pick is `composer-suggestions.pick`, `composer.starter` before 2026-11-04 |
| Pages: Get started dialog, its automatic vacant-home opening, and its bubble | view, command, control, action | explicit view `get-started` (automatic home remains `home`); command `get-started`; `get-started.next`, `get-started.back`, `get-started.skip`, `get-started.step`, `get-started.dismiss`, `get-started.close`, `get-started.bubble`, `get-started.refresh`, `get-started.install-kit`, `get-started.open-kit`, `get-started.copy-command`, `get-started.install-gh`, `get-started.suggestion`; the terminal choice is `put /api/readiness/terminal-sessions` and a provider sign-in is the same `PUT` as in Settings, while the integrations link records its Settings view |
| Pages: Inbox | view, control, command | `inbox`; `inbox.filter` for **All**, **Sessions**, and **Pull requests**, `inbox.open` for a row, `inbox.done` for **Done**, `inbox.snooze` for **Snooze for an hour**; J, K, E, and S record their shortcut's command key; **Open** records the view it opens |
| Pages: Board | view, control, command | `board`; `board.open` for a card; G then B records its shortcut's command key |
| Pages: Pull requests | view, control | `pull-requests`; `pull-requests.view`, `pull-requests.filter`, `pull-requests.filter.section`, `pull-requests.filter.repository`, `pull-requests.filter.author`, `pull-requests.filter.created`, `pull-requests.filter.updated`, `pull-requests.filter.clear`, `pull-requests.display`, `pull-requests.display.grouping`, `pull-requests.display.empty`, `pull-requests.search`, `pull-requests.new`, `pull-requests.new.start`; Rebase N behind is a `PUT` |
| Pages: Pull requests' Merge N ready and Repositories popover | control | `pull-requests.merge-ready` for **Merge N ready**, `pull-requests.repositories`, `pull-requests.repository.toggle`, `pull-requests.repository.move`, `pull-requests.repository.keep-rebased` for a repository's **Keep rebased**, `pull-requests.repositories.show-all`; **Keep rebased** is also `put /api/keep-rebased` |
| Pages: a pull request's `⋯` menu, in a row, the details, and a session's PRs tab | control | `pull-requests.merge-when-approved` for **Merge when approved**, also `put /api/merge-queue` |
| Pages: Sport | view, control, action | `sport`, `sport/journal`, `sport/journal/item`, `sport/progress`; `sport.tab.week`, `sport.tab.journal`, `sport.tab.progress`, `sport.week.step`, `sport.log.open`, `sport.log.free` for the header's and a rest day's **Séance libre**, `sport.log.save`, `sport.demo.open`, `sport.demo.play`, `sport.demo.step` for the demo dialog's **Précédent** and **Suivant**, `sport.day.edit` for the day's **Modifier…**, `sport.journal.edit`, `sport.journal.remove`, `sport.weigh.open`, `sport.weigh.save`, `sport.progress.card`, `sport.progress.range`; `module-change` |
| Pages: Sport's routine timer | control, action | `sport.timer.open` for a routine's **Lancer**, `sport.timer.pause`, `sport.timer.step` for the timer's previous and next step, `sport.timer.sound`, `sport.timer.close` for the done screen's **Fermer**; each item it ticks is a `module-change` |
| Pages: Memory | view, control, action | `memory`, `memory/bookmarks`; `memory.tab.project`, `memory.tab.bookmarks`, `memory.project.repo`, `memory.project.open`, `memory.project.add`, `memory.project.save`, `memory.project.delete`, `memory.bookmarks.folder`, `memory.bookmarks.open`, `memory.bookmarks.sync`; `put /api/project-memory`, `post /api/bookmarks/x-sync` |
| Pages: Projects | view, control, action | `projects`, `projects/item`; `projects.new`, `projects.open`, `projects.name`, `projects.goal`, `projects.archive`, `projects.step.add`, `projects.step.edit`, `projects.step.toggle`, `projects.step.remove`, `projects.step.add-sub`, `projects.step.select`, `projects.step.start`, `projects.pilot.start`, `projects.pilot.pause`, `projects.pilot.sessions`, `projects.decision.add`, `projects.decision.remove`, `projects.log.add`, `projects.session.new`, `projects.session.open`; `module-change`, which **Undo** after removing a step or a decision also records, and `post /api/projects/<id>/pilot` |
| Pages: Routines | view, control, action | `routines`, `routines/item`, `routines/edit`; `routines.delete`, `routines.new`, `routines.run`, `routines.webhook-copy`, `routines.webhook-regenerate`; `routine` |
| Pages: Settings | view | `settings/<section>` |
| Settings › Analytics' context-source table | view | `settings/analytics` |
| Settings › Providers' account lines | view, action | `settings/providers`; each up or down arrow is `put /api/providers/account-order`, and Sign out is `put /api/providers/sign-out` |
| Settings › Workflows | view, action | `settings/workflows`; saving a workflow's skill is the `PUT` that Settings › Files saves with |
| Settings › Worktrees | view, action | `settings/worktrees`; each queued removal's preview and removal are `PUT`s |
| Settings › Preferences | view, action | `settings/preferences`; each change to a preference that follows you, the theme, transcript, sidebar tabs, notifications, pinned skill, default merge method, and diff choices, is action `preference`, wherever you change it; Stop idle processes is a `PUT` |
| Settings › Sync | view, action | `settings/sync`; Sync and its switches are `PUT`s |
| ListSplit | not observed | dragging the line is not a click |
| Shared primitives | not applicable | tags go on the component that owns a control, not on the primitive |
| Colors, the font, and tokens | not applicable | no interaction |

The checkout menu lives at `web/components/pull-requests/pr-details/checkout-menu.tsx`, not `pull-requests/checkout-menu.tsx` as the plan lists.
`CommandPicker`, `DirectoryPicker`, and `ModelPicker` take an optional `control`, so the same picker on Settings records nothing.
`DetailsTab` takes a required `control`, so every new right-sidebar tab must name one.
