# Code layout

Where to start reading for each part of the screen, and the repository rules no single file states.
Every other question about a file, such as what it does or who calls it, its top comment, grep, and the language server answer.

## Interface map

Each part of the screen, by the name you would call it, with the component that draws it.
Start a UI change here, then read that file's top comment.
- Composer, the box you type a prompt in: `InputMessage` in `web/components/ui/input-message.tsx`, with its text field, `PromptEditor`, in `web/components/prompt-editor.tsx`.
- The composer's directory, branch, and context ring: the directory is `DirectoryPicker` in `web/components/workspace-picker.tsx`, which lists the workspaces, or `DirectoryLabel` in `web/components/composer.tsx` where the session cannot move, in the composer's `leftSlot`, followed in a scheduled start's draft by `BranchPicker` in `web/components/git.tsx`; a new session's draft shows the directory alone; the ring is `ContextRingMenu` for dashboard sessions and read-only `ContextRing` for terminal sessions in `web/components/context-ring.tsx`, in its `rightSlot`.
- Rows above the composer: queued prompts in `web/components/composer-queue.tsx`, scheduled sends in `web/components/scheduled.tsx`, and the open question, `UserRequestCard` in `web/components/user-request.tsx`, drawn by `question-card.tsx`. Suggested prompts sit in the chat under the last reply, from `web/components/composer-suggestions.tsx`.
- `/`, `$`, and `@` menus: `CompletionPopup` in `web/components/completion-popup.tsx`, over `web/mentions.ts`; it opens above the composer, through `useCompletion`.
- Model and thinking switch: `ModelSlot` in `web/components/model-slot.tsx`, whose menu is `web/components/model-picker.tsx`.
- Session goal: `SessionGoalControl` in `web/components/session-goal.tsx` mounts in the conversation header; `App` owns its `GoalDialog` and the shared `editGoal` action, which the focused-session palette command runs through `use-page-shortcuts.ts`.
- Conversation pane: `web/components/pane.tsx`, laid out by `PaneGrid` in `web/components/pane-grid.tsx`, with the panes' divider in `web/components/split-resize-handle.tsx`.
- Link preview card, over a link to another site: `LinkPreviewCard` in `web/components/link-preview-card.tsx`, mounted by `web/app.tsx`, on the shared `Popover`; agent text opts its links out of page reads with `linkPages` in `MarkdownPreset` (`web/components/message-markdown.tsx`), and the site's icon and address are `SiteIcon` and `SiteAddress` in `web/components/site-icon.tsx`, which the Overview's Sources rows share.
- Transcript: `web/components/transcript.tsx`, with message bubbles from `web/components/ui/chat-message.tsx` and tool calls and thinking as `ActivityGroup` in `web/components/activity-group.tsx`, with the `ToolsExpanded` and `ActivityVisibility` contexts that show or fold them, on shadcn's `Trace` from `web/components/ui/trace.tsx`.
- Trajectory, a pane's turn-by-turn view: `Trajectory` in `web/components/trajectory.tsx`, which the session's ⋯ menu after its title in `web/components/pane.tsx`, or the `trajectory` palette command, swaps for the transcript.
- Browser, a live session's app in the right sidebar: `BrowserPanel` in `web/components/browser-panel.tsx`, the **Browser** tab that `sessionWorkTabs` in `web/components/session-details.tsx` adds; `web/use-webview.ts` drives its `<webview>`, `web/components/browser-capture.tsx` holds `usePicking`, its picking session and **Screenshot**, `PickModes`, the pick mode switch, and `Picking`, the layer that Region, Draw, and Erase mark with its **Attach** card, `web/browser-model.ts` picks its dev servers and holds the marks' geometry, and the desktop side is in [Desktop shell](architecture/desktop-shell.md).
- **Canvas**, the Browser's board of frames: `BrowserCanvas` in `web/components/canvas.tsx`, which the Browser's toolbar opens, with its inspector and changes, `CanvasInspector`, in `web/components/canvas-inspector.tsx` and the toolbar parts it shares with the Browser in `web/components/browser-toolbar.tsx`; `useCanvas` in `web/use-canvas.ts` holds its frames, edits, undo, **Apply**, and the check after the session's turn, `web/canvas-model.ts` the edits and the message, `src/shared/canvas.ts` the contract with the page in each frame, and `desktop/preview-canvas.ts` that page's side, in [Desktop shell](architecture/desktop-shell.md).
- **Review visuals** under a reply: `ReviewButton` in `web/components/transcript.tsx` sends `requestReview` in `web/review-pages.ts`, which `web/app.tsx` answers by showing the Browser tab and `BrowserPanel` by opening the pages. The Browser's toolbar button is `BrowserPage` in `web/components/browser-panel.tsx`, which reads the latest reply's list with `latestReviewPages`; `sessionCodeBlock` in `web/components/message-markdown.tsx` hides the list's fence in the reply.
- Artifacts, the pages, documents, and drawings an agent saved: `ArtifactsPanel` in `web/components/artifacts-panel.tsx`, the **Artifacts** tab that `sessionWorkTabs` in `web/components/session-details.tsx` adds once `useArtifacts` in `web/pane-store.ts` finds one, with its toolbar of title or artifact menu, **Preview** and **Source** switch, and actions, and its version bar; `ArtifactView` in `web/components/artifact-view.tsx` draws a version by kind from `ARTIFACT_KIND`.
- Trust this project's agent code?: `ProjectTrustDialog` in `web/components/project-trust-dialog.tsx`, which `web/app.tsx` mounts while `refusedStart` in `web/starts.ts` finds a start in the page state's `starts` that carries `trust`; the Trusted projects list is `TrustedProjects` in `web/components/settings/workspaces-tab.tsx`.
- Left sidebar: `AppSidebar` in `web/components/app-sidebar.tsx`, inside `DashboardSidebar` from `web/components/sidebar-panel.tsx`, which slides it open and shut and draws its toggle at the end of the sidebar's top row.
- Right sidebar, the session details: `SessionDetails` in `web/components/session-details.tsx`, inside `DashboardSidebar` from `web/components/sidebar-panel.tsx`, which `web/app.tsx` mounts.
  Its tabs are **Overview**, `SessionOverview` in `session-overview.tsx`, then **Diffs** in `session-diffs-tab.tsx`, **PRs** in `session-pull-requests-tab.tsx`, **Browser** in `browser-panel.tsx`, **Artifacts** in `artifacts-panel.tsx`, **Review** in `review-panel.tsx`, and **Linear** in `session-linear-tab.tsx`, all in `web/components/`.
