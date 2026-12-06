# Front-end components

The page uses [Fluid Functionalism](https://www.fluidfunctionalism.com/) components, installed with the shadcn CLI into `web/components/ui`, on [UI SDK](https://ui-sdk.dev/)'s primitives (`@ui-sdk/react`), whose docs ship in `node_modules/@ui-sdk/react/docs/`.
`web/globals.css` declares the `ui-sdk` cascade layer first, so the page's own styles win over the CSS UI SDK adds.
The dashboard sizes and toggles each sidebar in `web/components/sidebar-panel.tsx`, which gives each its own width and open state, because Fluid's provider held only one of each.
In a window narrower than 720 px, the sidebar's least width plus the session pane's, an open sidebar floats over the page with a dimmed backdrop instead of taking width from it, and closes on a tap on the backdrop or once the address `App` passes it changes.
A floating sidebar starts closed on each load and keeps its open state in memory only, and the Sessions sidebar leaves no rail: its toggle floats over the header's left corner, which `Header` and the empty home clear by `--sidebar-toggle-clearance` from `web/globals.css`; see [On a phone, the sidebars float closed and leave no rail](../decisions/2026-11-09-on-a-phone-the-sidebars-float-closed-and-leave-no-rail.md).
That 720 px is the page's one phone width: `PHONE_MAX_WIDTH` in `sidebar-panel.tsx` for the code, and the `phone` breakpoint in `web/globals.css`, so a `max-phone:` class changes the layout below the same width the sidebars float at.
While a sidebar's width is dragged, `DashboardSidebar` turns off pointer events on any `<webview>` inside it, the Preview's, since a guest page takes the pointer from the handle's capture once the pointer crosses into it.

Every fixed list of choices uses UI SDK's `Select`, wrapped in `web/components/ui/select.tsx`, in place of the browser's `<select>`; the `ui-sdk-only` lint rule flags a native one.
`FormDialog` is UI SDK's `Dialog`, so a `Select` in its form opens and takes focus there, and Esc in one of the form's pickers closes only the picker, since UI SDK closes only the topmost popup.
Every dialog imports `Dialog` and `DialogBackdrop` from `web/components/ui/dialog.tsx`, which portals it into `document.body` and gives the backdrop its tint, so a screen passes only the classes it changes.

Changes the dashboard makes to Fluid's components are listed in `web/components/ui/PATCHES.md`, each with its reason, so an upgrade is a merge that checks each entry.

A fenced code block renders as a `CodeBlock`, colored line by line by `highlightLines` in `web/code-highlight.ts`, the `lowlight` grammars the changes view uses, rather than shadcn's `shiki` hook, so the page bundles one highlighter.
In agent text, raw HTML is escaped, unsafe link schemes are filtered, and an image renders as a link unless it is a `data:` URL or a path to an image or video on this computer, which `LocalMedia` in `web/components/local-media.tsx` shows through `GET /api/media`.
Text from GitHub, which means pull request descriptions and comments, renders its raw HTML through `rehype-raw` and then `rehype-sanitize` with its default schema, which follows GitHub's, plus a `<video>` and its `<source>`, each with only a `src`.
Those two plugins are `RAW_HTML` in `web/components/raw-html.ts`, a chunk of its own that `MessageMarkdown` loads for the first such text, which renders nothing until it lands, so its HTML never shows as escaped text; should the chunk fail to load, the text renders with its HTML escaped.
It shows GitHub's avatars, and shows images and plays videos uploaded to GitHub through `GET /api/github-media`; a video from anywhere else, and any other image, renders as a link.
`web/index.html` sets the page's `Content-Security-Policy`.
Its `frame-src` allows `'self'`, for an HTML artifact's frame, and `https://www.youtube-nocookie.com`, for the Sport page's demo player, which mounts only on a play click.

## Session visuals

A session's conversation renders through `SESSION_AGENT_PRESET` and `SESSION_PROMPT_PRESET`, which `MessageRow` in `web/components/transcript.tsx` passes for a settled reply and for a prompt; a streaming reply keeps `AGENT_PRESET`, so its fences stay code until the whole source has arrived.
Every other Markdown, such as GitHub's text, the file dialog, and a turn's reasoning, keeps its preset, with no visuals.
A chart's keys must be letters, digits, `_`, and `-`, since `ChartStyle` in `web/components/ui/chart.tsx`, shadcn's chart, writes each series key into a CSS custom property, `--color-<key>`.
`ChartView` lives in `web/components/session-chart.tsx`, which `SessionVisual` loads with `React.lazy`, so `recharts` loads with the first chart, as it does for the Analytics tab's `ProviderTrend`.
A diagram renders with `renderMermaidSVGAsync` from `beautiful-mermaid`, which the page imports on first use; `buildPage` in `src/server/page.ts` builds with `splitting`, so the library and its ELK layout are a chunk of their own.
The SVG never enters the page's DOM: it shows as an `<img>` whose source is a blob URL, revoked when the source or theme changes or the block unmounts, so its markup cannot script the page, and the CSP already allows `blob:` images.
An image cannot read the page's CSS variables, so the diagram takes the concrete colors of `--background`, `--foreground`, and `--muted-foreground` where the `.dark` class stands, read through a probe element, and renders again when `useDarkClass` in `web/theme.ts` sees the class change.

The model learns the two formats from `src/omp/session-visuals-extension.ts`, whose `before_agent_start` handler appends a paragraph, built from the same limits, to the system prompt.
On a Cursor model, whose `api` is `cursor-agent`, it also appends `CURSOR_TOOLS_PROMPT`, which says the dashboard's tools are Cursor dynamic tools to find with `GetDynamicTools`, since Cursor leaves omp's tools out of the model's function list; [the decision](../decisions/2026-11-07-tell-cursor-models-where-dashboard-tools-are.md) says why it lives here.
The extension sits outside `templates/omp/agent/`, so the starter kit never installs it and a terminal session never loads it, and it types the part of omp's API it uses by hand, as `tsc` cannot resolve omp's package.

## Artifacts

`ArtifactView` in `web/components/artifact-view.tsx` draws one artifact version that `useArtifactVersion` in `web/artifact-links.ts` loads, its capability URL and text each asked once per version; see [Artifacts](artifacts.md) for the routes.
Every kind first waits for the version's text, so a copy the route answers 404 for reads as gone instead of framing the route's JSON error; the frame or image then asks for the same address, which the route marks immutable.
HTML renders in an iframe whose `sandbox` lists scripts, forms, modals, popups, and downloads but not `allow-same-origin`, so the page runs with an opaque origin even though `frame-src 'self'` lets it load; the route's own CSP seals it the same way when opened in a browser tab.
The frame's address adds `&frame=1`, so the route appends its frame bridge; the frame's message is accepted only from that frame's window and only through `parseArtifactImages`, and opens the page's inline images in `ImageViewer` through `useImageList`.
SVG renders as an `<img>` inside a button that opens it in the same viewer, so its markup never scripts the page, and Markdown, which the route serves as plain text, is fetched and rendered by `MessageMarkdown` with its default preset, without session visuals.
