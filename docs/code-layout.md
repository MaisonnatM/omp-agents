# Code layout

Where each part of the code lives and what each file does.
Start at the [Interface map](#interface-map), then open the file below that lists the path you need; each lists one area's files in `docs/code-layout/`.
For the server's design, protocols, and HTTP API, see [How omp-agents works](architecture.md); for the interface, see [Using omp-agents](usage.md).

- [Interface map](#interface-map): a part of the screen, by the name you would call it, and the component and file that draw it.
- [Server](#server): `src/`.
- [Page](#page): `web/`.
- [Starter kit and docs](code-layout/starter-kit-and-docs.md): `templates/omp/` and `docs/`.
- [Desktop](code-layout/desktop.md): `desktop/`.

## Interface map

Each part of the screen, by the name you would call it, with the component that draws it.
Start a UI change here, then read that file's entry under [Page](#page).

- Composer, the box you type a prompt in: `InputMessage` in `web/components/ui/input-message.tsx`, with its text field, `PromptEditor`, in `web/components/prompt-editor.tsx`.
  A live session mounts it in `web/components/conversation.tsx`, and the new-session page in `web/components/new-session.tsx`, whose `PrivatePill` draws the header's **Private** pill.
- The composer's directory, branch, and context ring: the directory is `DirectoryPicker` in `web/components/workspace-picker.tsx`, which lists the workspaces, or `DirectoryLabel` in `web/components/composer.tsx` where the session cannot move, in the composer's `leftSlot`, followed in a scheduled start's draft by `BranchPicker` in `web/components/git.tsx`; a new session's draft shows the directory alone; the ring is `ContextRingMenu` for dashboard sessions and read-only `ContextRing` for terminal sessions in `web/components/context-ring.tsx`, in its `rightSlot`.
- Rows above the composer: queued prompts in `web/components/composer-queue.tsx`, scheduled sends in `web/components/scheduled.tsx`, and the open question, `UserRequestCard` in `web/components/user-request.tsx`, drawn by `question-card.tsx`. Suggested prompts sit in the chat under the last reply, from `web/components/composer-suggestions.tsx`.
- `/`, `$`, and `@` menus: `CompletionPopup` in `web/components/completion-popup.tsx`, over `web/mentions.ts`; it opens above the composer, through `useCompletion`.
- Model and thinking switch: `ModelSlot` in `web/components/model-slot.tsx`, whose menu is `web/components/model-picker.tsx`.
- Session goal: `SessionGoalControl` in `web/components/session-goal.tsx` mounts in the conversation header; `App` owns its `GoalDialog` and the shared `editGoal` action, which the focused-session palette command runs through `use-page-shortcuts.ts`.
- Conversation pane: `web/components/pane.tsx`, laid out by `PaneGrid` in `web/components/pane-grid.tsx`, with the panes' divider in `web/components/split-resize-handle.tsx`.
  Its header is `ConversationHeader` in `web/components/conversation-header.tsx`, which draws a private session's lock, and a past session's view is `web/components/past-conversation.tsx`.
  Both headers link the session's own pull request, its first Linear issue, and the newest playground page its replies listed, through `SessionLinks` in `web/components/session-links.tsx`, whose `useSessionIssues` also orders the sidebar's **Linear** tab.
  The session title in either header, which a click turns into a field that renames the session at once and puts the old title back with a toast when the rename fails, is `SessionTitle` in `web/components/session-title.tsx`.
  Which split a plain click brings back, and each split's sizes, live in `web/pane-navigation.ts`, which `web/dashboard-state.ts` runs for every pane change.
- Link preview card, over a link to another site: `LinkPreviewCard` in `web/components/link-preview-card.tsx`, mounted by `web/app.tsx`, on the shared `Popover`; agent text opts its links out of page reads with `linkPages` in `MarkdownPreset` (`web/components/message-markdown.tsx`), and the site's icon and address are `SiteIcon` and `SiteAddress` in `web/components/site-icon.tsx`, which the Overview's Sources rows share.
- Transcript: `web/components/transcript.tsx`, with message bubbles from `web/components/ui/chat-message.tsx` and tool calls and thinking as `ActivityGroup` in `web/components/activity-group.tsx`, with the `ToolsExpanded` and `ActivityVisibility` contexts that show or fold them, on shadcn's `Trace` from `web/components/ui/trace.tsx`.
  A message's code block is `CodeBlock` from `web/components/ui/code-block.tsx`, which `web/components/message-markdown.tsx` renders for each fence.
  In a session's conversation, a `mermaid`, `chart`, or `skill-map` fence is `SessionVisual` from `web/components/session-visual.tsx` instead, through the `SESSION_AGENT_PRESET` and `SESSION_PROMPT_PRESET` that `MessageRow` passes; its chart is shadcn's `web/components/ui/chart.tsx`, and its skill map is `SkillMapView` from `web/components/skill-map.tsx`.
  The turn minimap on its left edge is `TranscriptMinimap` in `web/components/transcript-minimap.tsx`, with its turns from the `outline` of the `transcriptModel` in `web/transcript-view.ts` that `Transcript` builds.
  A reply's **Reply in thread** button and its thread chip are `ThreadButton` and `ThreadChip` in `web/components/thread-actions.tsx`, over `threadsByReply` in `web/threads.ts`.
  The find bar that Cmd+F opens at its top right is `FindBar` in `web/components/find-bar.tsx`, which a pull request's details also mount on their tab bar.
  A subagent's recorded edits open `FileChangesDialog` in `changed-files-section.tsx`, with Kobra-inspired cards from `web/components/file-diff.tsx`.
  **Chat history**, the blurred column of the session's prompts over it with its filter, is `PromptHistory` in `web/components/prompt-history.tsx`, which `Transcript` mounts and which holds the `promptHistory` key.
  A tool row's image thumbnails open one viewer that the transcript owns, `ImageViewer` from `web/components/media-viewer.tsx`, over every tool image of the conversation.
  A grey notice line in the transcript comes from omp's `notice` events, turned into notice items by `applyEvent` in `src/transcript.ts`, which also drops the sources the dashboard hides; [Transcripts](architecture/transcripts.md) lists them.
- Trajectory, a pane's turn-by-turn view: `Trajectory` in `web/components/trajectory.tsx`, which the session's ⋯ menu after its title in `web/components/pane.tsx`, or the `trajectory` palette command, swaps for the transcript.
- Browser, a live session's app in the right sidebar: `BrowserPanel` in `web/components/browser-panel.tsx`, the **Browser** tab that `sessionWorkTabs` in `web/components/session-details.tsx` adds; `web/use-webview.ts` drives its `<webview>`, `web/components/browser-capture.tsx` holds `usePicking`, its picking session and **Screenshot**, `PickModes`, the pick mode switch, and `Picking`, the layer that Region, Draw, and Erase mark with its **Attach** card, `web/browser-model.ts` picks its dev servers and holds the marks' geometry, and the desktop side is in [Desktop shell](architecture/desktop-shell.md).
  Its tabs, the session's **App** and one per page to review, are `BrowserPanel` there, each page a `BrowserPage` beside it.
  Its **Screen size** menu, with **Rotate** for a phone or tablet, is `ScreenSizeMenu` beside it, the scaled frame is `BrowserPage` with `useFitZoom`, and `BrowserPanel` keeps the size per session for every tab; the sizes are `SCREEN_DEVICES` in `src/shared/desktop-bridge.ts`, and their names `SCREEN_LABELS` in `web/browser-model.ts`.
- **Canvas**, the Browser's board of frames: `BrowserCanvas` in `web/components/canvas.tsx`, which the Browser's toolbar opens, with its inspector and changes, `CanvasInspector`, in `web/components/canvas-inspector.tsx` and the toolbar parts it shares with the Browser in `web/components/browser-toolbar.tsx`; `useCanvas` in `web/use-canvas.ts` holds its frames, edits, undo, **Apply**, and the check after the session's turn, `web/canvas-model.ts` the edits and the message, `src/shared/canvas.ts` the contract with the page in each frame, and `desktop/preview-canvas.ts` that page's side, in [Desktop shell](architecture/desktop-shell.md).
- **Review visuals** under a reply: `ReviewButton` in `web/components/transcript.tsx` sends `requestReview` in `web/review-pages.ts`, which `web/app.tsx` answers by showing the Browser tab and `BrowserPanel` by opening the pages. The Browser's toolbar button is `BrowserPage` in `web/components/browser-panel.tsx`, which reads the latest reply's list with `latestReviewPages`; `sessionCodeBlock` in `web/components/message-markdown.tsx` hides the list's fence in the reply.
- Artifacts, the pages, documents, and drawings an agent saved: `ArtifactsPanel` in `web/components/artifacts-panel.tsx`, the **Artifacts** tab that `sessionWorkTabs` in `web/components/session-details.tsx` adds once `useArtifacts` in `web/pane-store.ts` finds one, with its toolbar of title or artifact menu, **Preview** and **Source** switch, and actions, and its version bar; `ArtifactView` in `web/components/artifact-view.tsx` draws a version by kind from `ARTIFACT_KIND`.
  A save's card in the conversation is `ArtifactCard` in `web/components/artifact-card.tsx`, which `web/components/transcript.tsx` draws for an `artifact` block of `web/transcript-view.ts`; a click calls `openArtifact` in `web/artifact-requests.ts`, and `applyItems` there reveals a new save that `landedSaves` finds, which `web/app.tsx` answers by showing the tab.
  `web/artifact-links.ts` caches each version's address and text.
- Trust this project's agent code?: `ProjectTrustDialog` in `web/components/project-trust-dialog.tsx`, which `web/app.tsx` mounts while `refusedStart` in `web/starts.ts` finds a start in the page state's `starts` that carries `trust`; the Trusted projects list is `TrustedProjects` in `web/components/settings/workspaces-tab.tsx`.
- Scroll-to-bottom arrow: `MessageScrollerButton` in `web/components/ui/message-scroller.tsx`, placed by `web/components/transcript.tsx`; button variants live in `web/components/ui/button.tsx`.
- Left sidebar: `AppSidebar` in `web/components/app-sidebar.tsx`, inside `DashboardSidebar` from `web/components/sidebar-panel.tsx`, which slides it open and shut and draws its toggle at the end of the sidebar's top row.
  The top row holds `AppMark` from `web/components/app-mark.tsx`, which draws `web/favicon.svg`, and the command menu button; the page list is `SidebarNav` in `web/components/sidebar-nav.tsx`, whose current row `navRowOf` in `web/sidebar-tabs.ts` picks; under it the roster, `Roster` in `web/components/roster.tsx`, whose folders `rosterFolders` in `web/sessions.ts` lays out and `WorkspaceFolder` there draws; a row is `web/components/session-row.tsx`.
  A paired machine's sessions, which `web/dashboard-state.ts` keeps in `remoteHosts` apart from this computer's and `machineGroups` in `web/sessions.ts` groups, show in `MachineFolder` in `roster.tsx` as `RemoteHostRow`s from `session-row.tsx`.
  The open page's own list, such as the Sport days or the Settings sections, is `PageList` in `web/components/page-list.tsx`, which `web/app.tsx` draws in `PageListColumn` at the page's left, or hands `SidebarNav` to nest under its row while the sidebar floats.
- Right sidebar, the session details: `SessionDetails` in `web/components/session-details.tsx`, inside `DashboardSidebar` from `web/components/sidebar-panel.tsx`, which `web/app.tsx` mounts.
  Its tabs are **Overview**, `SessionOverview` in `session-overview.tsx`, then **Diffs** in `session-diffs-tab.tsx`, **PRs** in `session-pull-requests-tab.tsx`, **Browser** in `browser-panel.tsx`, **Artifacts** in `artifacts-panel.tsx`, **Review** in `review-panel.tsx`, and **Linear** in `session-linear-tab.tsx`, all in `web/components/`.
  `DetailsSidebarFrame` in `web/components/details-sidebar-frame.tsx` draws the open tabs and the **+** menu for it, over the open tabs that `web/details-tabs.ts` keeps in localStorage.
  **Overview** stacks the session's background jobs, `JobsSection` in `overview-jobs.tsx`, the view's subagents, and what its agents changed, each section shown once it has something to list.
  Its **Subagents** section is `SubagentsSection` in `web/components/overview-subagents.tsx`, over `subagentTree` and `arenaGroups` in `web/overview-subagents-model.ts`, from the `SubagentLinksValue` that `useSubagentLinks` in `web/components/subagent-links.tsx` builds for the view, with its `CancelAgentButton` for a running subagent; it is the only place that lists a session's subagents, since the transcript's `task` rows no longer link them; an arena's runner cards come from `SessionFacts.arenas`, which the `arena` tool of `templates/omp/agent/extensions/arena.ts` records.
  Its **Files**, **Images**, and **Sources** sections are `ChangesSections` in `web/components/overview-changes.tsx`: **Files** is `ChangedFileList` in `changed-files-section.tsx`, **Images** is `MediaStrip` in `media-section.tsx`, with the selection bar that sends images to a pull request, and **Sources** is `SourceList` in `sources-section.tsx`.
  Every section folds under `OverviewSection`'s filled header from `web/components/overview-section.tsx`, with closed sections kept by `useStoredKeys`.
  The **Images** section, the transcript, and a pull request's Markdown share `ImageViewer` from `web/components/media-viewer.tsx`, with the image, its caption, `N of M`, previous and next buttons and arrow keys, zoom, open in the default browser, and Close.
  Zoom is `ZoomPane` and `ZoomControls` from `web/components/zoom-pane.tsx`, which the expanded chart or diagram and the file dialog's image use too: −, the level, which fits again, and +, the same on the − + 0 keys, a pinch or ⌘/Ctrl+wheel around the pointer, and a drag to pan; the desktop menu keeps ⌘+ and ⌘− for the whole window.
- Pull request details, with the **Summary**, **Timeline**, **Code**, and **Review draft** tabs: `PullRequestDetailContent` in `web/components/pull-requests/pr-details/index.tsx`, with **Summary** in `summary.tsx` and **Review draft** in `review-draft.tsx` beside it.
  The floating comment and review composer at its bottom right, on the Pull requests page only, is `PullRequestComposer` in `pr-details/composer.tsx`.
  `header.tsx` draws T3's crumbs, **Check out** menu, inline-confirmed primary action, title editor, base freshness warning, copyable command and branch, stack menu, linked-sessions count, and `ChangeSize`, the lines its source files add and remove once the **Code** tab's file list reads; the **Check out** menu is `CheckoutMenu` in `checkout-menu.tsx`.
  The Reviewers and Labels pickers and collapsible Description, Checks, and Comments sections live in **Summary**.
  `web/components/segmented-tabs.tsx` provides its T3-styled 24px tabs with UI SDK keyboard navigation and tab-panel semantics.
  `checks.tsx` draws the checks status line and grouped popover, over the pure summary and grouping in `web/pull-request-checks.ts`.
  **Timeline** in `web/components/pull-requests/pr-timeline.tsx` draws T3's activity rail, conversation and reply disclosures, review verdicts, lifecycle markers, and commit links, over pure grouping and ordering in `web/pull-request-timeline.ts`.
  `code.tsx` holds the **Code** tab's commit scope and which files are folded, and composes `code-toolbar.tsx`, its toolbar, `diff-preferences.ts`, the diff options it keeps on this computer, `viewed-files.tsx`, GitHub's viewed state and the **Viewed** checkbox, `code-files.tsx`, the diffs and file tree, and `diff-controls.tsx`, the line comment box.
  A pull request row's **Review draft** tag is `ReviewDraftTag` in `web/components/pull-requests/pr-row.tsx`.
  The card of latest comments that a row's or card's conversation count opens on hover is `ConversationPeek` in `web/components/pull-requests/conversation-peek.tsx`.
  The same details show in two places, so reproduce a layout bug in the one the user means: the Pull requests page's `pr-page.tsx`, and the right sidebar's **PRs** tab, a much narrower column.
  A table row's or card's review cell, which asks for reviews, is `ReviewPicker` in `pr-row.tsx`, over `ReviewersField` in `pr-fields.tsx`, the **Summary**'s Reviewers picker.
  A row's or card's right-click menu is `RowContextMenu` in `pr-row.tsx`, which lists the `⋯` menu's `PullRequestMenuItems` from `pr-menu.tsx`, with its **Reviewers** submenu.
- Usage buttons at the window header's right end, one per plan provider plus memory, whose popovers hold the plan rows and the memory row that opens Settings › Resources: `UsageMenu` in `web/components/usage-menu.tsx` and `MemoryCard` in `web/components/memory-card.tsx`; the terminal panel, `web/components/terminal/terminal-panel.tsx`, mounts under the panes and opens only from the details sidebar's **New terminal**.
  Each plan's quota, its windows and the **API credits** tile with its grant and its red `used up` once a provider refuses requests for lack of credit, is `PlanTiles` in `web/components/plan-usage.tsx`, one full-width bar row per plan account, each a `GaugeTile` from `web/components/gauge-tile.tsx`.
- The three things called Files:
  - The **Overview** tab's **Files** section, a session's changed files: `ChangedFileList` in `web/components/changed-files-section.tsx`.
  - The session changes dialog that a file or **Review** opens: `web/components/changes/session-changes-dialog.tsx`, with its explorer in `changes-explorer.tsx` and tree in `file-tree.tsx` beside it.
  - Settings › Files, omp's own config files: `Files` in `web/components/settings/files-tab.tsx`.
  - Settings › Decisions, a workspace repository's decision records, and every workspace when All workspaces is selected: `DecisionsTab` in `web/components/settings/decisions-tab.tsx`, grouped by `decisionGroups` in `web/components/settings/decision-groups.ts`.
- A file opened from a path in agent text, or from a file chip above a sent prompt: `web/components/file-dialog.tsx`; the chips are `PromptFileChips` in `web/components/prompt-file-chips.tsx`.
- Dictation, the composer's microphone and the status row above its text field: `DictationButton` and `DictationRow` in `web/components/composer-dictation.tsx`, which `conversation.tsx` and `new-session.tsx` mount, over the page's one capture in `web/dictation.ts`.
- Command palette (Cmd+K): `web/components/command-palette/`, over `web/command-palette.ts`.
- Keyboard shortcuts: the table in `web/shortcuts.ts`, the page-wide handlers in `web/use-page-shortcuts.ts`, and Settings › Keyboard in `web/components/settings/keyboard-tab.tsx`.
- The window's header, the row across the top right of the sidebar: `WindowHeader` in `web/components/header-controls.tsx`, which drags the desktop window and holds Back and Forward while the sidebar does not.
  In the desktop app on macOS the row is the title bar, which `startDesktopTitleBar` in `web/desktop-title-bar.ts` marks on the page for `--title-bar-height` in `web/globals.css`.
  Its Back and Forward buttons are `HistoryButtons` beside it, which step through the window's history with `web/window-history.ts`, as Cmd+[, Cmd+], and the mouse's back and forward buttons do; the sidebar's **Notifications** row opens `NotificationsPage` in `web/components/notices.tsx`; toasts come from `web/components/toaster.tsx`.
- System notifications of sessions that ask or finish, and the desktop app's Dock badge: `useAttention` in `web/use-attention.ts`, shown by `desktop/attention.ts` in the desktop app; their switches and sound picker are `SessionNotifications` in `web/components/settings/preferences-tab.tsx`.
- The desktop app's own pages while no dashboard shows, **Starting omp agents…**, the error page with the server's output and **Retry**, and **Install omp to get started**: `notice`, `showError`, and `showOmpMissing` in `desktop/main.ts`, which `showServerEvent` there picks from what `ServerSupervisor` in `desktop/server-supervisor.ts` reports.
- Pages, each routed by `web/routing.ts`:
  - Get started: `web/components/get-started.tsx`, the step-by-step setup dialog and its bottom-right bubble under the toasts, mounted in `web/app.tsx` and open at `#get-started` and on a vacant home's first run, with each step's body in `web/components/get-started-steps.tsx`, the Tools and workflows step in `web/components/get-started-tools.tsx`, and its facts and surface choice in `web/get-started-model.ts`.
  - The empty home, with **New session** and **Get started**: `EmptyHome` in `web/components/empty-home.tsx`, which `PageSwitch` draws.
  - New session: `web/components/new-session.tsx`, also used for scheduled starts, which docks the composer at the page's bottom with the directory picker in it, and the branch picker too for a scheduled start, draws `NewSessionBackdrop` from `web/components/new-session-backdrop.tsx` behind a new session (its `BackdropSection` is Settings › Preferences' **Background**), and shows a private draft's `PrivateFacts` from `web/components/new-session-modes.tsx` under the composer.
  - Inbox: `InboxPage` in `web/components/inbox/page.tsx`, the sessions waiting on you and the pull requests where it is your move, each row `InboxRow` in `row.tsx` beside it, over `useInbox` in `web/use-inbox.ts` and the pure list, ranking, and Done and Snooze marks in `web/inbox-model.ts`.
  - Board: `BoardPage` in `web/components/board/page.tsx`, every running session of every Workspace as a card in the column of its status, over the pure `boardColumns` in `web/board-model.ts`.
  - Pull requests: `web/components/pull-requests/pull-requests-page.tsx`, with the **Rebase N behind** and **Merge N ready** buttons and the **Repositories** popover at its top, and one pull request in `pr-page.tsx` beside it.
  - Sport: `web/components/sport/page.tsx`, with its sidebar tab in `web/components/sport/nav.tsx`, the week in `week.tsx` and `day-detail.tsx`, the demos in `demo-dialog.tsx`, the Fait dialog in `log-form.tsx`, the journal in `journal.tsx`, and the progress in `progress.tsx`, all in `web/components/sport/`.
  - Memory: `web/components/memory/page.tsx`, with the project memory in `project-memory.tsx`, the glossary in `glossary.tsx`, and the bookmarks in `bookmarks.tsx`, all in `web/components/memory/`.
  - Projects: `web/components/projects/page.tsx`, the table of every project or the open project across the page, with the open project in `detail.tsx` and `createProject` in `new-project.ts`, all in `web/components/projects/`.
  - Routines: `RoutinesPage` in `web/components/routines/routines-page.tsx`, which shows a Workspace's routines, a routine's editor, or a missing-routine notice from the `RoutinesRoute` its address names; see [Routines](architecture/routines.md).
  - Settings: `web/components/settings/settings-page.tsx`, one `*-tab.tsx` per section listed in `SETTINGS_SECTIONS` in `web/routing.ts`.
    Settings › Analytics' context-source table: `ContextSources` in `web/components/settings/context-sources.tsx`.
    Settings › Extensions, with Installed, Discover, Preview, and Sources: `ExtensionsTab` in `web/components/settings/extensions/extensions-tab.tsx`, a full-height split library over native package operations, with its views, dialogs, and `useExtensions` beside it.
    Settings › Workflows, the skills tagged `workflow` with how each starts and its diagram: `Workflows` in `web/components/settings/workflows-tab.tsx`, which draws `workflowDiagram`, the skill's first `mermaid` fence or else its numbered steps, opens authored skills in `FileView` from `files-tab.tsx` and packaged skills as read-only source, over `workflowsOf` in `src/omp/workflows.ts`.
    Settings › omp settings, omp's own settings by its tabs with search, a control per row, **Reset**, and the workspace lock: `OmpSettingsTab` in `web/components/settings/omp-settings-tab.tsx`, with the `SettingRow` and controls shared with Agents in `editor.tsx`, over `shownTabs` and `OWNED_SETTINGS` in `web/omp-settings.ts`, and `readAgentSettings` in `src/omp/agent-settings.ts`.
    Settings › omp memory, the backend bar with **Auto-learn**, what a new session gets, and the store with its edit and forget actions: `OmpMemoryTab` in `web/components/settings/omp-memory-tab.tsx`, over `loadOmpMemory` in `src/memory.ts` and the omp access in `src/omp/memory.ts`.
    Settings › Activity, with its never-used, most-used, navigation, and active-time reports: `ActivityTab` in `web/components/settings/activity-tab.tsx`.
    Settings › Resources, with this Mac's pressure, the 24-hour memory chart with its Jetsam lines, who holds memory with **Stop** and **End session**, what stops next, and the automatic stops: `ResourcesTab` in `web/components/settings/resources-tab.tsx`, the chart in `resources-chart.tsx`, over the reads in `web/resources.ts`.
    Settings › Integrations' rows, with **Connect**, **Reconnect**, and **Sign out**: `McpIntegrationRow` in `web/components/integrations/mcp-integration.tsx`, whose sign-in waits on the one `SignIn` per service that `createSignIn` in `src/sign-in.ts` makes.
    Settings › Providers' account lines, with each account's place, its up and down arrows, and **Sign out**: `AccountLine` and `ProviderRow` in `web/components/settings/providers-tab.tsx`, over `orderableAccounts` in `src/shared/providers.ts` and `src/omp/account-order.ts`.
    Settings › Worktrees, with its totals, filters, **Merged** and blocker badges, selection bar, and **Remove N merged**: `WorktreesTab` in `web/components/settings/worktrees-tab.tsx`, with the removal queue and its toasts in `web/worktree-removals.ts`.
    Settings › Sync, with its remote, **Sync** button, last outcome, conflict choices, and item switches: `SyncTab` in `web/components/settings/sync-tab.tsx`.
    Settings › Phone access, with its switch, the tailnet address, the pairing QR, and the paired phones: `PhoneAccessTab` in `web/components/settings/phone-access-tab.tsx`.
    Settings › Machines, with the pairing-link form, each machine's state badge, **Rename**, and **Remove**: `MachinesTab` in `web/components/settings/machines-tab.tsx`, over `MachineView` in `src/shared/machines.ts`.
    Settings › Storage, with allocated usage, native cleanup previews, phase progress, and global cleanup rules: `StorageTab` in `web/components/settings/storage-tab.tsx`, with phase presentation and the sequential run driver in `web/storage.ts`.
- List on the left with the open item on the right, split by a line you drag: `ListSplit` in `web/components/list-split.tsx`, over `web/components/drag-separator.tsx`.
- Shared primitives (buttons, menus, dialogs, tooltips): `web/components/ui/`, from the Fluid registry and some from shadcn's, with the shadcn utilities they need in `web/shadcn.css`; change them only as `web/components/ui/PATCHES.md` describes.
- Colors, the font, text sizes, the `phone` breakpoint, the `surface-glass` and `inset-panel` utilities, and the `revealed` variant, for what shows only on hover or focus: the tokens in `web/globals.css`, which put the window and the sidebar on `--sidebar` and the page in inset panels on `--background`.
  Each color, radius, shadow, and font token points at affectUI's Clean look, the `--aui-*` light and dark values in `web/affectui-tokens.css`, with Inter from `@fontsource-variable/inter`.
  `--sidebar`, `--muted`, `--secondary`, `--accent`, `--sidebar-accent`, and the dark `--surface-3` to `--surface-8` are affectUI's surface under its `--aui-subtle` wash, written as opaque hex so a sticky header hides what scrolls under it.
  A status's base token, such as `--destructive`, is affectUI's palette hue for fills and tints, and its `-foreground` is affectUI's text grade of it.
  T3's `text-2xs` (11px) and `text-3xs` (10px) stay, and `phone`, 45rem, is the 720 px under which the sidebars float.

## Server

The server lives in `src/`; its files, listed by area:

- [Entry point, routes, sockets, and session registry](code-layout/server-core.md)
- [Shared types, omp facades, analytics, and subprocesses](code-layout/server-shared-and-omp.md)
- [Sessions and transcripts](code-layout/server-sessions.md)
- [Git, worktrees, pull requests, merges, and sync](code-layout/server-git-and-pull-requests.md)
- [Integrations, shared lists, and inboxes](code-layout/server-integrations-and-inboxes.md)
- [Routines, scheduled sends, usage, settings, and tests](code-layout/server-routines-and-settings.md)

## Page

The page lives in `web/`.
`src/server/page.ts` bundles `web/index.html` and `web/main.tsx` with `Bun.build`, and `bun-plugin-tailwind` compiles Tailwind v4.
Its files, listed by area:

- [Shell, state, and models](code-layout/page-core.md)
- [List models, sidebar tabs, model menu, and mentions](code-layout/page-models.md)
- [Sidebar status, terminal, HTTP reads, shortcuts, and theme](code-layout/page-reads-and-chrome.md)
- [Sidebar, Routines, Sport, Memory, and Projects](code-layout/page-pages.md)
- [Panes, session details, and changes](code-layout/page-panes.md)
- [Pull requests, settings, integrations, and primitives](code-layout/page-pull-requests-and-settings.md)