- Pull request details, with the **Summary**, **Timeline**, **Code**, and **Review draft** tabs: `PullRequestDetailContent` in `web/components/pull-requests/pr-details/index.tsx`, with **Summary** in `summary.tsx` and **Review draft** in `review-draft.tsx` beside it.
  The same details show in two places, so reproduce a layout bug in the one the user means: the Pull requests page's `pr-page.tsx`, and the right sidebar's **PRs** tab, a much narrower column.
- Usage buttons at the window header's right end, one per plan provider plus memory, whose popovers hold the plan rows and the memory row that opens Settings › Resources: `UsageMenu` in `web/components/usage-menu.tsx` and `MemoryCard` in `web/components/memory-card.tsx`; the terminal panel, `web/components/terminal/terminal-panel.tsx`, mounts under the panes and opens only from the details sidebar's **New terminal**.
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
- System notifications of sessions that ask or finish, and the desktop app's Dock badge: `useAttention` in `web/use-attention.ts`, shown by `desktop/attention.ts` in the desktop app; their switches and sound picker are `SessionNotifications` in `web/components/settings/preferences-tab.tsx`.
- The desktop app's own pages while no dashboard shows, **Starting omp agents…**, the error page with the server's output and **Retry**, and **Install omp to get started**: `notice`, `showError`, and `showOmpMissing` in `desktop/main.ts`, which `showServerEvent` there picks from what `ServerSupervisor` in `desktop/server-supervisor.ts` reports.
- List on the left with the open item on the right, split by a line you drag: `ListSplit` in `web/components/list-split.tsx`, over `web/components/drag-separator.tsx`.
- Shared primitives (buttons, menus, dialogs, tooltips): `web/components/ui/`, from the Fluid registry and some from shadcn's, with the shadcn utilities they need in `web/shadcn.css`; change them only as `web/components/ui/PATCHES.md` describes.
- Colors, the font, text sizes, the `phone` breakpoint, the `surface-glass` and `inset-panel` utilities, and the `revealed` variant, for what shows only on hover or focus: the tokens in `web/globals.css`, which put the window and the sidebar on `--sidebar` and the page in inset panels on `--background`.
  Each color, radius, shadow, and font token points at affectUI's Clean look, the `--aui-*` light and dark values in `web/affectui-tokens.css`, with Inter from `@fontsource-variable/inter`.
  `--sidebar`, `--muted`, `--secondary`, `--accent`, `--sidebar-accent`, and the dark `--surface-3` to `--surface-8` are affectUI's surface under its `--aui-subtle` wash, written as opaque hex so a sticky header hides what scrolls under it.
  A status's base token, such as `--destructive`, is affectUI's palette hue for fills and tints, and its `-foreground` is affectUI's text grade of it.
  T3's `text-2xs` (11px) and `text-3xs` (10px) stay, and `phone`, 45rem, is the 720 px under which the sidebars float.

## Tests and hooks that guard the repository

- `src/test-env.ts`: points `PI_CODING_AGENT_DIR` at a temporary directory, and `CLAUDE_CONFIG_DIR` and `CODEX_HOME` at directories inside it that do not exist, and clears `PI_SESSION_ID`, so the session-trailer hook adds no `Omp-Session` trailer to a test's commits when the tests run from an omp session.
  `bunfig.toml` preloads it for tests, so they never touch `~/.omp/agent`, `~/.claude`, or `~/.codex`.
