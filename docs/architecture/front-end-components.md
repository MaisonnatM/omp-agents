# Front-end components

The page uses [Fluid Functionalism](https://www.fluidfunctionalism.com/) components, installed with the shadcn CLI into `web/components/ui`, on [UI SDK](https://ui-sdk.dev/)'s primitives (`@ui-sdk/react`), whose docs ship in `node_modules/@ui-sdk/react/docs/`.
`web/globals.css` declares the `ui-sdk` cascade layer first, so the page's own styles win over the CSS UI SDK adds.
The roster uses `sidebar`, and the page switch, **Pull requests** and **Sessions** in the sidebar and **Sport** in the header, uses `tabs`, installed from `https://www.fluidfunctionalism.com/r/radix/tabs.json`.
User and assistant turns use `chat-message`, and the composer uses `input-message`.
Tool calls and the model's thinking use shadcn's Base UI `trace`, vendored as `web/components/ui/trace.tsx` on `web/components/ui/collapsible.tsx`, UI SDK's collapsible, and code blocks in messages its `code-block`, vendored as `web/components/ui/code-block.tsx`.
The utilities both use from shadcn's `tailwind.css`, such as `shimmer` and `scroll-fade-x`, are copied into `web/shadcn.css`, since that file's `scroll-fade` would clash with the page's own.
`thinking-indicator` shows while the agent works.
`Button`'s `loading` prop preserves its label's width, shows a spinner, disables the control, and sets `aria-busy`.
`InputMessage` takes `sending` and `stopping` for its send and Stop controls.
shadcn's `message-scroller` follows streaming content, preserves the reader's scroll position, and supplies the jump-to-latest button.
The model, thinking, and workspace pickers use shadcn's `popover` and `command` combobox pattern, and the pull request conversation peek and the transcript minimap shadcn's `hover-card`.
Fluid's sidebar rail, mobile drawer, cookie, and toggle shortcut are removed from the vendored sidebar, which keeps only the bordered panel.
The dashboard sizes and toggles each sidebar in `web/components/sidebar-panel.tsx`, which gives each its own width and open state, because Fluid's provider held only one of each.
In a window narrower than 720 px, the sidebar's least width plus the session pane's, an open sidebar floats over the page with a dimmed backdrop instead of taking width from it, and closes on a tap on the backdrop or once the address `App` passes it changes.
A floating sidebar starts closed on each load and keeps its open state in memory only, and the Sessions sidebar leaves no rail: its toggle floats over the header's left corner, which `Header` and the empty home clear by `--sidebar-toggle-clearance` from `web/globals.css`; see [On a phone, the sidebars float closed and leave no rail](../decisions/2026-11-09-on-a-phone-the-sidebars-float-closed-and-leave-no-rail.md).
That 720 px is the page's one phone width: `PHONE_MAX_WIDTH` in `sidebar-panel.tsx` for the code, and the `phone` breakpoint in `web/globals.css`, so a `max-phone:` class changes the layout below the same width the sidebars float at.
Sidebar widths and the split between panes share `web/components/drag-separator.tsx`: `useDragSeparator` owns the pointer capture, arrow keys, and double-click reset, and `Separator` is the element, with a quick tooltip naming those gestures that hides while the pointer holds the line.
Each call site still clamps its own domain, pixels for a sidebar and a ratio for a split.
While a sidebar's width is dragged, `DashboardSidebar` turns off pointer events on any `<webview>` inside it, the Preview's, since a guest page takes the pointer from the handle's capture once the pointer crosses into it.

The pull request detail tabs use `web/components/segmented-tabs.tsx`, a reusable UI SDK Tabs wrapper with T3's 24px segmented styling.
UI SDK owns automatic arrow-key selection, roving focus, and the tab-to-panel ARIA links.
`presentChecks` in `web/pull-request-checks.ts` derives the status line and attention, running, and completed groups from `PullRequestDetail.checkRuns`.
The check transport remains `{ name, state, url }`, with no timing or separate workflow-approval fields.
Skipped checks stay in the completed group but never count as passed.

The sidebar rows' and pull request rows' menus use UI SDK's `Menu`, as a context menu for right-click and from the **⋯** button, wrapped in `web/components/ui/menu.tsx` with the look of the `popover` and `command` items.
Both share the same menu items, so each row builds one item list and both menus render it.
The wrapper also opens the context menu on the context-menu key and Shift+F10 at the focused row, because not every platform sends a `contextmenu` event for them.
It leaves a right-click inside a popup the row portals out, such as a picker's search field, to the browser, since React passes that event up to the row.

A session's PRs sidebar holds the PR it shows and its detail tab in `SessionPullRequestsTab`'s component state, keyed by the session, so nothing is stored.
Only the main PR detail registers the copy-number and copy-link shortcuts.

Every fixed list of choices uses UI SDK's `Select`, wrapped in `web/components/ui/select.tsx` with the menu's popup and row look, in place of the browser's `<select>`.
`FormDialog` is UI SDK's `Dialog`, so a `Select` in its form opens and takes focus there, and Esc in one of the form's pickers closes only the picker, since UI SDK closes only the topmost popup.
Every dialog imports `Dialog` and `DialogBackdrop` from `web/components/ui/dialog.tsx`, which portals it into `document.body` and gives the backdrop its tint, so a screen passes only the classes it changes.

Toasts use UI SDK's `Toast` through one manager in `web/components/toaster.tsx`, since the page has no Fluid or shadcn toast; they stack at the bottom right in the `popover` look.
Below the phone width, which `usePhoneWidth` in `web/use-phone-width.ts` reads, only the newest shows, at the top under the header, and a swipe up or right puts it away.

Questions use `web/components/question-card.tsx`, the dashboard's own card in the look of Fluid's `ask-user-questions`, which `web/components/user-request.tsx` fills from omp's request.
A select is one row per omp option, and a confirm is **Yes** and **No** rows, both in `question-options.tsx`, which reuses Fluid's hover highlight and merged selection backgrounds; an input or an editor is a free-text field.
An input an extension marks `secret`, such as an API key prompt, is a password field that shows dots, which the page neither saves nor shows anywhere else.
A select whose leading rows are checkboxes, a multi-select step that omp sends back as a new request with the row checked, shows those rows as checkboxes ticked from the request, ticks a picked row before omp answers, and turns the rows after them, such as `Done selecting`, into buttons in the card's footer.
A dashboard session's `ask` request holds every question; `AskCard` keeps the picks and typed text of each, shows multi-select rows as checkboxes, and sends one `ask` answer after the last question.
A question with no options, a text field of the `ask` tool's form, opens as a text field that may be sent blank to keep the field's value, with Back beside its button; on a stock omp, which sends that form a field at a time ([Dashboard sessions](dashboard-sessions.md)), each field is a card of its own.

Changes the dashboard makes to Fluid's components are listed in `web/components/ui/PATCHES.md`, each with its reason, so an upgrade is a merge that checks each entry.
The dashboard keeps them mechanical where it can.
`InputMessage`'s text field is `PromptEditor` instead of a `<textarea>`, and gets an `onKeyDown` and `onPaste` passthrough, so the completion list and the composer shortcuts see a key before the submit handling and a pasted file attaches, and a `stopShortcut`.
It also gets a `beforeEditor` slot, where `composer-queue.tsx` renders the queued rows that omp or the server holds.
Its own queue, history recall, and suggested prompts are removed: the queue takes that slot, and `composer-suggestions.tsx` lists the prompts that the last turn's reply ends on, which `splitSuggestions` in `src/transcript.ts` splits off the reply into the assistant item's `suggestions`, in the transcript under that reply, through a portal into the spot `Transcript`'s `suggestionSlot` hands the conversation, so the memoized transcript does not render again for each keystroke.
`ChatMessage` gets `files`, a slot above the bubble where `MessageRow` puts `PromptFileChips`, the files a sent prompt carried as text, and `images`, the addresses of the images it carried.

Markdown uses `react-markdown` and `remark-gfm` (`web/components/message-markdown.tsx`).
Agent text renders in the blocks `markdownBlocks` cuts it into at blank lines outside fences, each memoized on its text, so a streamed token parses only the last block again; the cut is only where the blocks render as the whole text does, and the media strip of the whole text ends the last block.
A prompt and text from GitHub render whole.
A fenced code block renders as a `CodeBlock`, colored line by line by `highlightLines` in `web/code-highlight.ts`, the `lowlight` grammars the changes view uses, rather than shadcn's `shiki` hook, so the page bundles one highlighter.
It keeps its last 200 results by grammar and text, so code that renders again reads its lines back.
The grammars are a chunk of their own, which the first code the page shows loads through `loadedOnce` in `web/loaded-once.ts`; until it lands, code shows uncolored, and each highlighting component renders again in color once it does.
In agent text, raw HTML is escaped, unsafe link schemes are filtered, and an image renders as a link unless it is a `data:` URL or a path to an image or video on this computer, which `LocalMedia` in `web/components/local-media.tsx` shows through `GET /api/media`.
In agent text, `remarkFilePaths` in `web/file-paths.ts` turns a path to a text, image, or video file into a link, and that link, like a `file://` one, renders as a `FileLink` from `web/components/file-link.tsx`, which opens the file dialog through the dashboard context.
It then ends the text with a `figure` naming the images and videos those links name, each once, but for those an image already shows; `MediaStrip` draws it as thumbnails, each dropping out when its file does not load, and opens an image in `ImageViewer` with ←/→ to the message's other images, those in place too, a video in the file dialog.
A `file://` address whose escapes do not decode renders as a link with no address, and text from GitHub keeps no `file://` path, since it renders through the default filter.
A relative path resolves against `FileBaseContext`: the pane's session worktree, from `SessionFacts.worktree`, else its directory, or the directory of the file the dialog shows.
In a session's text it also carries the session's id and the path as written, `FileTarget` in `web/file-paths.ts`, so `GET /api/file` and `GET /api/media` try the directories that session's commands ran in when the resolved path holds no file.
Text from GitHub, which means pull request descriptions and comments, renders its raw HTML through `rehype-raw` and then `rehype-sanitize` with its default schema, which follows GitHub's, plus a `<video>` and its `<source>`, each with only a `src`.
Those two plugins are `RAW_HTML` in `web/components/raw-html.ts`, a chunk of its own that `MessageMarkdown` loads for the first such text, which renders nothing until it lands, so its HTML never shows as escaped text; should the chunk fail to load, the text renders with its HTML escaped.
It shows GitHub's avatars, and shows images and plays videos uploaded to GitHub through `GET /api/github-media`; a video from anywhere else, and any other image, renders as a link.
`web/index.html` sets the page's `Content-Security-Policy`.
Its `frame-src` allows `'self'`, for an HTML artifact's frame, and `https://www.youtube-nocookie.com`, for the Sport page's demo player, which mounts only on a play click.

## Session visuals

A session's conversation renders through `SESSION_AGENT_PRESET` and `SESSION_PROMPT_PRESET`, which `MessageRow` in `web/components/transcript.tsx` passes for a settled reply and for a prompt; a streaming reply keeps `AGENT_PRESET`, so its fences stay code until the whole source has arrived.
Every other Markdown, such as GitHub's text, the file dialog, and a turn's reasoning, keeps its preset, with no visuals.
In those two presets a `mermaid`, `chart`, or `skill-map` fence renders as `SessionVisual` from `web/components/session-visual.tsx`, and any other fence as the code block above.
`src/shared/session-visuals.ts` holds the rules both sides share: `mermaidKind` reads a diagram's first line as beautiful-mermaid's `detectDiagramType` does and accepts only flowcharts, sequence, state, class, and ER diagrams, in at most `MAX_MERMAID_SOURCE` characters, `parseChartSpec` turns a chart's JSON into a `ChartSpec` or the first rule it breaks, and `parseSkillMap` does the same for a skill map's JSON, a `SkillMap` with 1 to `MAX_SKILL_MAP_SUBSKILLS` subskills, each at a whole level from 0 to 5 that `SKILL_LEVELS` names.
A skill map renders as `SkillMapView` from `web/components/skill-map.tsx`: the topic as the block's title, an overall UI SDK `Meter` at the mean level out of 5, and one row per subskill with a `Meter` of five segments in `--chart-1`, `N/5`, and the level's name, which moves under the subskill's name in a block under 512 pixels wide, the focus row on `bg-accent`.
A visual's title wraps instead of cutting off, since a chart's title or a skill map's topic says what the visual is about.
A chart's keys must be letters, digits, `_`, and `-`, since `ChartStyle` in `web/components/ui/chart.tsx`, shadcn's chart, writes each series key into a CSS custom property, `--color-<key>`.
A chart renders through that component and `recharts`, its series colored `var(--chart-1)` to `var(--chart-5)` from `web/globals.css`.
`ChartView` lives in `web/components/session-chart.tsx`, which `SessionVisual` loads with `React.lazy`, so `recharts` loads with the first chart, as it does for the Analytics tab's `ProviderTrend`.
The Sport page's progress loads it the same way, with `reference` for a level drawn across the chart as a dashed line with its label, such as a target, `format` for the axis and tooltip values, and `fit` to fit the axis to the values instead of starting at zero.
A diagram renders with `renderMermaidSVGAsync` from `beautiful-mermaid`, which the page imports on first use; `buildPage` in `src/server/page.ts` builds with `splitting`, so the library and its ELK layout are a chunk of their own.
The SVG never enters the page's DOM: it shows as an `<img>` whose source is a blob URL, revoked when the source or theme changes or the block unmounts, so its markup cannot script the page, and the CSP already allows `blob:` images.
An image cannot read the page's CSS variables, so the diagram takes the concrete colors of `--background`, `--foreground`, and `--muted-foreground` where the `.dark` class stands, read through a probe element, and renders again when `useDarkClass` in `web/theme.ts` sees the class change.
A render that a newer source or theme outdated is dropped, and a render that throws shows the fence's text with the error.

The model learns the two formats from `src/omp/session-visuals-extension.ts`, whose `before_agent_start` handler appends a paragraph, built from the same limits, to the system prompt.
On a Cursor model, whose `api` is `cursor-agent`, it also appends `CURSOR_TOOLS_PROMPT`, which says the dashboard's tools are Cursor dynamic tools to find with `GetDynamicTools`, since Cursor leaves omp's tools out of the model's function list; [the decision](../decisions/2026-11-07-tell-cursor-models-where-dashboard-tools-are.md) says why it lives here.
`DashboardSession` passes it with `-e` when it starts, forks, or resumes a session (`withSessionVisuals` in `src/dashboard-process.ts`).
The extension sits outside `templates/omp/agent/`, so the starter kit never installs it and a terminal session never loads it, and it types the part of omp's API it uses by hand, as `tsc` cannot resolve omp's package.
`sessionVisualsExtension` in `src/server/resources.ts` names the file, and the packaged app ships it bundled as `session-visuals-extension.js`, as it ships the keeper.

## Artifacts

`ArtifactView` in `web/components/artifact-view.tsx` draws one artifact version that `useArtifactVersion` in `web/artifact-links.ts` loads, its capability URL and text each asked once per version; see [Artifacts](artifacts.md) for the routes.
Every kind first waits for the version's text, so a copy the route answers 404 for reads as gone instead of framing the route's JSON error; the frame or image then asks for the same address, which the route marks immutable.
`ArtifactsPanel` hands **Copy** that same text, so the copy lands within the click, and a version whose read failed turns **Copy**, **Download**, and **Open in browser** off.
HTML renders in an iframe whose `sandbox` lists scripts, forms, modals, popups, and downloads but not `allow-same-origin`, so the page runs with an opaque origin even though `frame-src 'self'` lets it load; the route's own CSP seals it the same way when opened in a browser tab.
The frame's address adds `&frame=1`, so the route appends its frame bridge; the frame's message is accepted only from that frame's window and only through `parseArtifactImages`, and opens the page's inline images in `ImageViewer` through `useImageList`.
The frame's theme request (`isArtifactThemeRequest`) is answered with `artifactThemeCss` over the page's computed theme variables, and `HtmlFrame` sends it again whenever `useDarkClass` flips, so UI SDK components in an artifact match the dashboard.
SVG renders as an `<img>` inside a button that opens it in the same viewer, so its markup never scripts the page, and Markdown, which the route serves as plain text, is fetched and rendered by `MessageMarkdown` with its default preset, without session visuals.
**Source** renders any kind's text in `CodeText` from `web/components/file-text.tsx`, the file dialog's numbered, wrapping lines, colored by the file's extension.
The **Rendered** and **Source** switch is `SegmentedTabs` from `web/components/segmented-tabs.tsx`, as the pull request details' tabs are; the version numbers are a radio group, so the arrow keys pick a version at once.