- `.env.test`: `bun test` loads it before any test, so every child a test starts, even through Bun's default spawn environment, runs git without the developer's global and system config, with a test identity and no auto-maintenance.
  A test's commit never signs through the developer's gpg-agent, which stalls past Bun's 5-second test timeout or fails while other sessions sign; `src/git.test.ts` checks it.
- `src/serve-idle-timeout.test.ts`: fails a `Bun.serve` call in `src/` that sets no `idleTimeout`, since Bun's 10-second default cut off the pull request list's slow GitHub reads.
- `src/extension-zod-defaults.test.ts`: fails a kit extension under `templates/omp/` that passes an object or array literal to `.default()`, which omp's `pi.zod` refuses, failing the extension's load.
- `.githooks/pre-push`: refuses a push to `main` that leaves `CHANGELOG.md` unchanged, then runs the checks `.github/workflows/checks.yml` runs; the `prepare` script points `core.hooksPath` at `.githooks/` on `bun install`.
- `.githooks/pre-merge-commit`: refuses a merge commit on `main` that leaves `CHANGELOG.md` unchanged, so a branch gets its lines before the merge rather than at the push; `src/githooks.test.ts` tests it.
- `.githooks/post-merge`: warns after a fast-forward into `main` that leaves `CHANGELOG.md` unchanged, which pre-merge-commit never sees; `src/githooks.test.ts` tests it.
- `.githooks/commit-msg`: runs `scripts/check-test-edits.ts --commit-msg`, which refuses a commit that edits or deletes a test `origin/main` has unless the branch's messages, this one included, carry a `test-change:` line, so the session learns at the commit rather than at the land; merges skip it.

## Starter kit and docs

`templates/omp/` holds the omp starter kit and its installer, `templates/omp/install.ts` (`bun run omp-template`).
The repository's agent guide links to the [coding standards](../CODING_STANDARDS.md), which every contributor follows, and to [agent smoke checks](agent-smoke.md) for server authentication and lifecycle, browser verification, and desktop verification.
It also links [decisions](decisions/), one file per design choice and why it was made, [`LEARNINGS.md`](../LEARNINGS.md), pitfalls agents hit here, and [`GLOSSARY.md`](../GLOSSARY.md), the project's vocabulary.
[`CHANGELOG.md`](../CHANGELOG.md) holds what each change to `main` did, in everyday words, as Settings › What's new lists it; [Changelog](../CODING_STANDARDS.md#changelog) says how to write it, and `.gitattributes` merges it with git's union driver so two branches' lines never conflict.
[`.omp/review-paths`](../.omp/review-paths) lists, one glob per line, this repository's shared contracts and central files; a PR that changes one needs the thermonuclear review, and `agent/extensions/ship.ts` reads the file from the checkout to decide whether the publish gate asks for the review checkbox.
[`.omp/ui-paths`](../.omp/ui-paths) lists the page's components and styles the same way; a PR that changes one needs the interface review, and without the file `ship.ts` never asks for it.
A linked worktree missing one of these files or `ci-local.json` reads its main checkout's, so they can stay uncommitted there.
`docs/usage.md` and `docs/architecture.md` are indexes, one line per file in `docs/usage/` and `docs/architecture/`, so an agent reads only the feature it needs; `src/docs.test.ts` fails a doc over 32 KiB.
`patches/` holds the omp runtime patches, each with its regression tests against upstream `v19.4.3`, which the dashboard never loads or applies; `scripts/omp-patch.ts` applies, tests, builds, and installs all six together on an omp checkout, as [omp runtime patches](architecture/omp-runtime-patches.md) says, and `scripts/omp-patch.test.ts` checks how it finds the tests the patches change.

## Desktop

`desktop/` holds the desktop shell; see [Desktop shell](architecture/desktop-shell.md).
`desktop/dashboard-sender.ts` holds the one rule every channel from the page checks, `fromDashboard`: the message must come from the window's main frame showing the dashboard's own page at `/`, so an agent's artifact or file page on the same host gets nothing.
On macOS the launcher clones `node_modules/electron/dist/Electron.app` to `desktop/dist/omp agents.app`, sets its `CFBundleName`, `CFBundleDisplayName`, and `CFBundleIdentifier`, gives it an `.icns` that it renders from `icon.png` with `sips` and `iconutil`, signs it ad hoc, and runs that copy, because the Dock, the menu bar, and Cmd+Tab read an app's name and icon from its bundle.
It rebuilds the copy when Electron's version or `icon.png` changes.
`desktop/icon.svg` is the app icon, the logo mark on a macOS-style tile, and `desktop/icon.png` is that SVG rendered at 1024 px, because Electron reads no SVG; render it again after you change the SVG.
